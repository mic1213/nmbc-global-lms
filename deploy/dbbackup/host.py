"""Live NMBC system file backup plus isolated application and document restore."""
from contextlib import closing
import hashlib, json, os, secrets, shutil, sqlite3, stat, subprocess, sys, tarfile, tempfile, time
from pathlib import Path
from vault import (APP, CONFIG, DATA, GIB, STATE, VOLUMES, capture, digest, files, free,
                   locked, log, password, require, Vault)
import backup, boot

MATERIAL=Path('/var/lib/nmbc-material')
LOCAL=Path('/var/backups/nmbc-files')
PROJECT=Path('/opt/nmbc-global-lms')
CADDY='nmbc-lms-caddy'
CADDYDATA=VOLUMES/'nmbc-global-lms_caddy_data/_data'

def stage_data(source,out):
    """The SQLite snapshot is authoritative. Missing local attachments must fail the drill."""
    base=source/'uploads'
    require(base.is_dir() and not base.is_symlink(),'missing uploads directory')
    (out/'db').mkdir(parents=True,exist_ok=False)
    dbfile=out/'db/lms.db'
    with closing(sqlite3.connect((source/'db/lms.db').as_uri()+'?mode=ro',uri=True)) as live:
        with closing(sqlite3.connect(dbfile)) as dest:
            live.backup(dest,pages=256)
            counts=backup.check(dest)
            refs=dest.execute("select file_path,file_size from assignment_submissions where coalesce(file_path,'')<>''").fetchall()
            dest.execute('PRAGMA journal_mode=DELETE')
    before=files(base)
    for path,n in refs:
        require(path==Path(path).name and path in before,'database references missing attachment')
        require(n is None or before[path][0]==n,'attachment size mismatch')
    shutil.copytree(base,out/'uploads',symlinks=True)
    require(files(out/'uploads')==before,'uploads changed during copy')
    # Separate fixture outside uploads and SQLite, never displayed by the LMS.
    sample=out/'attachment-probe.bin'
    sample.write_bytes(secrets.token_bytes(65536))
    result=dict(sample=digest(sample),uploads=before,db=digest(dbfile),counts=counts,references=len(refs))
    (out/'proof.json').write_text(json.dumps(result))
    return result

def verify_data(out,proof):
    dbfile=out/'db/lms.db'
    require(digest(out/'attachment-probe.bin')==proof['sample'],'test attachment mismatch')
    require(digest(dbfile)==proof['db'] and files(out/'uploads')==proof['uploads'],'restore hash mismatch')
    with closing(sqlite3.connect(dbfile.as_uri()+'?mode=ro',uri=True)) as db:
        require(backup.check(db)==proof['counts'],'database mismatch')
    return dict(uploads=len(proof['uploads']),references=proof['references'],
                upload_bytes=sum(x[0] for x in proof['uploads'].values()))

def within(root,p):
    return Path(root)/p.relative_to('/')

def local_copy(out,proof):
    # Keep a short encrypted local history even if Drive is unavailable.
    v=Vault('files')
    v.env=dict(os.environ,RESTIC_REPOSITORY=str(LOCAL),
               RESTIC_PASSWORD=password((CONFIG/'key').read_bytes(),'files'),
               RESTIC_CACHE_DIR='/var/cache/nmbc-vault',GOMAXPROCS='2')
    if not LOCAL.exists():
        require(sys.argv[-1]=='init','local repository not registered')
        v.run('init','--repository-version','2')
    snap=v.backup([out])
    with tempfile.TemporaryDirectory(dir=STATE) as tmp:
        v.restore(snap,tmp)
        v.stamp(snap,verify_data(within(tmp,out),proof))
    v.run('forget','--keep-daily','14','--prune','--max-repack-size','200M')

def imageid(container):
    return capture('docker','inspect','--format','{{.Image}}',container)

def archive_images(out):
    ids=[imageid(APP),imageid(CADDY)]
    archive=out/'images.tar'
    subprocess.run(['docker','image','save','-o',str(archive),*ids],check=True,timeout=600)
    (out/'images.json').write_text(json.dumps(ids))
    return ids,digest(archive)

def verify_images(archive,ids,expected):
    require(digest(archive)==expected,'image archive hash mismatch')
    with tarfile.open(archive) as tf:
        manifest=json.load(tf.extractfile('manifest.json'))
        have=set()
        for item in manifest:
            cfg=tf.extractfile(item['Config']).read()
            have.add('sha256:'+hashlib.sha256(cfg).hexdigest())
            require(all(tf.getmember(layer).isfile() for layer in item['Layers']),'missing image layer')
        # Docker using containerd may report an OCI image index or manifest ID.
        def has_config(ref):
            algo,value=ref['digest'].split(':',1)
            require(algo=='sha256','unsupported image digest')
            try:
                raw=tf.extractfile('blobs/sha256/'+value).read()
            except KeyError:
                return False # platform variant not present on this host
            require(hashlib.sha256(raw).hexdigest()==value,'OCI manifest checksum mismatch')
            doc=json.loads(raw)
            if 'manifests' in doc:
                ok=any(has_config(r) for r in doc['manifests'])
            else:
                ok=doc.get('config',{}).get('digest') in have
            if ok:
                have.add(ref['digest'])
            return ok
        if 'index.json' in tf.getnames():
            for ref in json.load(tf.extractfile('index.json'))['manifests']:
                has_config(ref)
        require(set(ids)<=have,'image identity mismatch')

def test_app(data,image):
    # Use immutable local image whose ID was verified against the recovered archive.
    name='nmbc-drill-'+secrets.token_hex(6)
    env=dict(os.environ,JWT_SECRET=secrets.token_hex(32))
    subprocess.run(['docker','run','-d','--rm','--name',name,'--network','none',
                    '--cap-drop=ALL','--security-opt=no-new-privileges','--memory=512m','--cpus=0.5',
                    '--mount','type=bind,src='+str(data)+',dst=/data','--pull=never',
                    '-e','JWT_SECRET',image],check=True,stdout=subprocess.DEVNULL,env=env,timeout=60)
    try:
        for _ in range(25):
            try:
                health=json.loads(capture('docker','exec',name,'curl','-fsS','http://127.0.0.1:3000/api/health',timeout=5))
                if health.get('ok') and health.get('storageMode')=='persistent_volume':
                    for path in ['/login','/staff-cms']:
                        require('id="root"' in capture('docker','exec',name,'curl','-fsS','http://127.0.0.1:3000'+path),'SPA not served')
                    return
            except (subprocess.SubprocessError,ValueError):
                pass
            time.sleep(1)
        raise RuntimeError('offline application drill failed')
    finally:
        subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=45)

def excludes():
    paths=['/dev','/run','/sys','/proc','/tmp','/var/tmp','/var/cache','/var/log',
           '/var/lib/containerd','/var/lib/apt/lists','/var/lib/systemd/coredump',
           '/root/.cache','/swap.img','/swapfile','/lost+found','/var/backups/nmbc',
           STATE,LOCAL,CONFIG/'key',DATA/'hls_cache',DATA/'tmp_transcode',DATA/'uploads',DATA/'db']
    paths.extend(p for p in VOLUMES.parent.iterdir() if p!=VOLUMES)
    paths.extend([VOLUMES/'metadata.db',VOLUMES/'backingFsBlockDev'])
    return [item for p in paths for item in ['--exclude',str(p)]]

def host():
    with locked('host',defer=True) as v:
        size=sum(p.stat().st_size for p in (DATA/'uploads').rglob('*') if p.is_file())
        free(2*size+6*GIB)
        MATERIAL.mkdir(mode=0o700,exist_ok=False)
        try:
            out=MATERIAL/'lms'
            proof=stage_data(DATA,out)
            local_copy(out,proof)
            v.connect()
            v.init()
            ids,archive_hash=archive_images(MATERIAL)
            verify_images(MATERIAL/'images.tar',ids,archive_hash)
            log('Both active image identities verified before upload')
            meta={'version':capture('git','-C',str(PROJECT),'rev-parse','HEAD'),
                  'images':ids,'tar_sha256':archive_hash,
                  'disks':json.loads(capture('lsblk','-J','-o','NAME,TYPE,SIZE,FSTYPE,UUID,PARTUUID,MOUNTPOINT')),
                  'packages':capture('dpkg-query','-W'),'units':capture('systemctl','list-unit-files','--no-pager'),
                  'repos':{p.stem:p.read_text() for p in STATE.glob('*.repo')}}
            (MATERIAL/'inventory.json').write_text(json.dumps(meta))
            (MATERIAL/'partition-table.txt').write_text(capture('sfdisk','--dump','/dev/sda'))
            critical=[PROJECT/'.env',PROJECT/'Caddyfile',PROJECT/'docker-compose.yml',
                      Path('/etc/fstab'),Path('/etc/passwd'),Path('/usr/local/sbin/nmbc-backup'),
                      Path('/etc/systemd/system/nmbc-db.timer'),Path('/var/lib/dpkg/status')]
            hashes={p:digest(p) for p in critical}
            require(Path('/boot/efi').is_mount() and CADDYDATA.is_dir(),'expected EFI or proxy data unavailable')
            snap=v.backup(['/','/boot/efi'],['--one-file-system',*excludes()])
        finally:
            shutil.rmtree(MATERIAL)
        free(5*GIB+size)
        with tempfile.TemporaryDirectory(dir=STATE) as tmp:
            v.restore(snap,tmp)
            root=Path(tmp)
            restored=within(root,MATERIAL)
            require(not within(root,CONFIG/'key').exists(),'unexpected raw backup key')
            require(all(digest(within(root,p))==value for p,value in hashes.items()),'host files mismatch')
            require(any((root/'boot/efi').rglob('*.efi')) or any((root/'boot/efi').rglob('*.EFI')),'EFI missing')
            require(any((root/'boot').glob('vmlinuz*')) and (root/'usr/bin/bash').is_file(),'kernel or shell missing')
            require(any(within(root,CADDYDATA).rglob('*.crt')),'Caddy certificates missing')
            verify_images(restored/'images.tar',ids,archive_hash)
            report=verify_data(restored/'lms',proof)
            log('OS, EFI, proxy, images, SQLite and attachments verified',report)
            test_app(restored/'lms',ids[0])
            log('Isolated LMS health and login pages OK')
            import datetime
            do_boot='drill' in sys.argv or datetime.datetime.now(backup.ZONE).weekday()==6
            if do_boot:
                boot.drill(root)
            v.stamp(snap,dict(**report,revision=meta['version'][:7],probe='ok',boot=do_boot,offline_http='ok'))
            if do_boot:
                (STATE/'boot.ok').write_bytes((STATE/'host.ok').read_bytes())
        require(json.loads(capture('curl','-fsS','https://lms.nmbc-academy.org/api/health'))['ok'],'public health check failed')
        log('Production health OK')
        v.retain()

if __name__=='__main__':
    host()
