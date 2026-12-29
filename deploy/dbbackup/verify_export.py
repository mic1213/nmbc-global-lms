"""Verify the offline export command against a proven local and a proven Drive snapshot."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
from vault import CONFIG, STATE, drive, require
from host import LOCAL

def verify(kind):
    good=json.loads((STATE/(kind+'.ok')).read_text())
    with tempfile.TemporaryDirectory(dir=STATE) as tmp:
        remote=kind=='host'
        repo='rclone:vault:NMBC-host-v1' if remote else str(LOCAL)
        env=dict(os.environ,**(drive() if remote else {}))
        args=[sys.executable,str(Path(__file__).with_name('recover_files.py')),kind,repo,str(CONFIG/'key')]
        listing=subprocess.check_output(args,env=env,timeout=120)
        require(good['snapshot'].encode() in listing,'verified id not found')
        out=Path(tmp)/'new'
        cmd=[*args,'--snapshot',good['snapshot'],'--target',str(out)]
        if remote:
            cmd.append('--only-lms')
        subprocess.run(cmd,env=env,check=True,timeout=900)
        require(not (out/'tree/etc').exists(),'unexpected extraction scope')
        print('Clean export verified',kind,good['snapshot'][:10],flush=True)
if __name__=='__main__':
    os.umask(0o077)
    verify('files')
    verify('host')
