import {randomBytes,randomInt} from 'node:crypto';
import {sendEmailCode} from '../mailer.js';
import {duplicateLogin} from '../accountAdmin.js';
import express from 'express';
import { db } from '../db.js';
import {
  createSessionId,
  getLoginSettings,
  getPublicUser,
  hashPassword,
  requireAuth,
  signToken, passwordError,
  verifyPassword,
} from '../auth.js';

const router = express.Router();
router.use((_req,res,next)=>{ res.set('Cache-Control','no-store'); next(); });

// Limit consecutive failures per IP and per account at this single LMS instance.
const failures = new Map();
const windowMs = 10 * 60_000;
function guard(keys, res, now) {
  for (const [key,limit] of keys) {
    const row=failures.get(key);
    if (row && row.until>now && row.n>=limit) {
      res.set('Retry-After',String(Math.ceil((row.until-now)/1000)));
      res.status(429).json({error:'嘗試次數過多，請稍後再試。'});
      return false;
    }
  }
  return true;
}
function failed(keys,now) {
  for (const [key] of keys) {
    const row=failures.get(key);
    if (row && row.until>now) row.n++;
    else {
      if(failures.size>=20000) failures.delete(failures.keys().next().value);
      failures.set(key,{n:1,until:now+windowMs});
    }
  }
}
setInterval(()=>{for(const [k,v] of failures) if(v.until<=Date.now()) failures.delete(k);},windowMs).unref();


const ROLE_LABELS = {
  student: '🎓 學員登入',
  teacher: '👨‍🏫 教師登入',
  admin: '🛡️ 管理員登入',
};

// GET /api/auth/login-settings — public login screen settings (role switches, banner note, min password len)
router.get('/login-settings', (_req, res) => {
  res.json({ settings: getLoginSettings() });
});

// POST /api/auth/login — supports 3-role login (student/teacher/admin) with email OR code + policy enforcement
router.post('/login', (req, res) => {
  const { identifier, password, portalRole } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: '請輸入帳號（學號／Email）與密碼。' });
  }
  if (typeof identifier!=='string' || typeof password!=='string' || identifier.length>320 ||
      typeof portalRole !== 'string' || !Object.hasOwn(ROLE_LABELS,portalRole)) return res.status(400).json({error:'請選擇正確登入入口。'});
  const normalized = identifier.trim();
  if (!normalized || Buffer.byteLength(password)>72) return res.status(400).json({error:'請確認帳號與密碼。'});
  const user = db
    .prepare('SELECT * FROM users WHERE (email_pending=0 AND require_setup=0 AND lower(email) = lower(?)) OR upper(student_code) = upper(?)')
    .get(normalized, normalized);

  const now=Date.now();
  const keys=[['ip:'+req.ip,50]];
  if(user) keys.push(['login:'+user.id,10]);
  if (!guard(keys,res,now)) return;
  const setup = Boolean(user?.require_setup);
  const hash = setup ? user.password_hash.slice('setup:'.length) : user?.password_hash;
  if (!user || (setup && (!user.password_hash.startsWith('setup:') || user.role!=='student' || portalRole!=='student')) ||
      !verifyPassword(password, hash)) {
    failed(keys,now);
    return res.status(401).json({ error: '帳號或密碼錯誤，請重新確認。' });
  }
  if (user.status === 'suspended' || (setup && user.status!=='active')) {
    return res.status(403).json({ error: '此帳號已被管理員停權，請聯繫教務處。' });
  }

  // Strict portal / role-tab validation for /login (student) vs /staff-cms (admin/teacher)
  if (portalRole && ['student', 'teacher', 'admin'].includes(portalRole) && user.role !== portalRole) {
    if (portalRole === 'student') {
      return res.status(403).json({
        error: '此帳號並非學員帳號，請由教務／教師專屬入口登入。',
      });
    }
    if (user.role === 'student') {
      return res.status(403).json({
        error: '此帳號為「🎓 學員」身分，請前往學員入口（/login）登入。',
      });
    }
    return res.status(403).json({
      error: `此帳號屬於「${ROLE_LABELS[user.role] || user.role}」身分，請切換至「${ROLE_LABELS[user.role] || user.role}」分頁登入。`,
    });
  }

  const loginCfg = getLoginSettings();
  if (user.role === 'student' && !loginCfg.studentLoginEnabled) {
    return res.status(403).json({ error: '教務處目前已暫停「學員登入」（系統維護中），請稍後再試。' });
  }
  if (user.role === 'teacher' && !loginCfg.teacherLoginEnabled) {
    return res.status(403).json({ error: '教務處目前已暫停「教師系統登入」，請聯繫管理員。' });
  }

  if (setup) {
    // No normal session, profile data or token until password and email validation succeed.
    const limits = [['setup-ip:'+req.ip,20],['setup-user:'+user.id,6]];
    if (!guard(limits,res,now)) return;
    failed(limits,now);
    const ticket=randomBytes(32).toString('base64url');
    tickets.set(ticket,{id:user.id, hash:user.password_hash, code:user.student_code, email:user.email,
      until:now+windowMs, tries:0});
    return res.json({setupRequired:true,ticket,needsEmail:!user.email,minLength:loginCfg.minPasswordLength});
  }

  // Rotate active_session_id so any previous device session is automatically invalidated
  const sessionId = createSessionId();
  db.prepare("UPDATE users SET active_session_id = ?, updated_at = datetime('now') WHERE id = ?").run(
    sessionId,
    user.id
  );

  failures.delete('login:'+user.id);
  const token = signToken(user, sessionId);
  const publicUser = getPublicUser(user.id);
  return res.json({ token, user: publicUser, loginSettings: loginCfg });
});

// In-memory, short-lived bearer for only this one operation. Never put it in a URL.
const tickets=new Map();
setInterval(()=>{
  for (const [key,t] of tickets) if(t.until<=Date.now()) tickets.delete(key);
},windowMs).unref();

router.post('/first-login',(req,res)=>{
  const {ticket,newPassword,confirmPassword}=req.body||{};
  const t=typeof ticket==='string' && tickets.get(ticket);
  const expired=()=>{
    tickets.delete(ticket);
    return res.status(409).json({error:'設定已失效，請重新登入。'});
  };
  if (!t || t.until<=Date.now() || ++t.tries>6) return expired();
  const user=db.prepare("SELECT * FROM users WHERE id=? AND role='student' AND status='active' AND require_setup=1").get(t.id);
  if (!user || t.hash!==user.password_hash || t.code!==user.student_code ||
      t.email!==user.email || !getLoginSettings().studentLoginEnabled) return expired();
  const bad=error=>res.status(400).json({error});
  const error=passwordError(newPassword);
  if (error) return bad(error);
  if (newPassword!==confirmPassword) return bad('兩次輸入的密碼不同。');
  if (newPassword.trim().toLowerCase()===t.code.toLowerCase() ||
      verifyPassword(newPassword,t.hash.slice('setup:'.length))) return bad('新密碼不可使用學號或初始密碼。');
  let email=user.email;
  if (!email) {
    email=typeof req.body.email==='string' ? req.body.email.trim().toLowerCase() : '';
    if (email.length>254 || !/^[^\s@,;<>"]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(email) || duplicateLogin('',email,t.id))
      return bad('請填寫有效且未被使用的 Email。');
  }
  const hash=hashPassword(newPassword);
  const sid=createSessionId();
  db.exec('BEGIN IMMEDIATE');
  try {
    const saved=db.prepare(`UPDATE users SET password_hash=?, require_setup=0, email=?, email_pending=?,
        active_session_id=?, updated_at=datetime('now')
      WHERE id=? AND role='student' AND status='active' AND require_setup=1
        AND password_hash=? AND student_code=? AND email IS ?`)
      .run(hash,email,user.email?0:1,sid,t.id,t.hash,t.code,t.email);
    if (!saved.changes) {db.exec('ROLLBACK');return expired();}
    db.prepare('DELETE FROM login_sessions WHERE user_id=?').run(t.id);
    const token=signToken(user,sid);
    const profile=getPublicUser(t.id);
    db.exec('COMMIT');
    for(const [key,item] of tickets) if(item.id===t.id) tickets.delete(key);
    failures.delete('login:'+t.id);
    return res.json({user:profile,token});
  } catch {
    db.exec('ROLLBACK');
    return bad('設定未完成，請確認資料後再試。');
  }
});

router.post('/logout', requireAuth, (req,res)=>{
  db.prepare('DELETE FROM login_sessions WHERE sid=? AND user_id=?').run(req.sessionId,req.user.id);
  res.status(204).end();
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const earnedRow = db
    .prepare("SELECT COALESCE(SUM(credits_earned), 0) AS total_credits FROM course_credits WHERE user_id = ? AND status = 'AWARDED'")
    .get(req.user.id);
  const studyRow = db
    .prepare('SELECT COALESCE(SUM(total_watch_seconds), 0) AS watch_sec, COALESCE(SUM(reading_seconds), 0) AS reading_sec FROM lesson_progress WHERE user_id = ?')
    .get(req.user.id);

  res.json({
    user: {
      ...req.user,
      earned_credits: Number(((earnedRow?.total_credits || 0) + (req.user.credit_adjustment || 0)).toFixed(1)),
      total_watch_seconds: Number(studyRow?.watch_sec || 0),
      total_reading_seconds: Number(studyRow?.reading_sec || 0),
    },
    loginSettings: getLoginSettings(),
  });
});

// PATCH /api/auth/preferences — student/teacher/admin can update UI language or timezone
router.patch('/preferences', requireAuth, (req, res) => {
  const { preferred_lang, timezone } = req.body || {};
  const allowedLangs = ['zh-TW', 'zh-CN', 'en'];
  const nextLang = allowedLangs.includes(preferred_lang) ? preferred_lang : req.user.preferred_lang;
  let nextTz = req.user.timezone || 'Asia/Taipei';
  if (typeof timezone === 'string' && timezone.trim().length > 2) {
    const candidate = timezone.trim();
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate });
      nextTz = candidate;
    } catch {
      return res.status(400).json({ error: `無效的時區設定：${candidate}` });
    }
  }

  db.prepare("UPDATE users SET preferred_lang = ?, timezone = ?, updated_at = datetime('now') WHERE id = ?")
    .run(nextLang, nextTz, req.user.id);

  res.json({ user: getPublicUser(req.user.id) });
});

// One-use code bound to the original login session. Never persist it or include it in logs.
const pendingEmail=new Map();
setInterval(()=>{for(const [id,row] of pendingEmail) if(row.until<=Date.now()) pendingEmail.delete(id);},windowMs).unref();
router.post('/change-email',requireAuth,async(req,res)=>{
  const {id,role,email:old}=req.user;
  if(role!=='student') return res.sendStatus(403);
  const {currentPassword,code}=req.body||{};
  const email=String(req.body?.email||'').trim().toLowerCase();
  const bad=error=>res.status(400).json({error});
  if(email.length>254 || !/^[^\s@,;<>"]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(email) || (!req.user.email_pending && email===(old||'').toLowerCase()))
    return bad('請填寫不同且有效的新信箱。');
  const now=Date.now();
  const row=pendingEmail.get(id);
  if(code!==undefined) {
    if(!row || row.sid!==req.sessionId || email!==row.email || row.old!==old || row.until<=now || !row.sent)
      return bad('驗證已失效，請重新申請。');
    if(typeof code!=='string'||code!==row.code) {
      if(++row.failures>=5) pendingEmail.delete(id);
      return bad('驗證碼不正確，錯誤五次須重新申請。');
    }
    pendingEmail.delete(id);
    if(duplicateLogin('',email,id)) return bad('這個信箱已被使用。');
    db.prepare("UPDATE users SET email=?,email_pending=0,updated_at=datetime('now') WHERE id=?").run(email,id);
    db.prepare('DELETE FROM login_sessions WHERE user_id=? AND sid<>?').run(id,req.sessionId);
    return res.json({user:getPublicUser(id)});
  }
  const keys=[['password:'+id,10]], mails=[['email:'+id,4],['recipient:'+email,4]];
  if(!guard([...keys,...mails],res,now))return;
  if(row && now<row.until-windowMs+60000) return bad('請稍候一分鐘再申請驗證碼。');
  if(typeof currentPassword!=='string'||Buffer.byteLength(currentPassword)>72||
    !verifyPassword(currentPassword,db.prepare('SELECT password_hash FROM users WHERE id=?').get(id).password_hash)){
    failed(keys,now);return bad('目前密碼不正確。');
  }
  if(duplicateLogin('',email,id)) return bad('這個信箱已被使用。');
  failed(mails,now);
  const challenge={email,old,sid:req.sessionId,code:String(randomInt(100000,1000000)),until:now+windowMs,failures:0};
  pendingEmail.set(id,challenge);
  try {
    const result=await sendEmailCode(email,challenge.code);
    if(result.ok) {challenge.sent=true;return res.json({sent:true});}
  } catch {}
  if(pendingEmail.get(id)===challenge)pendingEmail.delete(id);
  return bad('目前無法寄送驗證碼，原信箱未變更。請聯絡教務處。');
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const error = passwordError(newPassword);
  if (error || !currentPassword) return res.status(400).json({error:error || '請輸入目前密碼。'});
  const keys=[['password:'+req.user.id,10]];
  if (!guard(keys,res,Date.now())) return;
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(currentPassword), row.password_hash)) {
    failed(keys,Date.now());
    return res.status(400).json({ error: '目前密碼不正確。' });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(String(newPassword)), req.user.id);
  failures.delete(keys[0][0]);
  const sid=createSessionId();
  db.prepare('UPDATE users SET active_session_id=? WHERE id=?').run(sid,req.user.id);
  res.json({ ok: true, token:signToken(req.user,sid) });
});

export default router;
