"""One-time cohort migration after deployment. No raw credential values in output."""
from pathlib import Path
import os, subprocess, sys, socket,json
from first import REV, TAG, APP, check, git, health, inspect, output, backup
from cohort import inspect_cohort

def main():
    check(socket.gethostname()=='nmbc-lms' and os.geteuid()==0,'host')
    os.chdir('/opt/nmbc-global-lms')
    check(health() and git('rev-parse','HEAD')==REV,'health or release')
    check(inspect('{{.Image}}')==output('docker','image','inspect',TAG,'--format','{{.Id}}'),'image')
    args=sys.argv[1:]
    check(args in (['apply'],['verify']),'apply or verify')
    mode=args[0]
    snapshot=''
    if mode=='apply':
        snapshot=inspect_cohort()
        backup()
        check(inspect_cohort()==snapshot,'changed')
    js='const [mode,snapshot]='+json.dumps([mode,snapshot])+';\n'+Path(__file__).with_name('initialize.mjs').read_text()
    proc=subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input=js,text=True,capture_output=True,timeout=90)
    print(proc.stdout,flush=True)
    check(proc.returncode==0,'check result before proceeding')
    if mode=='apply': backup()
    check(health(),'post-check')
    print('HEALTH OK')
if __name__=='__main__': main()
