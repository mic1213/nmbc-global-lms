import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'nmbc-login-'));
process.env.LMS_STORAGE_DIR = dir;
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = randomUUID();
process.env.NMBC_BOOTSTRAP_PASSWORD = randomUUID();
const { db, initDatabase } = await import('./db.js');
let server;
try {
  initDatabase();
  initDatabase();
  const app = express();
  app.use(express.json());
  for (const name of ['auth','admin','videos','assignments','progress']) {
    app.use('/'+name,(await import('./routes/'+name+'.js')).default);
  }
  const { hashPassword } = await import('./auth.js');
  const { verifyPlaybackToken } = await import('./hlsEngine.js');
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:'+server.address().port;
  const request = (path,token,body,method) => fetch(base+path,{
    headers:{'Content-Type':'application/json',Authorization:token?'Bearer '+token:''},
    body:JSON.stringify(body), method:method || (body?'POST':'GET'),
  });
  const password = randomUUID();
  const uid = db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role,credit_adjustment) VALUES('S-TEST','s@example.invalid',?,'=EXAMPLE','student',2)").run(hashPassword(password)).lastInsertRowid;
  db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('A-TEST','a@example.invalid',?,'Admin','admin')").run(hashPassword(password));
  const login = async (identifier='S-TEST',portalRole='student') => {
    const r = await request('/auth/login',null,{identifier,password,portalRole});
    assert.equal(r.status,200);
    const data = await r.json();
    assert.ok(data.token && !('password_hash' in data.user) && !('active_session_id' in data.user));
    return data.token;
  };
  const admin = await login('A-TEST','admin');
  const a = await login(), b = await login();
  assert.equal((await request('/auth/me',a)).status,401);
  assert.equal((await request('/auth/me?token='+b)).status,401);
  assert.equal((await request('/admin/media-space', b)).status, 403);
  const space = await request('/admin/media-space', admin);
  assert.equal(space.headers.get('cache-control'), 'no-store');
  const {total, available} = await space.json();
  assert.ok(total > 0 && available >= 0 && available <= total);
  const csv = '/admin/students/export-csv';
  assert.equal((await request(csv,b)).status,403);
  assert.equal((await request(csv+'?studentId=bad',admin)).status,400);
  assert.equal((await request(csv+'?studentId=99999999',admin)).status,404);
  for (const path of [csv,csv+'?studentId='+uid]) {
    const r = await request(path,admin);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.ok((await r.text()).includes('"S-TEST","\'=EXAMPLE"'));
  }
  const adminConfirmation={identifier:'A-TEST',password};
  const tid=db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('T-SECOND','t@example.invalid',?,'Second','admin')").run(hashPassword(password)).lastInsertRowid;
  const account='/admin/accounts/'+tid;
  const patch=(data,token=admin)=>request(account,token,data,'PATCH');
  assert.equal((await patch({notes:'bad'})).status,403);
  assert.equal((await patch({notes:'bad',adminConfirmation:{identifier:'T-SECOND',password}})).status,403);
  assert.equal((await patch({notes:'bad',adminConfirmation:{identifier:'A-TEST',password:randomUUID()}})).status,403);
  assert.equal((await patch({notes:'bad',adminConfirmation},b)).status,403);
  assert.equal((await patch({new_password:password,adminConfirmation})).status,400);
  assert.equal((await patch({email:'S@EXAMPLE.INVALID',adminConfirmation})).status,409);
  assert.equal((await request('/admin/students/'+uid,admin,{full_name:'bad'},'PATCH')).status,403);
  const aid=db.prepare("SELECT id FROM users WHERE student_code='A-TEST'").get().id;
  assert.equal((await request('/admin/accounts/'+aid,admin,{role:'teacher',adminConfirmation},'PATCH')).status,400);
  const academic_level_id=db.prepare('SELECT id FROM academic_levels LIMIT 1').get().id;
  assert.equal((await patch({role:'student',academic_level_id,credit_adjustment:3,full_name:'Modified',adminConfirmation})).status,200);
  assert.equal((await patch({notes:'bad'})).status,403);
  const list=await (await request('/admin/accounts',admin)).json();
  const edited=list.accounts.find(a=>a.id===tid);
  assert.equal(edited.full_name,'Modified');
  assert.equal(edited.credit_adjustment,3);
  assert.notEqual(edited.notes,'bad');
  assert.ok(!('password_hash' in edited));
  assert.equal((await request('/admin/login-settings',admin,{adminConfirmation,studentSingleDevice:false,sessionDays:2,minPasswordLength:12},'PUT')).status,200);
  const c = await login();
  assert.equal((await request('/auth/me',b)).status,200);
  const ttl = db.prepare('SELECT max(expires_at)-unixepoch() AS remaining FROM login_sessions WHERE user_id=? AND sid=(SELECT active_session_id FROM users WHERE id=?)').get(uid,uid);
  assert.ok(Math.abs(ttl.remaining-172800)<10);
  const lesson = db.prepare('SELECT * FROM lessons LIMIT 1').get();
  db.prepare("INSERT INTO course_enrollments(course_id,user_id,status) VALUES(?,?,'ENROLLED')").run(lesson.course_id,uid);
  db.prepare("UPDATE users SET academic_level_id=(SELECT id FROM academic_levels WHERE code='BACH') WHERE id=?").run(uid);
  db.prepare("UPDATE courses SET assignment_required=1, credits=3 WHERE id=?").run(lesson.course_id);
  const bookmark = async (token, start, end) => (await request('/progress/video-heartbeat',token,{
    lessonId:lesson.id,segmentStart:start,segmentEnd:end,currentPosition:end,elapsedWallSeconds:3
  })).json();
  assert.equal((await bookmark(b,0,3.25)).lastPosition,3.25);
  assert.equal((await bookmark(c,3.25,9999)).lastPosition,3.25);
  assert.equal((await bookmark(c,3.25,4.5)).lastPosition,4.5);
  const attendance = () => request('/admin/attendance/in-person',admin,{userId:uid,courseId:lesson.course_id,allLessons:true,attended:true});
  const attended = await attendance();
  assert.equal(attended.status,200);
  assert.equal((await attended.json()).courseProgress.creditAwarded,false);
  const submission = db.prepare("INSERT INTO assignment_submissions(course_id,user_id,version,status) VALUES(?,?,1,'SUBMITTED')").run(lesson.course_id,uid);
  const grade = status=>request('/assignments/'+submission.lastInsertRowid+'/grade',admin,{status});
  assert.equal((await grade('NEEDS_REVISION')).status,200);
  const awards=()=>db.prepare("SELECT count(*) n FROM course_credits WHERE user_id=? AND status='AWARDED'").get(uid).n;
  assert.equal(awards(),0);
  assert.equal((await grade('APPROVED')).status,200);
  assert.equal(awards(),1);
  assert.equal((await (await request('/auth/me',b)).json()).user.earned_credits,5);
  db.prepare("UPDATE course_enrollments SET status='REVOKED' WHERE user_id=?").run(uid);
  assert.equal((await attendance()).status,409);
  assert.equal((await request('/assignments/course/'+lesson.course_id+'/submit',b,{})).status,403);
  assert.equal((await request('/progress/video-heartbeat',b,{lessonId:lesson.id})).status,403);
  db.prepare("UPDATE course_enrollments SET status='ENROLLED' WHERE user_id=?").run(uid);
  const pt = (await (await request('/videos/lesson/'+lesson.id+'/playback-token',b,{})).json()).playbackToken;
  assert.ok(verifyPlaybackToken(pt,lesson.id));
  assert.equal(verifyPlaybackToken(pt,lesson.id+1),null);
  assert.equal((await request('/auth/logout',b,{})).status,204);
  assert.equal(verifyPlaybackToken(pt,lesson.id),null);
  assert.equal((await request('/auth/me',b)).status,401);
  assert.equal((await request('/auth/me',c)).status,200);
  const change = newPassword => request('/auth/change-password',c,{currentPassword:password,newPassword});
  assert.equal((await change('short')).status,400);
  const fresh = (await (await change(randomUUID())).json()).token;
  assert.equal((await request('/auth/me',fresh)).status,200);
  assert.equal((await request('/auth/me',c)).status,401);
  assert.equal((await request('/admin/accounts/'+uid+'/reset-password',admin,{adminConfirmation,new_password:password},'POST')).status,200);
  assert.equal((await request('/auth/me',fresh)).status,401);
  const d = await login();
  db.prepare("UPDATE users SET status='suspended' WHERE id=?").run(uid);
  assert.equal((await request('/auth/me',d)).status,403);
  db.prepare("UPDATE users SET status='active' WHERE id=?").run(uid);
  assert.equal((await request('/auth/me',d)).status,401);
  assert.equal((await request('/auth/me',admin)).status,200);
  const manage=(id,action)=>request('/admin/accounts/'+id+'/manage',admin,{adminConfirmation,action});
  assert.equal((await manage(aid,'archive')).status,400);
  const made=await request('/admin/accounts',admin,{adminConfirmation,role:'student',academic_level_id,password,email:'roster@example.invalid',full_name:'Roster QA'});
  const testId=(await made.json()).account.id;
  assert.equal((await manage(testId,'delete')).status,409);
  assert.equal((await manage(testId,'archive')).status,200);
  assert.equal((await request('/admin/students/'+testId,admin,{adminConfirmation,status:'active'},'PATCH')).status,409);
  assert.equal((await manage(testId,'restore')).status,200);
  assert.equal((await manage(testId,'archive')).status,200);
  assert.equal((await manage(testId,'delete')).status,200);
  assert.equal((await manage(tid,'archive')).status,200);
  assert.equal((await manage(tid,'delete')).status,409);
  assert.equal((await manage(tid,'restore')).status,200);
  const {default:mailer}=await import('nodemailer');
  const {saveEmailSettings}=await import('./mailer.js');
  let delivered;
  mailer.createTransport=()=>({sendMail:async data=>{delivered=data;return {messageId:'isolated'};}});
  saveEmailSettings({enabled:true,mode:'gmail_smtp',smtpUser:'qa@example.invalid',smtpPass:randomUUID()});
  const student=await login();
  const email='updated@example.invalid';
  const emailChange=body=>request('/auth/change-email',student,{email,...body});
  assert.equal((await emailChange({currentPassword:randomUUID()})).status,400);
  assert.equal((await emailChange({currentPassword:password,email:'a@example.invalid'})).status,400);
  assert.equal((await emailChange({currentPassword:password})).status,200);
  assert.equal(delivered.to,email);
  assert.ok(delivered.html.includes('favicon-192x192.png'));
  const code=delivered.text.match(/[0-9]{6}/)[0];
  assert.equal((await emailChange({code:'000000'})).status,400);
  assert.equal((await emailChange({code})).status,200);
  assert.equal((await emailChange({code})).status,400);
  assert.ok(await login(email));
  const {getStoredToken,setStoredToken} = await import('../client/src/utils/api.js');
  if (setStoredToken) {
    const map = new Map();
    globalThis.localStorage = { getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k) };
    setStoredToken('test-student','student');
    setStoredToken('test-staff','staff');
    setStoredToken('','student');
    assert.equal(getStoredToken('student'),'');
    assert.equal(getStoredToken('staff'),'test-staff');
  }
  for (let i=0; i<=10; i++) {
    const attempt = await request('/auth/login',null,{identifier:'S-TEST',password:randomUUID(),portalRole:'student'});
    assert.equal(attempt.status,i<10 ? 401 : 429);
  }
  for(let i=0;i<6;i++) assert.equal((await patch({notes:'bad',adminConfirmation:{identifier:'A-TEST',password:randomUUID()}})).status,i<5?403:429);
  console.log('PASS account edits, reauthentication, sessions, password policy, playback, logout, reset, suspension and CSV permissions');
} finally {
  server?.close();
  db.close();
  rmSync(dir,{recursive:true,force:true});
}
