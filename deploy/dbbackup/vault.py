"""Encrypted Restic repositories on the existing NMBC Shared Drive. Run as root."""
import base64, datetime, fcntl, hashlib, hmac, json, os, re, shutil, socket
import sqlite3, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.request import Request, urlopen
from contextlib import contextmanager

CONFIG=Path('/etc/nmbc-backup')
STATE=Path('/var/lib/nmbc-vault')
VOLUMES=Path('/var/lib/docker/volumes')
DATA=VOLUMES/'nmbc-global-lms_lms_data/_data'
HLS=DATA/'hls_cache'
APP='nmbc-global-lms'
GIB=1024**3

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def password(key,kind):
    require(len(key)==32 and kind in ('host','video','files'), 'invalid key or repository')
    return hmac.new(key,b'NMBC/restic/v1/'+kind.encode(),'sha256').hexdigest()

def capture(*cmd,timeout=60):
    return subprocess.check_output(cmd,stderr=subprocess.DEVNULL,timeout=timeout).decode().strip()

def drive():
    folder=(CONFIG/'folder').read_text().strip()
    require(re.fullmatch('[a-zA-Z0-9_-]{10,100}',folder),'invalid folder')
    js="import {getDriveWriteAccessToken} from './server/gdrive.js';process.stdout.write((await getDriveWriteAccessToken()).token)"
    token=capture('docker','exec',APP,'node','--input-type=module','-e',js)
    url='https://www.googleapis.com/drive/v3/files/'+folder+'?supportsAllDrives=true&fields=driveId,trashed,capabilities'
    with urlopen(Request(url,headers={'Authorization':'Bearer '+token}),timeout=45) as r:
        meta=json.load(r)
    require(meta.get('driveId') and not meta['trashed'] and meta['capabilities']['canAddChildren'],'Shared Drive unavailable')
    # Reuse the app's service identity. No credentials in arguments, logs or rclone.conf.
    js="""import {db} from './server/db.js';
    const v=process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64 ||
        db.prepare("SELECT value FROM system_settings WHERE key='gdrive_service_account_json'").get()?.value;
    process.stdout.write(v.trim().startsWith('{')?v:Buffer.from(v,'base64').toString());"""
    sa=json.loads(capture('docker','exec',APP,'node','--input-type=module','-e',js))
    require(sa.get('type')=='service_account' and sa.get('token_uri')=='https://oauth2.googleapis.com/token','service identity')
    return dict(RCLONE_CONFIG='/dev/null',RCLONE_CONFIG_VAULT_TYPE='drive',
                RCLONE_CONFIG_VAULT_TEAM_DRIVE=meta['driveId'],RCLONE_CONFIG_VAULT_ROOT_FOLDER_ID=folder,
                RCLONE_CONFIG_VAULT_SERVICE_ACCOUNT_CREDENTIALS=json.dumps(sa),
                RCLONE_CONFIG_VAULT_SCOPE='drive',RCLONE_DRIVE_USE_TRASH='true',
                RCLONE_DRIVE_CHUNK_SIZE='8M',RCLONE_TPSLIMIT='8')

def free(need):
    require(shutil.disk_usage(STATE).free>need+4*GIB,'insufficient free space for isolated restore')

def log(*args):
    print(*args,flush=True)

class Vault:
    def __init__(self,kind):
        self.kind=kind
    def connect(self):
        kind=self.kind
        self.env=dict(os.environ,**drive(),GOMAXPROCS='2',GOMEMLIMIT='650MiB',
                      RESTIC_PASSWORD=password((CONFIG/'key').read_bytes(),kind),
                      RESTIC_CACHE_DIR='/var/cache/nmbc-vault',
                      RESTIC_REPOSITORY='rclone:vault:NMBC-'+kind+'-v1')
    def run(self,*args):
        result=subprocess.run(['restic','-o','rclone.connections=5',*map(str,args)],
            env=self.env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        if result.returncode:
            # Do not emit arbitrary paths, server responses or credential material to the journal.
            reason='unknown'
            for word in ['repository does not exist','not found','does not exist','permission denied',
                         '403','429','401','quota','timeout','unauthorized','lock','no space','password',
                         'changed while','failed to read','unknown flag','invalid','unable to save','exit status']:
                if word in result.stderr.lower():
                    reason=word
                    break
            raise RuntimeError(f'restic {args[0]} exit {result.returncode} ({reason})')
        return result.stdout
    def init(self):
        marker=STATE/(self.kind+'.repo')
        if not marker.exists():
            # Explicit bootstrap only. Never initialize a replacement during a scheduled job.
            require(sys.argv[-1]=='init','repository registration required')
            self.run('init','--repository-version','2')
            marker.write_text(json.loads(self.run('cat','config'))['id'])
        require(json.loads(self.run('cat','config'))['id']==marker.read_text(),'repository mismatch')
        log('Repository authenticated',self.kind)
    def backup(self,paths,options=()):
        log('Backup started',self.kind)
        lines=self.run('backup','--json','--pack-size','48','--host','nmbc-lms',
                       '--tag',self.kind,*options,*paths)
        summary=json.loads(lines.splitlines()[-1])
        snap=summary['snapshot_id']
        require(re.fullmatch('[a-f0-9]{8,64}',snap),'bad snapshot id')
        log('Backup uploaded',snap[:10],summary['total_files_processed'],'files',
            summary['total_bytes_processed'],'bytes')
        return snap
    def restore(self,snap,target,paths=()):
        args=[item for path in paths for item in ['--include',str(path)]]
        self.run('restore',snap,'--target',target,'--verify',*args)
    def retain(self):
        # Only prune after a verified snapshot. Scope retention to this host and tag.
        days,weeks=('30','8') if self.kind=='host' else ('7','4')
        args=['forget','--host','nmbc-lms','--tag',self.kind,'--keep-daily',days,'--keep-weekly',weeks]
        if self.kind=='host':
            args.extend(['--keep-monthly','6'])
        if datetime.datetime.now().weekday()==6:
            args.extend(['--prune','--max-repack-size','256M'])
        self.run(*args)
        log('Retention applied',self.kind)
    def stamp(self,snap,report):
        path=STATE/(self.kind+'.ok')
        tmp=path.with_suffix('.new')
        tmp.write_text(json.dumps(dict(snapshot=snap,utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),**report)))
        tmp.replace(path)
        log('RESTORE VERIFIED',self.kind,snap[:10],report)

@contextmanager
def locked(kind,defer=False):
    os.umask(0o077)
    require(socket.gethostname()=='nmbc-lms' and os.geteuid()==0,'wrong host')
    require(capture('docker','volume','inspect','nmbc-global-lms_lms_data','--format','{{.Mountpoint}}')==str(DATA),'unexpected volume')
    STATE.mkdir(mode=0o700,exist_ok=True)
    with (STATE/(kind+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        free(1*GIB)
        v=Vault(kind)
        if not defer:
            v.connect()
            v.init()
        yield v

def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        while b:=f.read(1024*1024):
            h.update(b)
    return h.hexdigest()

def files(root):
    out={}
    for p in sorted(root.rglob('*')):
        require(not p.is_symlink(),'unexpected symlink')
        if p.is_file():
            out[str(p.relative_to(root))]=[p.stat().st_size,digest(p)]
    return out

def video():
    with locked('video') as v:
        require(HLS.is_dir() and not HLS.is_symlink(),'missing HLS')
        groups=[]
        for p in sorted(HLS.iterdir()):
            require(p.is_dir() and re.fullmatch('lesson_[0-9]+',p.name),'unexpected HLS directory')
            groups.append((p,sum(f.stat().st_size for f in p.rglob('*') if f.is_file())))
        require(groups,'empty HLS source')
        snap=v.backup([HLS],['--compression','off'])
        # On scheduled runs restore changed directories plus a rotating sample.
        # Full readback on Sundays, initial enrollment, or after loss of the verified inventory.
        prior=STATE/'video.inventory'
        inventory={p.name:files(p) for p,_ in groups}
        all_groups=groups[:]
        now=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
        if prior.exists() and now.weekday()!=6 and sys.argv[-1]!='init':
            old=json.loads(prior.read_text())
            sample=now.toordinal()%len(groups)
            groups=[item for i,item in enumerate(groups) if i==sample or inventory[item[0].name]!=old.get(item[0].name)]
        # Never need a second full disk.
        batch=[]
        total=count=0
        for p,size in groups:
            batch.append(p)
            total+=size
            if total<3*GIB and p!=groups[-1][0]:
                continue
            free(total)
            with tempfile.TemporaryDirectory(dir=STATE) as tmp:
                v.restore(snap,tmp,batch)
                for path in batch:
                    tree=files(path)
                    require(tree==files(Path(tmp)/path.relative_to('/')),'restored HLS differs')
                    count+=len(tree)
                log('Video batch restored',len(batch),'directories',count,'files so far')
            total=0
            batch=[]
        v.stamp(snap,dict(directories=len(groups),files=count,bytes=sum(x[1] for x in groups),total=len(all_groups)))
        new=prior.with_suffix('.tmp')
        new.write_text(json.dumps(inventory))
        new.replace(prior)
        v.retain()

if __name__=='__main__':
    if sys.argv[1:2]==['video']:
        video()
    elif sys.argv[1:2]==['status']:
        for kind in ('video','host','files','boot'):
            f=STATE/(kind+'.ok')
            print(kind,f.read_text() if f.exists() else 'not verified yet')
    else:
        sys.exit('vault.py video [init] | status')
