import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'first-login-'));
Object.assign(process.env,{LMS_STORAGE_DIR:dir,NODE_ENV:'production',JWT_SECRET:randomUUID(),NMBC_BOOTSTRAP_PASSWORD:randomUUID()});
const {db,initDatabase}=await import('./db.js');
const {hashPassword}=await import('./auth.js');
let server;
try {
  initDatabase();
  const app=express();
  app.use(express.json());
  app.use('/auth',(await import('./routes/auth.js')).default);
  server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const request=(url,body,token)=>fetch('http://127.0.0.1:'+server.address().port+'/auth/'+url,{
    method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:token?'Bearer '+token:''},body:body?JSON.stringify(body):undefined
  });
  const login=(identifier,password=identifier)=>request('login',{identifier,password,portalRole:'student'});
  const create=db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role,status,require_setup) VALUES(?,?,?,'QA','student',?,1)");
  for(const [id,email,status] of [['QA01',null,'active'],['QA02','known@example.invalid','active'],['QA03',null,'suspended'],['QA04',null,'active']])
    create.run(id,email,'setup:'+hashPassword(id),status);
  initDatabase();
  const checkMail=()=>db.prepare('SELECT count(*) n FROM email_logs').get().n;
  const before=checkMail();
  const pw=randomUUID();
  const submit=(ticket,extra)=>request('first-login',{ticket,newPassword:pw,confirmPassword:pw,...extra});
  assert.equal((await login('QA03')).status,403);
  assert.equal((await login('known@example.invalid','QA02')).status,401);
  const setup=await (await login('QA01')).json();
  assert.ok(setup.ticket && !setup.user && !setup.token && setup.needsEmail);
  assert.equal((await request('me',null,setup.ticket)).status,401);
  assert.equal((await submit(setup.ticket,{})).status,400);
  assert.equal((await submit(setup.ticket,{email:'bad'})).status,400);
  assert.equal((await submit(setup.ticket,{email:'known@example.invalid'})).status,400);
  assert.equal((await submit(setup.ticket,{email:'valid@example.invalid',confirmPassword:'bad'})).status,400);
  const res=await submit(setup.ticket,{email:'VALID@example.invalid'});
  assert.equal(res.status,200);
  const profile=await res.json();
  assert.equal(profile.user.email_pending,1);
  assert.equal(profile.user.email,'valid@example.invalid');
  assert.equal((await request('me',null,profile.token)).status,200);
  assert.equal((await submit(setup.ticket,{})).status,409);
  assert.equal((await login('QA01')).status,401);
  assert.equal((await login('valid@example.invalid',pw)).status,401);
  assert.equal((await login('QA01',pw)).status,200);
  const known=await (await login('QA02')).json();
  assert.equal(known.needsEmail,false);
  assert.equal((await submit(known.ticket,{newPassword:'short',confirmPassword:'short'})).status,400);
  const saved=await (await submit(known.ticket,{email:'other@example.invalid'})).json();
  assert.equal(saved.user.email,'known@example.invalid');
  const hold=await (await login('QA04')).json();
  db.exec("UPDATE users SET status='suspended' WHERE student_code='QA04'");
  assert.equal((await submit(hold.ticket,{email:'held@example.invalid'})).status,409);
  assert.equal(checkMail(),before);
  assert.equal(db.prepare('PRAGMA foreign_key_check').get(),undefined);
  console.log('PASS first login, pending email, existing email, session restriction, suspension, single use and no mail');
} finally {
  server?.close(); db.close();rmSync(dir,{recursive:true,force:true});
}
