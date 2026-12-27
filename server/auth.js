import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'meridian-global-lms-dev-secret-change-in-prod';
const TOKEN_TTL = '7d';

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
  return jwt.sign(
    {
      id: user.id,
      role: user.role,
      email: user.email,
      student_code: user.student_code,
      sid: sessionId || user.active_session_id || '',
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

export function getPublicUser(userId) {
  const row = db.prepare(`
    SELECT
      u.id, u.student_code, u.email, u.full_name, u.role,
      u.academic_level_id, u.country_code, u.timezone, u.preferred_lang,
      u.status, u.notes, u.active_session_id,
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
  if (req.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export const DEFAULT_LOGIN_SETTINGS = {
  studentLoginEnabled: true,
  teacherLoginEnabled: true,
  studentSingleDevice: true,
  allowSelfRegister: false,
  minPasswordLength: 6,
  sessionDays: 7,
  adminCanSwitchTeacher: true,
  courseHallEnabled: true,
  loginBannerNote: '本平台採教務處統一建置帳號制（不開放公開註冊）；學員、授課教師與管理員請由對應分頁登入。',
};

export function getLoginSettings() {
  try {
    const row = db.prepare("SELECT value FROM system_settings WHERE key = 'login_settings'").get();
    if (row?.value) {
      return { ...DEFAULT_LOGIN_SETTINGS, ...JSON.parse(row.value) };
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
    const payload = jwt.verify(token, JWT_SECRET);
    const user = getPublicUser(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized: user not found' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended. Please contact Academic Affairs.' });
    }
    const loginCfg = getLoginSettings();
    // Single-device login enforcement for students (configurable via Admin Login Settings)
    if (loginCfg.studentSingleDevice && user.role === 'student' && user.active_session_id && payload.sid !== user.active_session_id) {
      return res.status(401).json({
        code: 'SESSION_REPLACED',
        error: '偵測到您的帳號已在另一台裝置登入，本裝置已自動登出（單一裝置防共用保護）。',
      });
    }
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
