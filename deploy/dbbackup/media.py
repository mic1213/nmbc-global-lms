"""One-time guarded release of the NMBC six-field sync and media controls."""
import json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from urllib.request import urlopen

REV='732cf3f6bffd01b8dfa2471be1d2f75fffd2a841'
TAG='nmbc-checked:'+REV[:7]
APP='nmbc-global-lms'
DC=['docker','compose']
def check(ok,reason):
    if not ok: sys.exit('STOP: '+reason)
def output(*cmd):
    return subprocess.check_output(cmd,stderr=subprocess.DEVNULL,text=True).strip()
def run(*cmd):
    subprocess.run(cmd,check=True)
def git(*args):
    return output('git',*args)
def inspect(fmt):
    return output('docker','inspect',APP,'--format',fmt)
def health():
    for _ in range(40):
        try:
            if inspect('{{.State.Health.Status}}')=='healthy':
                with urlopen('https://lms.nmbc-academy.org/api/health',timeout=8) as r:
                    if json.load(r)['ok']: return True
        except Exception: pass
        time.sleep(2)
    return False
def backup():
    check(Path('/etc/nmbc-backup/folder').stat().st_size>8,'Drive folder')
    run('systemctl','start','nmbc-db.service')
    journal=output('journalctl','-u','nmbc-db.service','-n','12','--no-pager','-o','cat')
    last=journal[journal.rfind('LOCAL restore'):]
    check('DRIVE download + restore OK' in last,'Drive readback')
    print(last[:last.index('DRIVE download + restore OK')+27],flush=True)

def media_status():
    js=r"""
import {db} from './server/db.js';
import {mediaInventory} from './server/hlsEngine.js';
import {streamDriveVideo} from './server/gdrive.js';
db.exec('PRAGMA query_only=ON');
const items=mediaInventory();
const cached=items.filter(l=>l.ready);
console.log('inventory',items.length,'ready',cached.length,'GiB',(cached.reduce((s,l)=>s+l.bytes,0)/1024**3).toFixed(2));
const test=cached.find(l=>l.supported&&!l.local)||items.find(l=>l.supported&&!l.local);
if (test){
  const {gdrive_file_id}=db.prepare('SELECT gdrive_file_id FROM lessons WHERE id=?').get(test.id);
  const {upstream:r}=await streamDriveVideo(gdrive_file_id,'bytes=0-15',AbortSignal.timeout(20000));
  if(r?.status!==206){ await r?.body?.cancel(); throw Error('original check failed'); }
  const header=Buffer.from(await r.arrayBuffer());
  console.log('Drive MP4 sample',r.headers.get('content-type'),header.length===16 && header.toString('ascii',4,8)==='ftyp');
}
"""
    subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input=js.encode(),check=True)
    print('available GiB',round(shutil.disk_usage('/').free/1024**3,2))

def main():
    check(os.geteuid()==0 and socket.gethostname()=='nmbc-lms','host')
    os.chdir('/opt/nmbc-global-lms')
    check(git('branch','--show-current')=='main' and not git('status','--porcelain','-uno'),'main must be clean')
    old=git('rev-parse','HEAD')
    print('production',old[:7],flush=True)
    check(old=='765c913094b3a1fb338da4b2c14d272009dcc080','unexpected production version')
    check(shutil.disk_usage('/').free>12*1024**3,'free disk')
    cfg=json.loads(output(*DC,'config','--format','json'))
    env=cfg['services']['lms']['environment']
    key=env.get('JWT_SECRET') or ''
    check(len(key)>=32 and not key.startswith(('replace-with-','meridian-global-lms-dev-')), 'JWT configuration')
    current=json.loads(output('docker','inspect',APP))[0]
    check('JWT_SECRET='+key in current['Config']['Env'],'JWT configuration changed')
    check(any(m.get('Name')=='nmbc-global-lms_lms_data' and m['Destination']=='/data' for m in current['Mounts']),'storage mount')
    image=cfg['services']['lms'].get('image',cfg['name']+'-lms')
    check(image==current['Config']['Image'],'compose project')
    check(inspect('{{.State.Health.Status}}')=='healthy','existing health')
    if sys.argv[1:]==['stage']:
        run('git','fetch','origin','feat/media-control')
        check(git('rev-parse','FETCH_HEAD')==REV,'fix revision')
        run('git','merge-base','--is-ancestor',old,REV)
        print('Preflight OK. Building pinned image',flush=True)
        archive=subprocess.check_output(['git','archive',REV])
        ret=subprocess.run(['docker','build','-q','-t',TAG,'-'],input=archive,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        check(ret.returncode==0,'image build')
        for test in ('test-media.mjs','test-course-sync.mjs','test-security.mjs','test-covers.mjs','test-focus.mjs','test-engine.js','test-export.mjs','test-auth.mjs'):
            run('docker','run','--rm','--network','none','-e','NODE_ENV=test',TAG,'node','server/'+test)
        print('STAGE OK',flush=True)
        return
    check(sys.argv[1:]==['deploy'],'use stage or deploy')
    run('git','fetch','origin','main')
    check(git('rev-parse','FETCH_HEAD')==REV,'main revision')
    expected=output('docker','image','inspect',TAG,'--format','{{.Id}}')
    previous=current['Image']
    run('docker','tag',previous,'nmbc-previous:'+old[:7])
    backup()
    run('git','merge','--ff-only','--quiet',REV)
    def launch(sha):
        run('docker','tag',sha,image)
        run(*DC,'up','-d','--no-deps','--no-build','lms')
        if not health() or inspect('{{.Image}}')!=sha: raise RuntimeError('health')
    try:
        launch(expected)
    except Exception:
        print('Launch failed. Reinstating previous image.',flush=True)
        launch(previous)
        sys.exit('Prior image restored. Review checkout before next deployment.')
    print('LIVE OK',git('rev-parse','--short','HEAD'),flush=True)
    backup()
    print('POST-DEPLOY BACKUP OK',flush=True)
    media_status()

if __name__=='__main__':
    main()
