import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'meridian-global-lms-dev-secret-change-in-prod';
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || JWT_SECRET.length < 32 ||
    JWT_SECRET.startsWith('replace-with-') || JWT_SECRET.startsWith('meridian-global-lms-dev-'))) {
  throw new Error('Set a private JWT_SECRET before starting production');
}

export function sessionValid(id,sid) {
  return Boolean(sid && db.prepare('SELECT 1 FROM login_sessions WHERE user_id=? AND sid=? AND expires_at>unixepoch()').get(id,sid));
}
export function passwordError(value) {
  const min = getLoginSettings().minPasswordLength;
  if (typeof value !== 'string' || value.trim().length<min || Buffer.byteLength(value)>72)
    return '密碼至少需 '+min+' 個字元，最多 72 位元組。';
  return '';
}

export function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

export function createSessionId() {
  return crypto.randomUUID();
}

export function signToken(user, sessionId) {
  const settings = getLoginSettings();
  const days = Math.max(1, Math.min(30, Math.trunc(Number(settings.sessionDays) || 7)));
  const exp = Math.floor(Date.now()/1000) + days * 86400;
  const token = jwt.sign({id:user.id, role:user.role, sid:sessionId, exp}, JWT_SECRET);
  db.prepare('DELETE FROM login_sessions WHERE expires_at<=unixepoch()').run();
  if (settings.studentSingleDevice && user.role==='student') {
    db.prepare('DELETE FROM login_sessions WHERE user_id=?').run(user.id);
  }
  db.prepare('INSERT INTO login_sessions(sid,user_id,expires_at) VALUES(?,?,?)').run(sessionId,user.id,exp);
  return token;
}

export function getPublicUser(userId) {
  const row = db.prepare(`
    SELECT
      u.id, u.student_code, u.email, u.full_name, u.role, u.require_setup, u.email_pending,
      u.academic_level_id, u.country_code, u.timezone, u.preferred_lang,
      u.status, u.notes,
      u.custom_required_credits, u.credit_adjustment, u.credit_adjustment_note,
      u.created_at, u.updated_at,
      al.code AS level_code, al.name_zh_tw AS level_name_zh_tw,
      al.name_zh_cn AS level_name_zh_cn, al.name_en AS level_name_en,
      al.required_credits AS level_required_credits,
      al.min_completed_courses AS level_min_completed_courses,
      al.min_study_hours AS level_min_study_hours,
      al.require_assignment_pass AS level_require_assignment_pass,
      al.allow_credit_award AS level_allow_credit_award,
      al.graduation_note AS level_graduation_note
    FROM users u
    LEFT JOIN academic_levels al ON u.academic_level_id = al.id
    WHERE u.id = ?
  `).get(userId);
  return row || null;
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

export const DEFAULT_LOGIN_SETTINGS = {
  studentLoginEnabled: true,
  teacherLoginEnabled: true,
  studentSingleDevice: true,
  allowSelfRegister: false,
  minPasswordLength: 12,
  sessionDays: 7,
  adminCanSwitchTeacher: true,
  courseHallEnabled: true,
  loginBannerNote: '本平台帳號由教務處統一開通；如需協助請聯繫學院教務處。',
};

export function getLoginSettings() {
  try {
    const row = db.prepare("SELECT value FROM system_settings WHERE key = 'login_settings'").get();
    if (row?.value) {
      const cfg = { ...DEFAULT_LOGIN_SETTINGS, ...JSON.parse(row.value) };
      cfg.minPasswordLength = Math.max(10, Math.min(20, Math.trunc(Number(cfg.minPasswordLength) || 12)));
      return cfg;
    }
  } catch {
    // fallback to defaults
  }
  return { ...DEFAULT_LOGIN_SETTINGS };
}

export function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: missing token' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const user = getPublicUser(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized: user not found' });
    }
    if (user.require_setup) return res.status(403).json({error:'請先完成首次登入設定。'});
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended. Please contact Academic Affairs.' });
    }
    const loginCfg = getLoginSettings();
    // Single-device login enforcement for students (configurable via Admin Login Settings)
    if (loginCfg.studentSingleDevice && user.role === 'student' &&
        !db.prepare('SELECT 1 FROM users WHERE id=? AND active_session_id=?').get(user.id,payload.sid)) {
      return res.status(401).json({
        code: 'SESSION_REPLACED',
        error: '您的帳號已在另一台裝置登入，本裝置已自動登出。',
      });
    }
    if (payload.role !== user.role || !sessionValid(user.id,payload.sid)) {
      return res.status(401).json({code:'SESSION_REPLACED', error:'登入已失效，請重新登入。'});
    }
    req.sessionId = payload.sid;
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: administrator access required' });
  }
  next();
}

export function requireTeacherOrAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'teacher' && req.user.role !== 'admin')) {
    return res.status(403).json({ error: 'Forbidden: teacher or administrator access required' });
  }
  next();
}
