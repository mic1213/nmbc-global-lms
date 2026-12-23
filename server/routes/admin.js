import express from 'express';
import { db } from '../db.js';
import { hashPassword, requireAdmin, requireAuth } from '../auth.js';
import { evaluateCourseCredit } from '../creditEngine.js';
import { getDriveStatus } from '../gdrive.js';

const router = express.Router();
router.use(requireAuth, requireAdmin);

// GET /api/admin/overview — Global KPIs, country distribution, recent activity
router.get('/overview', async (_req, res) => {
  const studentStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total_students,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_students
      FROM users WHERE role = 'student'
    `)
    .get();

  const byCountry = db
    .prepare(`
      SELECT country_code, COUNT(*) AS count
      FROM users WHERE role = 'student'
      GROUP BY country_code
      ORDER BY count DESC
    `)
    .all();

  const byLevel = db
    .prepare(`
      SELECT al.id, al.code, al.name_zh_tw, al.name_zh_cn, al.name_en, COUNT(u.id) AS student_count
      FROM academic_levels al
      LEFT JOIN users u ON u.academic_level_id = al.id AND u.role = 'student'
      GROUP BY al.id
      ORDER BY al.sort_order ASC
    `)
    .all();

  const studyTotals = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_watch_seconds), 0) AS total_watch_seconds,
        COALESCE(SUM(reading_seconds), 0) AS total_reading_seconds
      FROM lesson_progress
    `)
    .get();

  const creditTotals = db
    .prepare(`
      SELECT
        COUNT(*) AS awarded_count,
        COALESCE(SUM(credits_earned), 0) AS total_credits_awarded
      FROM course_credits WHERE status = 'AWARDED'
    `)
    .get();

  const pendingAssignments = db
    .prepare("SELECT COUNT(*) AS cnt FROM assignment_submissions WHERE status = 'SUBMITTED'")
    .get().cnt;

  const recentCredits = db
    .prepare(`
      SELECT cc.*, u.full_name AS student_name, u.student_code, u.country_code,
             c.code AS course_code, c.title_zh_tw, c.title_en
      FROM course_credits cc
      JOIN users u ON cc.user_id = u.id
      JOIN courses c ON cc.course_id = c.id
      WHERE cc.status = 'AWARDED'
      ORDER BY cc.awarded_at DESC
      LIMIT 8
    `)
    .all();

  const driveStatus = await getDriveStatus();

  res.json({
    kpis: {
      totalStudents: Number(studentStats.total_students || 0),
      activeStudents: Number(studentStats.active_students || 0),
      totalStudyHours: Number((((studyTotals.total_watch_seconds || 0) + (studyTotals.total_reading_seconds || 0)) / 3600).toFixed(1)),
      totalWatchHours: Number(((studyTotals.total_watch_seconds || 0) / 3600).toFixed(1)),
      totalReadingHours: Number(((studyTotals.total_reading_seconds || 0) / 3600).toFixed(1)),
      pendingAssignments: Number(pendingAssignments || 0),
      totalCreditsAwarded: Number(creditTotals.total_credits_awarded || 0),
      awardedCourseCount: Number(creditTotals.awarded_count || 0),
    },
    byCountry,
    byLevel,
    recentCredits,
    driveStatus,
  });
});

// GET /api/admin/levels — list academic levels
router.get('/levels', (_req, res) => {
  const levels = db.prepare('SELECT * FROM academic_levels ORDER BY sort_order ASC, id ASC').all();
  res.json({ levels });
});

// POST /api/admin/levels — create academic level
router.post('/levels', (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.name_zh_tw) {
    return res.status(400).json({ error: 'Level code and name are required' });
  }
  try {
    const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM academic_levels').get().m;
    const info = db
      .prepare(`
        INSERT INTO academic_levels (code, name_zh_tw, name_zh_cn, name_en, sort_order, required_credits, description)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(b.code).trim().toUpperCase(),
        String(b.name_zh_tw).trim(),
        String(b.name_zh_cn || b.name_zh_tw).trim(),
        String(b.name_en || b.name_zh_tw).trim(),
        Number(b.sort_order) || maxSort + 1,
        Number(b.required_credits) || 12,
        String(b.description || '').trim()
      );
    const level = db.prepare('SELECT * FROM academic_levels WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ level });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/admin/students — list all students with aggregated study time, credits & assignment summary
router.get('/students', (_req, res) => {
  const students = db
    .prepare(`
      SELECT
        u.id, u.student_code, u.email, u.full_name, u.academic_level_id,
        u.country_code, u.timezone, u.preferred_lang, u.status, u.notes, u.created_at,
        al.code AS level_code, al.name_zh_tw AS level_name_zh_tw,
        al.name_zh_cn AS level_name_zh_cn, al.name_en AS level_name_en,
        al.required_credits AS level_required_credits,
        COALESCE((SELECT SUM(credits_earned) FROM course_credits cc WHERE cc.user_id = u.id AND cc.status = 'AWARDED'), 0) AS earned_credits,
        COALESCE((SELECT SUM(total_watch_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS total_watch_seconds,
        COALESCE((SELECT SUM(reading_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS total_reading_seconds,
        (SELECT COUNT(*) FROM assignment_submissions s WHERE s.user_id = u.id AND s.status = 'APPROVED') AS approved_assignments,
        (SELECT COUNT(*) FROM assignment_submissions s WHERE s.user_id = u.id AND s.status = 'SUBMITTED') AS pending_assignments
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.role = 'student'
      ORDER BY u.id DESC
    `)
    .all();

  res.json({ students });
});

// POST /api/admin/students — Admin provisions a new student account & academic level
router.post('/students', (req, res) => {
  const b = req.body || {};
  if (!b.full_name || !b.email || !b.password) {
    return res.status(400).json({ error: 'Name, email, and initial password are required.' });
  }

  let studentCode = String(b.student_code || '').trim().toUpperCase();
  if (!studentCode) {
    const count = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'").get().cnt;
    studentCode = `STD-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`;
  }

  try {
    const info = db
      .prepare(`
        INSERT INTO users (
          student_code, email, password_hash, full_name, role,
          academic_level_id, country_code, timezone, preferred_lang, status, notes
        ) VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, ?, ?)
      `)
      .run(
        studentCode,
        String(b.email).trim().toLowerCase(),
        hashPassword(String(b.password)),
        String(b.full_name).trim(),
        b.academic_level_id ? Number(b.academic_level_id) : 1,
        String(b.country_code || 'TW').toUpperCase(),
        String(b.timezone || 'Asia/Taipei'),
        ['zh-TW', 'zh-CN', 'en'].includes(b.preferred_lang) ? b.preferred_lang : 'zh-TW',
        ['active', 'on_leave', 'graduated', 'suspended'].includes(b.status) ? b.status : 'active',
        String(b.notes || '').trim()
      );

    const created = db.prepare('SELECT id, student_code, email, full_name, academic_level_id, country_code, timezone, preferred_lang, status, notes FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ student: created });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? '學號或 Email 已被使用 / Student ID or email already exists.' : err.message });
  }
});

// PATCH /api/admin/students/:id — update student profile, academic level (logs history!), or reset password
router.patch('/students/:id', (req, res) => {
  const studentId = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(studentId);
  if (!existing) return res.status(404).json({ error: 'Student not found' });

  const b = req.body || {};
  const nextLevelId = b.academic_level_id !== undefined ? Number(b.academic_level_id) : existing.academic_level_id;

  db.prepare(`
    UPDATE users
    SET full_name = ?,
        academic_level_id = ?,
        country_code = ?,
        timezone = ?,
        preferred_lang = ?,
        status = ?,
        notes = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.full_name ?? existing.full_name,
    nextLevelId,
    b.country_code ?? existing.country_code,
    b.timezone ?? existing.timezone,
    b.preferred_lang ?? existing.preferred_lang,
    b.status ?? existing.status,
    b.notes ?? existing.notes,
    studentId
  );

  if (b.new_password && String(b.new_password).trim().length >= 6) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(b.new_password).trim()), studentId);
  }

  // Audit log if academic level changed
  if (nextLevelId !== existing.academic_level_id) {
    db.prepare(`
      INSERT INTO academic_level_history (user_id, from_level_id, to_level_id, reason, changed_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(studentId, existing.academic_level_id, nextLevelId, String(b.level_change_reason || '教務學級調整').trim(), req.user.id);
  }

  const updated = db.prepare('SELECT id, student_code, email, full_name, academic_level_id, country_code, timezone, preferred_lang, status, notes FROM users WHERE id = ?').get(studentId);
  res.json({ student: updated });
});

// GET /api/admin/students/:id/transcript — full student academic & study transcript
router.get('/students/:id/transcript', (req, res) => {
  const studentId = Number(req.params.id);
  const student = db
    .prepare(`
      SELECT u.id, u.student_code, u.email, u.full_name, u.country_code, u.timezone, u.status, u.notes, u.created_at,
             al.code AS level_code, al.name_zh_tw AS level_name_zh_tw, al.name_en AS level_name_en, al.required_credits
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.id = ? AND u.role = 'student'
    `)
    .get(studentId);

  if (!student) return res.status(404).json({ error: 'Student not found' });

  const courses = db.prepare('SELECT * FROM courses ORDER BY id ASC').all();
  const records = courses.map((c) => {
    const evalRes = evaluateCourseCredit(studentId, c.id);
    return {
      courseId: c.id,
      code: c.code,
      title_zh_tw: c.title_zh_tw,
      title_en: c.title_en,
      credits: Number(c.credits),
      ...evalRes,
    };
  });

  const levelHistory = db
    .prepare(`
      SELECT h.*, fl.name_zh_tw AS from_level_name, tl.name_zh_tw AS to_level_name, admin.full_name AS operator_name
      FROM academic_level_history h
      LEFT JOIN academic_levels fl ON h.from_level_id = fl.id
      LEFT JOIN academic_levels tl ON h.to_level_id = tl.id
      LEFT JOIN users admin ON h.changed_by = admin.id
      WHERE h.user_id = ?
      ORDER BY h.changed_at DESC
    `)
    .all(studentId);

  res.json({ student, records, levelHistory });
});

// GET /api/admin/students/export-csv — download academic registry & credits report as UTF-8 BOM CSV
router.get('/students/export-csv', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        u.student_code, u.full_name, u.email, al.code AS level_code, al.name_zh_tw AS level_name,
        u.country_code, u.timezone, u.status,
        COALESCE((SELECT SUM(credits_earned) FROM course_credits cc WHERE cc.user_id = u.id AND cc.status = 'AWARDED'), 0) AS earned_credits,
        COALESCE((SELECT SUM(total_watch_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS watch_sec,
        COALESCE((SELECT SUM(reading_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS read_sec
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.role = 'student'
      ORDER BY u.student_code ASC
    `)
    .all();

  const header = ['Student ID', 'Name', 'Email', 'Level Code', 'Academic Level', 'Country', 'Timezone', 'Status', 'Earned Credits', 'Video Watch (min)', 'Reading (min)'];
  const csvLines = [header.join(',')];
  for (const r of rows) {
    const line = [
      r.student_code,
      `"${String(r.full_name).replace(/"/g, '""')}"`,
      r.email,
      r.level_code || '',
      `"${String(r.level_name || '').replace(/"/g, '""')}"`,
      r.country_code,
      r.timezone,
      r.status,
      r.earned_credits,
      Math.round((r.watch_sec || 0) / 60),
      Math.round((r.read_sec || 0) / 60),
    ];
    csvLines.push(line.join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="global-lms-academic-registry.csv"');
  res.send('\uFEFF' + csvLines.join('\n'));
});

// POST /api/admin/settings/gdrive — save optional Google Drive Service Account JSON for backend API streaming
router.post('/settings/gdrive', async (req, res) => {
  const { serviceAccountJson } = req.body || {};
  if (serviceAccountJson === '') {
    db.prepare("DELETE FROM system_settings WHERE key = 'gdrive_service_account_json'").run();
    return res.json({ ok: true, status: await getDriveStatus() });
  }
  try {
    const parsed = JSON.parse(String(serviceAccountJson || ''));
    if (!parsed.client_email || !parsed.private_key) {
      return res.status(400).json({ error: 'Invalid Service Account JSON: missing client_email or private_key.' });
    }
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('gdrive_service_account_json', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `).run(JSON.stringify(parsed));

    const status = await getDriveStatus();
    res.json({ ok: true, status });
  } catch (err) {
    res.status(400).json({ error: `Invalid JSON: ${err.message}` });
  }
});

export default router;
