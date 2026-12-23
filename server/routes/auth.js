import express from 'express';
import { db } from '../db.js';
import { createSessionId, getPublicUser, hashPassword, requireAuth, signToken, verifyPassword } from '../auth.js';

const router = express.Router();

// POST /api/auth/login — supports login with email OR student_code + single-device session rotation
router.post('/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Please enter email/student ID and password.' });
  }
  const normalized = String(identifier).trim();
  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = lower(?) OR upper(student_code) = upper(?)')
    .get(normalized, normalized);

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'This account has been suspended. Please contact Academic Affairs.' });
  }

  // Rotate active_session_id so any previous device session is automatically invalidated
  const sessionId = createSessionId();
  db.prepare("UPDATE users SET active_session_id = ?, updated_at = datetime('now') WHERE id = ?").run(
    sessionId,
    user.id
  );

  const token = signToken(user, sessionId);
  const publicUser = getPublicUser(user.id);
  return res.json({ token, user: publicUser });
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
  });
});

// PATCH /api/auth/preferences — student/admin can update UI language or timezone
router.patch('/preferences', requireAuth, (req, res) => {
  const { preferred_lang, timezone } = req.body || {};
  const allowedLangs = ['zh-TW', 'zh-CN', 'en'];
  const nextLang = allowedLangs.includes(preferred_lang) ? preferred_lang : req.user.preferred_lang;
  const nextTz = typeof timezone === 'string' && timezone.trim().length > 2 ? timezone.trim() : req.user.timezone;

  db.prepare("UPDATE users SET preferred_lang = ?, timezone = ?, updated_at = datetime('now') WHERE id = ?")
    .run(nextLang, nextTz, req.user.id);

  res.json({ user: getPublicUser(req.user.id) });
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(currentPassword), row.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(String(newPassword)), req.user.id);
  res.json({ ok: true });
});

export default router;
