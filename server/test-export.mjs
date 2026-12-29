import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
process.env.NODE_ENV='test';
const dir=mkdtempSync(join(tmpdir(),'nmbc-csv-'));
process.env.LMS_STORAGE_DIR=dir;
const {db,initDatabase}=await import('./db.js');
try {
 initDatabase();
 const {default:router}=await import('./routes/admin.js');
 const run=router.stack.find(x=>x.route?.path==='/students/export-csv').route.stack[0].handle;
 const cid=db.prepare('SELECT course_id FROM lessons LIMIT 1').get().course_id;
 const uid=db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role,academic_level_id) SELECT 'CSV_TEST','csv@example.invalid','disabled','測試生','student',id FROM academic_levels WHERE allow_credit_award=1 LIMIT 1").run().lastInsertRowid;
 db.prepare("INSERT INTO course_enrollments(user_id,course_id,status,custom_credits) VALUES(?,?,'ENROLLED',3)").run(uid,cid);
 db.prepare('UPDATE courses SET assignment_required=0 WHERE id=?').run(cid);
 db.prepare('INSERT INTO lesson_progress(user_id,lesson_id,unique_watched_seconds,total_watch_seconds,reading_seconds) SELECT ?,id,999999,999999,999999 FROM lessons WHERE course_id=?').run(uid,cid);
 const changes=()=>db.prepare('select total_changes() n').get().n;
 const csv=(query)=>{let body;run({query},{setHeader(){},send(x){body=x}});return body};
 for(const studentId of ["","0","invalid",["1","2"]]) {
   let status; run({query:{studentId}},{status(n){status=n;return this},send(){}}); assert.equal(status,400);
 }
 const start=changes(), first=csv({studentId:String(uid)});
 console.log('export writes',changes()-start,first.split('\n')[1]);
 assert.equal(changes(),start);
 assert.equal(first,csv({studentId:String(uid)}));
 const {evaluateCourseCredit}=await import('./creditEngine.js');
 assert.equal(evaluateCourseCredit(uid,cid).creditAwarded,false);
 assert.equal(changes(),start);
 db.prepare("UPDATE course_enrollments SET status='REVOKED' WHERE user_id=?").run(uid);
 assert.equal(evaluateCourseCredit(uid,cid,{persist:true}).creditAwarded,false);
 db.prepare("UPDATE course_enrollments SET status='ENROLLED' WHERE user_id=?").run(uid);
 db.prepare('INSERT INTO student_bachelor_courses(user_id,course_id) VALUES (?,?)').run(uid,cid);
 assert.equal(evaluateCourseCredit(uid,cid,{persist:true}).creditAwarded,false);
 db.prepare('DELETE FROM student_bachelor_courses WHERE user_id=?').run(uid);
 assert.equal(evaluateCourseCredit(uid,cid,{persist:true}).justAwarded,true);
 db.prepare('UPDATE users SET credit_adjustment=2 WHERE id=?').run(uid);
 db.prepare('UPDATE course_enrollments SET custom_credits=4 WHERE user_id=?').run(uid);
 const after=changes();
 assert.match(csv({studentId:String(uid)}),/"學士生","5"/);
 assert.match(csv({studentId:String(uid)}),/"已核發","3"/);
 assert.ok(csv({}).includes('CSV_TEST'));
 assert.equal(changes(),after);
 db.prepare("UPDATE course_enrollments SET status='REVOKED' WHERE user_id=?").run(uid);
 assert.match(csv({studentId:String(uid)}),/"已撤銷".*"已核發","3"/);
 console.log('PASS');
} finally { db.close();rmSync(dir,{recursive:true,force:true}); }
