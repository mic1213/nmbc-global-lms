"""One-time guarded release of the NMBC manual Drive course sync."""
import json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from urllib.request import urlopen

REV='765c913094b3a1fb338da4b2c14d272009dcc080'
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

def drive_access():
    # Read only the configured root and its archive. Never start an import for a release test.
    js=r"""
import {getDriveAccessToken} from './server/gdrive.js';
import {readFileSync} from 'node:fs';
const root=readFileSync('server/nmbcYoutubeVideos.js','utf8').match(/Folder ID: ([\w-]+)/)[1];
const {token}=await getDriveAccessToken();
const get=async(path,params)=>{
 const res=await fetch('https://www.googleapis.com/drive/v3/files'+path+'?'+new URLSearchParams({supportsAllDrives:true,...params}),
 {headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Drive metadata status '+res.status);
 return res.json();
};
const info=await get('/'+root,{fields:'trashed,capabilities(canListChildren,canMoveChildrenWithinDrive)'});
if(info.trashed||!info.capabilities.canListChildren)throw Error('Root not readable');
const archives=await get('',{q:"'"+root+"' in parents and trashed=false and name='_已同步LMS' and mimeType='application/vnd.google-apps.folder'",
 includeItemsFromAllDrives:true, fields:'files(capabilities(canAddChildren)),incompleteSearch,nextPageToken'});
console.log('Drive root read OK, move children:',!!info.capabilities.canMoveChildrenWithinDrive,
 'archive found:',archives.files.length,'can add:',!!archives.files[0]?.capabilities.canAddChildren);
"""
    subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input=js.encode(),check=True)

def main():
    check(os.geteuid()==0 and socket.gethostname()=='nmbc-lms','host')
    os.chdir('/opt/nmbc-global-lms')
    check(git('branch','--show-current')=='main' and not git('status','--porcelain','-uno'),'main must be clean')
    old=git('rev-parse','HEAD')
    print('production',old[:7],flush=True)
    check(old=='dbb617708686047c76ff8217cea06ede71f6def0','unexpected production version')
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
        run('git','fetch','origin','feat/manual-sync')
        check(git('rev-parse','FETCH_HEAD')==REV,'fix revision')
        run('git','merge-base','--is-ancestor',old,REV)
        print('Preflight OK. Building pinned image',flush=True)
        archive=subprocess.check_output(['git','archive',REV])
        ret=subprocess.run(['docker','build','-q','-t',TAG,'-'],input=archive,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        check(ret.returncode==0,'image build')
        for test in ('test-course-sync.mjs','test-security.mjs','test-covers.mjs','test-focus.mjs','test-engine.js','test-export.mjs','test-auth.mjs'):
            run('docker','run','--rm','--network','none','-e','NODE_ENV=test',TAG,'node','server/'+test)
        drive_access()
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

if __name__=='__main__':
    main()
