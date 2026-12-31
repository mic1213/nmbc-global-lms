// One-time initialization only for the snapshot-matched, never-used cohort.
// The command reads no IDs or passwords from its caller, and emits only counts.
import {db} from './server/db.js';
import {hashPassword, verifyPassword} from './server/auth.js';
import {getPublicEmailSettings} from './server/mailer.js';
import {createHash} from 'node:crypto';
const guard=ok=>{if(!ok) throw new Error('Guard failed');};
guard(process.env.LMS_STORAGE_DIR==='/data' || (process.env.NODE_ENV==='test' && process.env.LMS_STORAGE_DIR.startsWith('/tmp/')));
const key='first_signin_initialized_v1';
const get=(sql,...args)=>db.prepare(sql).get(...args);
const query="role='student' AND lower(student_code)<>'test'";
const target=()=>db.prepare("SELECT id,student_code,password_hash,require_setup,status,active_session_id,email FROM users WHERE "+query+" ORDER BY id").all();
const kept=()=>JSON.stringify(db.prepare("SELECT * FROM users WHERE NOT ("+query+") ORDER BY id").all());
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const current=()=>hash(target().map(u=>[u.id,u.student_code,u.password_hash]));
const mail=()=>get('SELECT count(*) AS n FROM email_logs').n;
const initialized=()=>get('SELECT value FROM system_settings WHERE key=?',key);
const checkMail=()=>guard(!getPublicEmailSettings().enabled && mail()===18);
const before=kept();
checkMail();
if(mode==='apply'){
  guard(!initialized() && current()===snapshot && target().length===53);
  const updates=target().map(u=>[u.id,'setup:'+hashPassword(u.student_code)]);
  db.exec('BEGIN IMMEDIATE');
  try {
    guard(!initialized() && current()===snapshot && get("SELECT value FROM system_settings WHERE key='roster_cutover_v1'"));
    checkMail();
    const change=db.prepare("UPDATE users SET password_hash=?,require_setup=1,updated_at=datetime('now') WHERE id=? AND "+query+" AND active_session_id='' AND require_setup=0 AND status IN ('active','suspended')");
    for(const [id,value] of updates) guard(change.run(value,id).changes===1);
    const result=target();
    guard(result.every((u,i)=>u.require_setup===1 && u.password_hash===updates[i][1]));
    guard(result.filter(u=>u.status==='suspended').length===5 && result.filter(u=>!u.email).length===18);
    guard(kept()===before && !get('PRAGMA foreign_key_check'));
    db.prepare('INSERT INTO system_settings(key,value) VALUES(?,?)').run(key,new Date().toISOString());
    db.exec('COMMIT');
    console.log('Committed single-use initialization');
  } catch(e) { db.exec('ROLLBACK');throw e; }
}
db.exec('PRAGMA query_only=ON');
guard(initialized() && kept()===before);
checkMail();
const rows=target();
guard(rows.length===53 && rows.every(u=>u.require_setup===1 && u.password_hash.startsWith('setup:') && verifyPassword(u.student_code,u.password_hash.slice(6))));
guard(get('PRAGMA integrity_check').integrity_check==='ok' && !get('PRAGMA foreign_key_check'));
guard(!get('SELECT id FROM users WHERE NOT ('+query+') AND require_setup=1'));
console.log(JSON.stringify({checked:rows.length,active:rows.filter(u=>u.status==='active').length,
 suspended:rows.filter(u=>u.status==='suspended').length,needEmail:rows.filter(u=>!u.email).length,
 excluded:JSON.parse(before).length,mailRows:mail(),enabled:getPublicEmailSettings().enabled}));
