"""One-time guarded release of the NMBC first sign-in form."""
import json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from urllib.request import urlopen

REV='40b3d0591a48d2736c08c527e8c45466292d7511'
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

def verify_layout():
    js=r"""
import {readdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='client/dist/assets/';
function asset(prefix) {
  const matched=readdirSync(dir).filter(f=>f.startsWith(prefix) && f.endsWith('.js'));
  assert.equal(matched.length,1);
  return readFileSync(dir+matched[0],'utf8');
}
const app=asset('index-'), classroom=asset('CourseRoom-');
assert.ok(app.includes('account-actions') && app.includes('account-logout'));
assert.ok(classroom.includes('chapter-toggle') && classroom.includes('classroom-chapters'));
const admin=asset('AdminDashboard-');
assert.ok(admin.includes('hls-action') && admin.includes('release') && admin.includes('encode'));
const theme=readdirSync(dir).find(f=>f.startsWith('AdminDashboard-') && f.endsWith('.css'));
const css=readFileSync(dir+theme,'utf8');
assert.ok(css.includes('#057253') && css.includes('#ffca80'));
assert.ok(admin.includes('全堂直播') && admin.includes('全堂實體'));
assert.ok(classroom.includes('practice_confirmed') && app.includes('請補填通知信箱'));
assert.ok(app.includes('/api/auth/first-login') && app.includes('完成設定並登入'));
assert.ok(admin.includes('待首次設定') && admin.includes('尚未驗證'));
console.log('UI asset check OK');
"""
    subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input=js.encode(),check=True)

def main(previous_revision='9e111cd4f4a825b54acf7f3de6cece3d7aa6c9c1', revision=REV, branch='feat/first-sign-in', verify=verify_layout):
    tag='nmbc-checked:'+revision[:7]
    check(os.geteuid()==0 and socket.gethostname()=='nmbc-lms','host')
    os.chdir('/opt/nmbc-global-lms')
    check(git('branch','--show-current')=='main' and not git('status','--porcelain','-uno'),'main must be clean')
    old=git('rev-parse','HEAD')
    print('production',old[:7],flush=True)
    check(old==previous_revision,'unexpected production version')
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
        run('git','fetch','origin',branch)
        check(git('rev-parse','FETCH_HEAD')==revision,'fix revision')
        run('git','merge-base','--is-ancestor',old,revision)
        print('Preflight OK. Building pinned image',flush=True)
        archive=subprocess.check_output(['git','archive',revision])
        ret=subprocess.run(['docker','build','-q','-t',tag,'-'],input=archive,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        check(ret.returncode==0,'image build')
        for test in ('test-media.mjs','test-course-sync.mjs','test-security.mjs','test-covers.mjs','test-focus.mjs','test-engine.js','test-export.mjs','test-auth.mjs','test-first-login.mjs'):
            run('docker','run','--rm','--network','none','-e','NODE_ENV=test',tag,'node','server/'+test)
        print('STAGE OK',flush=True)
        return
    check(sys.argv[1:]==['deploy'],'use stage or deploy')
    run('git','fetch','origin','main')
    check(git('rev-parse','FETCH_HEAD')==revision,'main revision')
    expected=output('docker','image','inspect',tag,'--format','{{.Id}}')
    previous=current['Image']
    run('docker','tag',previous,'nmbc-previous:'+old[:7])
    backup()
    run('git','merge','--ff-only','--quiet',revision)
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
    verify()

if __name__=='__main__':
    main()
