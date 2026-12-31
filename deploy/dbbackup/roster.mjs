// Executed on stdin in the LMS container. "input" is supplied in memory by roster.py.
import {db} from './server/db.js';
import {hashPassword} from './server/auth.js';
import {createHash, randomBytes} from 'node:crypto';
const [mode,rows,pin]=input;
const key='roster_cutover_v1';
const check=(ok,reason)=>{if(!ok){console.log('STOP: '+reason); throw new Error('stopped');}};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const all=(sql,...args)=>db.prepare(sql).all(...args);
const get=(sql,...args)=>db.prepare(sql).get(...args);
const marker=()=>get('SELECT value FROM system_settings WHERE key=?',key);
const others=()=>all("SELECT * FROM users WHERE role<>'student' OR lower(student_code)='test' ORDER BY id");
const old="role='student' AND lower(student_code)<>'test'";
const validate=()=>{
  const actual=all("SELECT u.student_code,u.email,u.full_name,a.code,u.country_code,u.timezone,u.custom_required_credits,u.notes,u.status FROM users u LEFT JOIN academic_levels a ON a.id=u.academic_level_id WHERE u.role='student' AND lower(u.student_code)<>'test' ORDER BY u.id");
  check(digest(actual.map(r=>Object.values(r)))===digest(rows),'readback mismatch');
  check(!get('PRAGMA foreign_key_check') && get('PRAGMA integrity_check').integrity_check==='ok','SQLite integrity');
  return {verified:actual.length,active:actual.filter(r=>r.status==='active').length,held:actual.filter(r=>r.status==='suspended'&&r.notes==='保留學籍').length,missingEmail:actual.filter(r=>r.email===null).length,testRetained:1};
};
function run(){
  check(['apply','plan','verify'].includes(mode) && rows.length===53,'unexpected input');
  check(process.env.LMS_STORAGE_DIR==='/data' || (process.env.NODE_ENV==='test' && process.env.LMS_STORAGE_DIR.startsWith('/tmp/')),'wrong environment');
  check(get("SELECT count(*) n FROM users WHERE lower(student_code)='test' AND role='student'").n===1,'test account missing');
  if(mode==='verify'){check(marker(),'missing marker'); return validate();}
  check(!marker(),'already applied');
  const students=all('SELECT id,student_code,email,full_name,status,updated_at FROM users WHERE '+old+' ORDER BY id');
  const keep=others();
  const ids=new Set(keep.flatMap(r=>[r.student_code.toLowerCase(),r.email?.toLowerCase()]).filter(Boolean));
  const levels=new Map(all('SELECT code,id FROM academic_levels').map(r=>[r.code,r.id]));
  for(const [code,email,,level] of rows){
    check(levels.has(level) && !ids.has(code.toLowerCase()) && (!email || !ids.has(email.toLowerCase())),'duplicate or level');
    ids.add(code.toLowerCase()); if(email) ids.add(email.toLowerCase());
  }
  const counts={};
  for (const table of ['course_enrollments','assignment_submissions','course_credits','lesson_progress','archived_accounts']){
    counts[table]=get('SELECT count(*) n FROM '+table+' WHERE user_id IN (SELECT id FROM users WHERE '+old+')').n;
  }
  const plan={remove:students.length,testLike:students.filter(s=>/test|測試/i.test(s.student_code+' '+s.full_name)).length,
    retained:keep.length,counts,insert:rows.length,
    pin:digest([rows,students,counts,keep.map(k=>[k.id,k.student_code,k.email,k.role])]).slice(0,16)};
  if(mode==='plan') return plan;
  check(pin===plan.pin && !plan.testLike,'stale plan or additional test account');
  check(!all('PRAGMA table_info(users)').find(c=>c.name==='email').notnull,'schema');
  check(db.prepare('DELETE FROM users WHERE '+old).run().changes===students.length,'delete count');
  const insert=db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role,academic_level_id,country_code,timezone,custom_required_credits,notes,status) VALUES(?,?,?,?,'student',?,?,?,?,?,?)");
  for(const [code,email,name,level,country,zone,req,notes,status] of rows){
    insert.run(code,email,hashPassword(randomBytes(32).toString('hex')),name,levels.get(level),country,zone,req,notes,status);
  }
  check(digest(others())===digest(keep),'staff or test changed');
  const verified=validate();
  db.prepare('INSERT INTO system_settings(key,value) VALUES(?,?)').run(key,new Date().toISOString());
  return {...verified,removed:plan.remove};
}
if(mode!=='apply')db.exec('PRAGMA query_only=ON');
db.exec(mode==='apply'?'BEGIN IMMEDIATE':'BEGIN');
try{
  const result=run();
  db.exec('COMMIT');
  console.log(JSON.stringify(result));
}catch(e){
  db.exec('ROLLBACK');
  throw e;
}
