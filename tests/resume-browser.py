from playwright.sync_api import sync_playwright
import os,subprocess,tempfile,secrets
from pathlib import Path
script="""
import express from 'express'
import {db,initDatabase} from './server/db.js'
import {hashPassword} from './server/auth.js'
import {transcodeLessonToEncryptedHls} from './server/hlsEngine.js'
initDatabase()
const uid=db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('QA','test@qa.invalid',?,'QA','student')").run(hashPassword(process.env.QAPW)).lastInsertRowid
const l=db.prepare("select * from lessons limit 1").get()
db.prepare("INSERT INTO course_enrollments(course_id,user_id,status) VALUES(?,?,'ENROLLED')").run(l.course_id,uid)
db.prepare("update lessons set video_source_type='demo_local',video_url='/api/videos/demo/lecture-1.mp4' where id=?").run(l.id)
if (process.env.HLS==='yes')await transcodeLessonToEncryptedHls(db.prepare('select * from lessons where id=?').get(l.id))
const app=express()
app.use(express.json())
for(const name of ['auth','courses','progress','videos','assignments'])app.use('/api/'+name,(await import('./server/routes/'+name+'.js')).default)
app.use(express.static('client/dist'))
app.get('*',(req,res)=>res.sendFile(process.cwd()+'/client/dist/index.html'))
const server=app.listen(0,'127.0.0.1',()=>console.log('READY',server.address().port,l.course_id))
"""
def device(width):
 p=b.new_page(viewport={'width':width,'height':840})
 p.set_default_timeout(10000)
 p.on('pageerror',lambda e: print(str(e)[:80]))
 p.goto(base+'/login')
 p.fill('#login-identifier','QA')
 p.fill('#login-password',pw)
 p.locator('button[type=submit]').click()
 p.wait_for_selector('.focus-course')
 if width==1440:p.goto(base+'/myclass/'+cid)
 else:p.locator('.focus-course button').click()
 p.wait_for_function("document.querySelector('video')?.readyState>=1")
 return p
with sync_playwright() as pl:
 b=pl.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
 for mode in ['no','yes']:
  with tempfile.TemporaryDirectory() as d:
   pw=secrets.token_hex(16)
   ps=subprocess.Popen(['node','--input-type=module','-e',script],stdout=subprocess.PIPE,text=True,env=dict(os.environ,QAPW=pw,HLS=mode,LMS_STORAGE_DIR=d,NODE_ENV='production',JWT_SECRET=secrets.token_hex(32),NMBC_BOOTSTRAP_PASSWORD=secrets.token_hex(18)))
   try:
    line=next(x for x in ps.stdout if x.startswith('READY'))
    _,port,cid=line.split()
    base='http://127.0.0.1:'+port
    a=device(1440)
    assert a.locator('.chapter-list').is_visible()
    assert not a.locator('.chapter-toggle').is_visible()
    a.locator('video').evaluate('v=>v.play()')
    a.wait_for_function("document.querySelector('video').currentTime>6")
    with a.expect_response('**/video-heartbeat') as resp:a.locator('video').evaluate('v=>v.pause()')
    saved=resp.value.json()['lastPosition']
    assert saved>5.8,saved
    a.close()
    m=device(390)
    m.wait_for_function("document.querySelector('video').currentTime>5")
    got=m.locator('video').evaluate('v=>v.currentTime')
    print('HLS',mode,'saved',saved,'resumed',got,flush=True)
    assert abs(got-saved)<0.3
    m.locator('video').evaluate('v=>v.play()')
    m.wait_for_function("document.querySelector('video').currentTime>7.6")
    with m.expect_response('**/video-heartbeat') as ret:m.evaluate("window.dispatchEvent(new Event('pagehide'))")
    hidden=ret.value.json()['lastPosition']
    assert hidden>7.5
    print('pagehide',hidden,flush=True)
    toggle=m.locator('.chapter-toggle')
    assert toggle.get_attribute('aria-expanded')=='false'
    assert toggle.bounding_box()['y']>m.locator('.video-stage').bounding_box()['y']
    toggle.click()
    m.locator('.lesson-nav-item.active').click()
    m.wait_for_function("document.activeElement.matches('.classroom-workspace')")
    assert not m.locator('.chapter-list').is_visible()
    m.locator('.account summary').click()
    actions=m.locator('.account-actions button')
    assert actions.count()==2
    left,right=(actions.nth(i).bounding_box() for i in range(2))
    assert left['y']==right['y'] and left['x']+left['width']<right['x']
    logout=m.locator('.account-logout')
    assert logout.bounding_box()['width']>=left['width']+right['width']
    assert logout.bounding_box()['y']<left['y']
    with m.expect_response('**/auth/preferences') as pref:
     m.locator('.account .select').select_option('Asia/Tokyo')
    assert pref.value.ok
    logout.click()
    m.wait_for_selector('#login-password')
    print('PASS chapter navigation, account layout, timezone and logout',flush=True)
    m.close()
   finally:ps.terminate();ps.wait()
