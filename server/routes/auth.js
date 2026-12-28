import express from 'express';
import { db } from '../db.js';
import {
  createSessionId,
  getLoginSettings,
  getPublicUser,
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
} from '../auth.js';

const router = express.Router();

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
  const normalized = String(identifier).trim();
  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = lower(?) OR upper(student_code) = upper(?)')
    .get(normalized, normalized);

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: '帳號或密碼錯誤，請重新確認。' });
  }
  if (user.status === 'suspended') {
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

  // Rotate active_session_id so any previous device session is automatically invalidated
  const sessionId = createSessionId();
  db.prepare("UPDATE users SET active_session_id = ?, updated_at = datetime('now') WHERE id = ?").run(
    sessionId,
    user.id
  );

  const token = signToken(user, sessionId);
  const publicUser = getPublicUser(user.id);
  return res.json({ token, user: publicUser, loginSettings: loginCfg });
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
      earned_credits: Number(earnedRow?.total_credits || 0),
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

// POST /api/auth/change-password
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const minLen = Math.max(4, Number(getLoginSettings().minPasswordLength) || 6);
  if (!currentPassword || !newPassword || String(newPassword).length < minLen) {
    return res.status(400).json({ error: `新密碼至少需 ${minLen} 個字元。` });
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(currentPassword), row.password_hash)) {
    return res.status(400).json({ error: '目前密碼不正確。' });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(String(newPassword)), req.user.id);
  res.json({ ok: true });
});

export default router;
