#!/usr/bin/python3
"""Password-wrapped independent recovery kit. Never print or persist passwords."""
import getpass, hmac, json, os, re, secrets, subprocess, sys
from pathlib import Path
from urllib.request import Request, urlopen
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from cryptography.exceptions import InvalidTag

MAGIC = b'NMBC-key-v1'
CONFIG = Path('/etc/nmbc-backup')
def derive(password,salt):
    return Scrypt(salt=salt,length=32,n=2**17,r=8,p=1).derive(password)
def wrap(key,password):
    if len(key)!=32:
        raise ValueError('Missing 256-bit key')
    salt,nonce=secrets.token_bytes(16),secrets.token_bytes(12)
    return MAGIC+salt+nonce+AESGCM(derive(password,salt)).encrypt(nonce,key,MAGIC)
def unwrap(data,password):
    if len(data)!=len(MAGIC)+76 or not data.startswith(MAGIC):
        raise ValueError('Not an NMBC key recovery file')
    raw=data[len(MAGIC):]
    return AESGCM(derive(password,raw[:16])).decrypt(raw[16:28],raw[28:],MAGIC)
def upload(folder,data):
    if not re.fullmatch('[a-zA-Z0-9_-]{10,100}',folder):
        raise ValueError('Invalid folder')
    js = "import {getDriveWriteAccessToken} from './server/gdrive.js';process.stdout.write((await getDriveWriteAccessToken()).token)"
    token=subprocess.check_output(['docker','exec','nmbc-global-lms','node','--input-type=module','-e',js],stderr=subprocess.DEVNULL,timeout=45).decode().strip()
    headers={'Authorization':'Bearer '+token}
    boundary=secrets.token_hex(20)
    name='NMBC-recovery-'+secrets.token_hex(5)+'.wrapped'
    meta=json.dumps(dict(name=name,parents=[folder])).encode()
    sep=b'--'+boundary.encode()
    body=sep+b'\r\nContent-Type: application/json\r\n\r\n'+meta+b'\r\n'+sep+b'\r\nContent-Type: application/octet-stream\r\n\r\n'+data+b'\r\n'+sep+b'--\r\n'
    req=Request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',data=body,headers={**headers,'Content-Type':'multipart/related; boundary='+boundary})
    with urlopen(req,timeout=60) as res:
        ident=json.load(res)['id']
    req=Request('https://www.googleapis.com/drive/v3/files/'+ident+'?alt=media&supportsAllDrives=true',headers=headers)
    with urlopen(req,timeout=60) as res:
        return name,res.read()

def main():
    os.umask(0o077)
    if not sys.stdin.isatty():
        sys.exit('Interactive terminal required')
    if len(sys.argv)==4 and sys.argv[1]=='recover':
        key=unwrap(Path(sys.argv[2]).read_bytes(),getpass.getpass('Recovery passphrase: ').encode())
        with Path(sys.argv[3]).open('xb') as f:
            os.fchmod(f.fileno(),0o600)
            f.write(key)
        print('Recovery OK. Protect new key file.')
        return
    if sys.argv[1:]!=['enroll']:
        sys.exit('Usage: custody.py enroll | recover FILE.wrapped NEW_KEY_FILE')
    key=(CONFIG/'key').read_bytes()
    phrase=getpass.getpass('New recovery passphrase (20+ ASCII chars, hidden): ').encode()
    if len(phrase.strip())<20 or not phrase.isascii() or len(set(phrase))<8:
        sys.exit('Use a unique random passphrase, 20+ ASCII characters. No change made.')
    repeat=getpass.getpass('Repeat recovery passphrase (hidden): ').encode()
    if not hmac.compare_digest(phrase,repeat):
        sys.exit('Mismatch. No change made.')
    data=wrap(key,phrase)
    if not hmac.compare_digest(unwrap(data,repeat),key):
        sys.exit('Self-test failed')
    name,remote=upload((CONFIG/'folder').read_text().strip(),data)
    recovered=unwrap(remote,repeat)
    if not hmac.compare_digest(key,recovered):
        sys.exit('Remote key verification failed')
    import tempfile,backup
    latest=max(backup.ROOT.glob('nmbc-*.enc'))
    with tempfile.TemporaryDirectory(dir=backup.ROOT) as tmp:
        backup.restore(latest.read_bytes(),recovered,Path(tmp)/'check.db')
    print('RECOVERY OK: Drive readback, key match, SQLite restore and integrity',name,latest.name)
if __name__=='__main__':
    try:
        main()
    except InvalidTag:
        sys.exit('Wrong passphrase or file authentication failed.')
