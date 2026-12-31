"""Receive a pinned, one-time sealed roster in the existing private backup area.
No sharing change, plaintext staging file, mail or account activation message.
"""
import sys,os,hashlib,json,subprocess,socket,time,re
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request,urlopen
from cryptography.hazmat.primitives import serialization,hashes
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey,X25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from intake import REV,TAG,APP,inspect,output,git,health,check
import roster

path=Path('/run/nmbc-intake.key')
def mail(pause):
    js="""
import {db} from './server/db.js';
import {getPublicEmailSettings} from './server/mailer.js';
if (pause) {
 db.exec('BEGIN IMMEDIATE');
 const row=db.prepare("SELECT value FROM system_settings WHERE key='email_settings'").get();
 if(row && getPublicEmailSettings().enabled) {
   const settings=JSON.parse(row.value);
   settings.enabled=false;
   db.prepare("UPDATE system_settings SET value=?,updated_at=datetime('now') WHERE key='email_settings'").run(JSON.stringify(settings));
 }
 db.exec('COMMIT');
}
const count=db.prepare("SELECT COUNT(*) n,MAX(id) last FROM email_logs").get();
const course=db.prepare("SELECT credits, assignment_required FROM courses WHERE code='NMBC-TONGUES'").get();
console.log(JSON.stringify({enabled:getPublicEmailSettings().enabled,count,course}));
"""
    proc=subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input='const pause='+json.dumps(pause)+';'+js,capture_output=True,text=True,check=True)
    summary=json.loads(proc.stdout)
    print('MAIL / COURSE',summary,flush=True)
    return summary

def get_key():
    check(path.exists() and path.stat().st_uid==0 and not(path.stat().st_mode & 0o077),'key')
    check(time.time()-path.stat().st_mtime<7200,'expired')
    return X25519PrivateKey.from_private_bytes(path.read_bytes())

def receive(ref):
    check(re.fullmatch('[0-9a-f]{24}',ref),'package reference')
    private=get_key()
    folder=Path('/etc/nmbc-backup/folder').read_text().strip()
    check(re.fullmatch('[a-zA-Z0-9_-]{10,100}',folder),'folder')
    js="import {getDriveAccessToken} from './server/gdrive.js';process.stdout.write((await getDriveAccessToken()).token)"
    tok=output('docker','exec',APP,'node','--input-type=module','-e',js)
    api='https://www.googleapis.com/drive/v3/files'
    def read(uri):
        with urlopen(Request(api+uri,headers={'Authorization':'Bearer '+tok}),timeout=40) as r:
            return r.read(60000)
    p=dict(q=f"'{folder}' in parents and trashed=false and name='intake-{ref}.enc'",includeItemsFromAllDrives='true',supportsAllDrives='true',fields='files(id,size)')
    hits=json.loads(read('?'+urlencode(p)))['files']
    check(len(hits)==1 and 60<int(hits[0]['size'])<60000,'package not uniquely visible')
    data=read('/'+hits[0]['id']+'?alt=media&supportsAllDrives=true')
    check(hashlib.sha256(data).hexdigest()[:24]==ref,'package hash')
    shared=private.exchange(X25519PublicKey.from_public_bytes(data[:32]))
    info=b'NMBC-roster-v1'
    key=HKDF(algorithm=hashes.SHA256(),length=32,salt=None,info=info).derive(shared)
    packet=json.loads(AESGCM(key).decrypt(data[32:44],data[44:],info))
    check(packet['document']==roster.DOCUMENT and packet['modified']==roster.MODIFIED,'wrong source')
    return [packet['header'],['博士','D-EXCLUDED','','EXCLUDED']]+packet['rows']

def main():
    check(socket.gethostname()=='nmbc-lms' and os.geteuid()==0,'wrong host')
    os.chdir('/opt/nmbc-global-lms')
    check(git('rev-parse','HEAD')==REV and health(),'version or health')
    check(inspect('{{.Image}}')==output('docker','image','inspect',TAG,'--format','{{.Id}}'),'image')
    args=sys.argv[1:]
    if args==['prepare']:
        mail(False)
        check(not mail(True)['enabled'],'pause')
        if not path.exists():
            os.umask(0o077)
            with path.open('xb') as f: f.write(os.urandom(32))
        key=get_key()
        print('PUBLIC',key.public_key().public_bytes(serialization.Encoding.Raw,serialization.PublicFormat.Raw).hex())
    elif args==['finish']:
        check(not mail(False)['enabled'],'mail status')
        path.unlink(missing_ok=True)
        print('TRANSFER KEY REMOVED')
    else:
        check(len(args) in (2,3) and args[0] in ('plan','apply','verify'),'operation')
        before=mail(False)
        check(not before['enabled'],'mail enabled')
        roster.source=lambda: receive(args[1])
        sys.argv=[sys.argv[0],args[0]]+args[2:]
        roster.main()
        check(mail(False)==before,'mail or course changed')
if __name__=='__main__':
    try: main()
    except Exception as err: sys.exit('STOP: '+type(err).__name__)
