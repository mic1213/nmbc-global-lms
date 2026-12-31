import { db } from './db.js';
import { verifyPassword, hashPassword, passwordError } from './auth.js';

const attempts = new Map();
const period = 10 * 60_000;
export function confirmAdmin(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const id = req.user.id;
  const now = Date.now();
  const prior = attempts.get(id);
  const row = prior?.until > now ? prior : { n: 0, until: now + period };
  if (row.n >= 5) {
    res.set('Retry-After', String(Math.ceil((row.until - now) / 1000)));
    return res.status(429).json({ error: '驗證失敗次數過多，請稍後再試。' });
  }
  const { identifier, password } = req.body?.adminConfirmation || {};
  if (req.body) delete req.body.adminConfirmation;
  if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string' || !password)
    return res.status(403).json({error:'請輸入目前登入的管理員帳號與密碼。'});
  const admin = db.prepare("SELECT password_hash FROM users WHERE id=? AND role='admin' AND status='active' AND (upper(student_code)=upper(?) OR lower(email)=lower(?))").get(id,identifier.trim(),identifier.trim());
  if (!admin || Buffer.byteLength(password)>72 || !verifyPassword(password,admin.password_hash)) {
    row.n++;
    attempts.set(id,row);
    return res.status(403).json({error:'管理員身分驗證失敗，請確認您本人的帳號與密碼。'});
  }
  attempts.delete(id);
  next();
}

export function duplicateLogin(code, email, id=0) {
  return db.prepare(`SELECT id FROM users WHERE id<>? AND
    (lower(email) IN (lower(?),lower(?)) OR lower(student_code) IN (lower(?),lower(?)))`)
    .get(id,code,email,code,email);
}

export function resetAccount(req,res) {
  const id = Number(req.params.id);
  const value = req.body?.new_password;
  if (id === req.user.id) return res.status(400).json({error:'請從個人設定變更自己的密碼。'});
  if (typeof value !== 'string' || passwordError(value))
    return res.status(400).json({error:passwordError(value) || '請輸入有效的新密碼。'});
  const result = db.prepare("UPDATE users SET password_hash=(CASE WHEN require_setup=1 THEN 'setup:' ELSE '' END) || ?,active_session_id='',updated_at=datetime('now') WHERE id=?").run(hashPassword(value),id);
  if (!result.changes) return res.status(404).json({error:'找不到帳號。'});
  db.prepare('DELETE FROM login_sessions WHERE user_id=?').run(id);
  res.json({ok:true});
}

const fields = ['student_code','email','full_name','role','status','country_code','timezone','preferred_lang','notes',
  'academic_level_id','custom_required_credits','credit_adjustment','credit_adjustment_note'];
export function editAccount(req,res) {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT '+fields.join(',')+' FROM users WHERE id=?').get(id);
  if (!target) return res.status(404).json({error:'找不到此帳號。'});
  const bad = error => res.status(400).json({error});
  const changes = req.body || {};
  if (!Object.keys(changes).length || Object.keys(changes).some(k=>!fields.includes(k)))
    return bad('請只提交可編輯的帳號資料。密碼須另行重設。');
  const a = {...target,...changes};
  if (changes.role && changes.role!==target.role && db.prepare('SELECT require_setup FROM users WHERE id=?').get(id)?.require_setup)
    return bad('請先完成首次登入設定再變更角色。');
  for (const key of [...fields.slice(0,9),'credit_adjustment_note']) {
    if (typeof (a[key] ?? '') !== 'string') return bad('欄位格式錯誤。');
    a[key] = (a[key] ?? '').trim();
  }
  if (changes.student_code !== undefined) a.student_code=a.student_code.toUpperCase();
  if (changes.email !== undefined) a.email=a.email.toLowerCase();
  a.country_code=a.country_code.toUpperCase();
  const awaitingEmail = !a.email && target.email===null && target.role==='student' && a.role==='student';
  if (awaitingEmail) a.email=null;
  if (!a.full_name || !a.student_code || a.student_code.length>320 || a.email?.length>320 || (!awaitingEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email))) return bad('姓名、登入帳號與有效 Email 為必填。');
  if (duplicateLogin(a.student_code,a.email,id)) return res.status(409).json({error:'帳號或 Email 已被其他人使用。'});
  if (!['admin','teacher','student'].includes(a.role) || !['active','suspended','graduated','on_leave'].includes(a.status)
      || !['zh-TW','zh-CN','en'].includes(a.preferred_lang) || !/^[A-Z]{2}$/.test(a.country_code)) return bad('請檢查角色、狀態、語言和兩碼國別。');
  if (id===req.user.id && (a.role!=='admin'||a.status!=='active')) return bad('不能變更本人管理員角色或停用本人帳號。');
  try { new Intl.DateTimeFormat('en',{timeZone:a.timezone}); } catch { return bad('請填寫有效時區，例如 Asia/Taipei。'); }
  if (a.role==='student') {
    if (!db.prepare('SELECT id FROM academic_levels WHERE id=?').get(Number(a.academic_level_id))) return bad('請選擇有效學籍。');
    a.academic_level_id=Number(a.academic_level_id);
    if (a.custom_required_credits==='') a.custom_required_credits=null;
    if (a.custom_required_credits!==null) a.custom_required_credits=Number(a.custom_required_credits);
    a.credit_adjustment=Number(a.credit_adjustment);
    if (!Number.isFinite(a.credit_adjustment) || (a.custom_required_credits!==null &&
        (!Number.isFinite(a.custom_required_credits)||a.custom_required_credits<0))) return bad('請確認學分數值。');
  } else {
    if (!['active','suspended'].includes(a.status)) return bad('此角色只適用啟用或停權。');
    // Preserve academic history when a student changes role.
    for (const key of fields.slice(9)) a[key]=target[key];
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE users SET "+fields.map(k=>k+'=?').join(',')+",updated_at=datetime('now') WHERE id=?")
      .run(...fields.map(k=>a[k]),id);
    if (a.academic_level_id!==target.academic_level_id)
      db.prepare('INSERT INTO academic_level_history(user_id,from_level_id,to_level_id,reason,changed_by) VALUES(?,?,?,?,?)')
        .run(id,target.academic_level_id,a.academic_level_id,'全平台帳號管理',req.user.id);
    if (a.email!==target.email) db.prepare('UPDATE users SET email_pending=0 WHERE id=?').run(id);
    if (a.email!==target.email || a.student_code!==target.student_code)
      db.prepare('DELETE FROM login_sessions WHERE user_id=? AND sid<>?').run(id,req.sessionId);
    db.exec('COMMIT');
  } catch {
    db.exec('ROLLBACK');
    return bad('更新失敗，請檢查資料後再試。');
  }
  res.json({ok:true});
}

// Require suspension while archived, including writes from the legacy roster.
export function manageAccount(req,res) {
  const id=Number(req.params.id);
  if (id===req.user.id) return res.status(400).json({error:'不能封存或刪除自己的帳號。'});
  const target=db.prepare('SELECT id,status FROM users WHERE id=?').get(id);
  if (!target) return res.status(404).json({error:'帳號不存在。'});
  const saved=db.prepare('SELECT prior FROM archived_accounts WHERE user_id=?').get(id);
  const action=req.body?.action;
  if (action!==(saved?'restore':'archive') && !(saved && action==='delete'))
    return res.status(409).json({error:'帳號狀態已變更，請重整後再試。'});
  db.exec('BEGIN IMMEDIATE');
  try {
    if (action==='archive') {
      db.prepare("UPDATE users SET status='suspended',active_session_id='' WHERE id=?").run(id);
      db.prepare('INSERT INTO archived_accounts(user_id,prior) VALUES(?,?)').run(id,target.status);
      db.prepare('DELETE FROM login_sessions WHERE user_id=?').run(id);
    } else {
      db.prepare('DELETE FROM archived_accounts WHERE user_id=?').run(id);
      if (action==='restore') db.prepare('UPDATE users SET status=? WHERE id=?').run(saved.prior,id);
      else {
        // Never cascade a delete into enrollment, attribution, or academic data.
        const refs=db.prepare(`SELECT m.name AS tbl,f."from" AS col FROM sqlite_master m
          JOIN pragma_foreign_key_list(m.name) f WHERE m.type='table' AND f."table"='users'
          AND m.name NOT IN ('login_sessions','archived_accounts')`).all();
        for(const {tbl,col} of refs) {
          if(!/^\w+$/.test(tbl)||!/^\w+$/.test(col)||db.prepare(`SELECT 1 FROM "${tbl}" WHERE "${col}"=? LIMIT 1`).get(id))
            throw new Error('linked');
        }
        db.prepare('DELETE FROM users WHERE id=?').run(id);
      }
    }
    db.exec('COMMIT');
    res.json({ok:true});
  } catch {
    db.exec('ROLLBACK');
    res.status(409).json({error:'無法完成操作。有關聯紀錄的帳號只能封存，不能刪除。'});
  }
}
