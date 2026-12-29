#!/usr/bin/python3
"""NMBC SQLite only. Run as root. No LMS database writes."""
import datetime as dt
import fcntl, hashlib, json, os, re, secrets, sqlite3, subprocess, sys, tempfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path('/var/backups/nmbc')
KEY = Path('/etc/nmbc-backup/key')
FOLDER = KEY.with_name('folder')
ZONE = dt.timezone(dt.timedelta(hours=8))
MAGIC = b'NMBC1'
API = 'https://www.googleapis.com/drive/v3/files'
PAT = r'nmbc-(\d{8})-\d{6}-[0-9a-f]{8}\.enc'

def check(db):
    if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
        raise ValueError('SQLite integrity failed')
    tables = ['users','courses','course_enrollments','lesson_progress','course_credits','assignment_submissions']
    return [db.execute('SELECT count(*) FROM '+t).fetchone()[0] for t in tables]

def restore(blob, key, path):
    if not blob.startswith(MAGIC):
        raise ValueError('format')
    data = AESGCM(key).decrypt(blob[5:17],blob[17:],MAGIC)
    with path.open('xb') as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    db = sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)
    try:
        return check(db)
    finally:
        db.close()

def snapshot(src, key, tmp):
    db = sqlite3.connect(src.as_uri()+'?mode=ro',uri=True)
    dest = sqlite3.connect(str(tmp/'snapshot.db'))
    try:
        db.execute('BEGIN')
        counts = check(db)
        db.backup(dest,pages=128)
    finally:
        db.close()
        dest.close()
    nonce = secrets.token_bytes(12)
    blob = MAGIC + nonce + AESGCM(key).encrypt(nonce,(tmp/'snapshot.db').read_bytes(),MAGIC)
    enc = tmp/'verified.enc'
    with enc.open('xb') as f:
        f.write(blob)
        f.flush()
        os.fsync(f.fileno())
    if restore(enc.read_bytes(),key,tmp/'local.db') != counts:
        raise ValueError('local row check')
    return enc,counts

def cloud(folder, path, key, counts, tmp, now):
    if not re.fullmatch('[a-zA-Z0-9_-]{10,100}',folder):
        raise ValueError('folder')
    js = "import {getDriveWriteAccessToken} from './server/gdrive.js';process.stdout.write((await getDriveWriteAccessToken()).token)"
    token = subprocess.check_output(['docker','exec','nmbc-global-lms','node','--input-type=module','-e',js],stderr=subprocess.DEVNULL,timeout=45).decode().strip()
    if not token or not token.isascii() or any(x.isspace() for x in token):
        raise ValueError('Drive authorization missing')
    def request(url, method='GET', data=None, mime='application/json', raw=False):
        req = Request(url,method=method,data=data,headers={'Authorization':'Bearer '+token,'Content-Type':mime})
        with urlopen(req,timeout=90) as resp:
            b = resp.read()
            return b if raw else json.loads(b)
    meta = request(API+'/'+folder+'?supportsAllDrives=true&fields=driveId,trashed,capabilities')
    if not meta.get('driveId') or meta['trashed'] or not meta['capabilities']['canAddChildren']:
        raise ValueError('no shared drive write access')
    data = path.read_bytes()
    boundary = secrets.token_hex(20)
    tag = hashlib.sha256(key).hexdigest()[:20]
    info = dict(name=path.name,parents=[folder],appProperties={'nmbcBackup':tag})
    part = ('--'+boundary).encode()
    payload = part+b'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+json.dumps(info).encode()+b'\r\n'+part+b'\r\nContent-Type: application/octet-stream\r\n\r\n'+data+b'\r\n'+part+b'--\r\n'
    uploaded = request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true','POST',payload,'multipart/related; boundary='+boundary)
    remote = request(API+'/'+uploaded['id']+'?alt=media&supportsAllDrives=true',raw=True)
    if remote != data or restore(remote,key,tmp/'remote.db') != counts:
        raise ValueError('Drive readback failed')
    print('DRIVE download + restore OK',flush=True)
    query = dict(q="'"+folder+"' in parents and trashed=false and appProperties has { key='nmbcBackup' and value='"+tag+"' }",corpora='drive',driveId=meta['driveId'],includeItemsFromAllDrives='true',supportsAllDrives='true',fields='nextPageToken,files(id,name)',pageSize=100)
    files=[]
    while True:
        res=request(API+'?'+urlencode(query))
        files.extend(res['files'])
        if not res.get('nextPageToken'):
            break
        query['pageToken']=res['nextPageToken']
    for name,ident in expired([(x['name'],x['id']) for x in files],now,90):
        request(API+'/'+ident+'?supportsAllDrives=true','PATCH',b'{"trashed":true}')

def expired(items,now,days):
    kept=set()
    for name,ident in sorted(items,reverse=True):
        m=re.fullmatch(PAT,name)
        if not m:
            continue
        day=dt.datetime.strptime(m[1],'%Y%m%d').date()
        if (now.date()-day).days < days:
            continue
        month=day.year*12+day.month
        if now.year*12+now.month-month < 12 and month not in kept:
            kept.add(month)
            continue
        yield name,ident

def main():
    os.umask(0o077)
    if len(sys.argv)==4 and sys.argv[1]=='restore':
        restore(Path(sys.argv[2]).read_bytes(),KEY.read_bytes(),Path(sys.argv[3]).absolute())
        print('Restored to new file. Integrity OK')
        return
    if len(sys.argv)!=1:
        raise SystemExit('usage: backup.py [restore INPUT.enc NEW.db]')
    lock=(ROOT/'lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    if not KEY.exists():
        if any(ROOT.glob('*.enc')) or FOLDER.exists():
            raise ValueError('missing original key')
        with KEY.open('xb') as f:
            f.write(secrets.token_bytes(32))
            f.flush()
            os.fsync(f.fileno())
    key=KEY.read_bytes()
    if len(key)!=32:
        raise ValueError('invalid key')
    mount=subprocess.check_output(['docker','volume','inspect','nmbc-global-lms_lms_data','--format','{{.Mountpoint}}'],text=True).strip()
    src=Path(mount)/'db/lms.db'
    if src.stat().st_size<1:
        raise ValueError('missing database')
    now=dt.datetime.now(ZONE)
    path=ROOT/(now.strftime('nmbc-%Y%m%d-%H%M%S-')+secrets.token_hex(4)+'.enc')
    with tempfile.TemporaryDirectory(dir=ROOT) as work:
        tmp=Path(work)
        enc,counts=snapshot(src,key,tmp)
        enc.rename(path)
        print('LOCAL restore + integrity + six row counts OK',path.name,path.stat().st_size,flush=True)
        for name,old in expired([(p.name,p) for p in ROOT.glob('*.enc')],now,30):
            old.unlink()
        if FOLDER.exists():
            cloud(FOLDER.read_text().strip(),path,key,counts,tmp,now)

if __name__=='__main__':
    main()
