import { startSync, syncStatus } from '../courseSync.js';
import { manageAccount, confirmAdmin, duplicateLogin, editAccount, resetAccount } from '../accountAdmin.js';
import { statfs } from 'node:fs/promises';
import { HLS_CACHE_DIR, mediaInventory } from '../hlsEngine.js';
import express from 'express';
import { db } from '../db.js';
import { getLoginSettings, passwordError, hashPassword, requireAdmin, requireAuth } from '../auth.js';
import { isEnrolled, evaluateCourseCredit, evaluateGraduationStatus } from '../creditEngine.js';
import {
  getDriveStatus,
  saveAssignmentsDriveFolderId,
  testDriveAssignmentsFolder,
} from '../gdrive.js';
import {
  getPublicEmailSettings,
  getRecentEmailLogs,
  notifyCourseOpened,
  saveEmailSettings,
  sendTestEmail,
} from '../mailer.js';

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/course-sync', (_req, res) => {
  res.set('Cache-Control', 'no-store').json(syncStatus());
});
router.post('/course-sync', (_req, res) => {
  res.set('Cache-Control', 'no-store').status(202).json(startSync());
});

router.get('/media-inventory', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ lessons: mediaInventory() });
});

// Report space available to the process, excluding reserved blocks.
router.get('/media-space', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { blocks, bsize, bavail } = await statfs(HLS_CACHE_DIR);
    if (!(blocks > 0 && bsize > 0 && bavail >= 0)) throw new Error();
    res.json({ total: blocks * bsize, available: bavail * bsize });
  } catch {
    res.status(503).json({ error: '無法讀取影音磁碟空間' });
  }
});

// GET /api/admin/overview — Global KPIs including pending enrollments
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
      SELECT al.id, al.code, al.name_zh_tw, al.name_zh_cn, al.name_en, al.required_credits, COUNT(u.id) AS student_count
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

  const pendingEnrollments = db
    .prepare("SELECT COUNT(*) AS cnt FROM course_enrollments WHERE status = 'PENDING'")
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
      pendingEnrollments: Number(pendingEnrollments || 0),
      totalCreditsAwarded: Number(creditTotals.total_credits_awarded || 0),
      awardedCourseCount: Number(creditTotals.awarded_count || 0),
    },
    byCountry,
    byLevel,
    recentCredits,
    driveStatus,
  });
});

// GET /api/admin/levels — list degree tracks / academic levels with graduation rules
router.get('/levels', (_req, res) => {
  const levels = db
    .prepare(`
      SELECT al.*,
        (SELECT COUNT(*) FROM users u WHERE u.academic_level_id = al.id AND u.role = 'student') AS student_count
      FROM academic_levels al
      ORDER BY al.sort_order ASC, al.id ASC
    `)
    .all()
    .map((l) => ({
      ...l,
      require_assignment_pass: Boolean(l.require_assignment_pass),
      allow_credit_award: Boolean(l.allow_credit_award),
    }));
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
        INSERT INTO academic_levels (
          code, name_zh_tw, name_zh_cn, name_en, sort_order,
          required_credits, min_completed_courses, min_study_hours,
          require_assignment_pass, allow_credit_award, graduation_note, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(b.code).trim().toUpperCase(),
        String(b.name_zh_tw).trim(),
        String(b.name_zh_cn || b.name_zh_tw).trim(),
        String(b.name_en || b.name_zh_tw).trim(),
        Number(b.sort_order) || maxSort + 1,
        Math.max(0, Number(b.required_credits) || 0),
        Math.max(0, Number(b.min_completed_courses) || 0),
        Math.max(0, Number(b.min_study_hours) || 0),
        b.require_assignment_pass === false ? 0 : 1,
        b.allow_credit_award === false ? 0 : 1,
        String(b.graduation_note || '').trim(),
        String(b.description || '').trim()
      );
    const level = db.prepare('SELECT * FROM academic_levels WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ level });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PATCH /api/admin/levels/:id — Admin edits graduation credits & graduation conditions!
router.patch('/levels/:id', (req, res) => {
  const levelId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM academic_levels WHERE id = ?').get(levelId);
  if (!existing) return res.status(404).json({ error: 'Academic level not found' });

  const b = req.body || {};
  db.prepare(`
    UPDATE academic_levels
    SET name_zh_tw = ?,
        name_zh_cn = ?,
        name_en = ?,
        required_credits = ?,
        min_completed_courses = ?,
        min_study_hours = ?,
        require_assignment_pass = ?,
        allow_credit_award = ?,
        graduation_note = ?,
        description = ?
    WHERE id = ?
  `).run(
    b.name_zh_tw ?? existing.name_zh_tw,
    b.name_zh_cn ?? existing.name_zh_cn,
    b.name_en ?? existing.name_en,
    b.required_credits !== undefined ? Math.max(0, Number(b.required_credits) || 0) : existing.required_credits,
    b.min_completed_courses !== undefined ? Math.max(0, Number(b.min_completed_courses) || 0) : existing.min_completed_courses,
    b.min_study_hours !== undefined ? Math.max(0, Number(b.min_study_hours) || 0) : existing.min_study_hours,
    b.require_assignment_pass !== undefined ? (b.require_assignment_pass ? 1 : 0) : existing.require_assignment_pass,
    b.allow_credit_award !== undefined ? (b.allow_credit_award ? 1 : 0) : existing.allow_credit_award,
    b.graduation_note ?? existing.graduation_note,
    b.description ?? existing.description,
    levelId
  );

  const updated = db.prepare('SELECT * FROM academic_levels WHERE id = ?').get(levelId);
  res.json({
    level: {
      ...updated,
      require_assignment_pass: Boolean(updated.require_assignment_pass),
      allow_credit_award: Boolean(updated.allow_credit_award),
    },
  });
});

// GET /api/admin/enrollments — list all course enrollments & student applications
router.get('/enrollments', (req, res) => {
  const statusFilter = req.query.status ? String(req.query.status) : '';
  const courseFilter = req.query.courseId ? Number(req.query.courseId) : 0;

  let where = 'WHERE 1=1';
  const params = [];
  if (statusFilter && ['PENDING', 'ENROLLED', 'REJECTED', 'REVOKED'].includes(statusFilter)) {
    where += ' AND e.status = ?';
    params.push(statusFilter);
  }
  if (courseFilter > 0) {
    where += ' AND e.course_id = ?';
    params.push(courseFilter);
  }

  const enrollments = db
    .prepare(`
      SELECT e.*,
        u.student_code, u.full_name AS student_name, u.email AS student_email, u.country_code,
        al.code AS level_code, al.name_zh_tw AS level_name_zh_tw, al.name_en AS level_name_en,
        c.code AS course_code, c.title_zh_tw AS course_title_zh_tw, c.title_en AS course_title_en, c.credits AS course_credits,
        r.full_name AS reviewer_name
      FROM course_enrollments e
      JOIN users u ON e.user_id = u.id
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      JOIN courses c ON e.course_id = c.id
      LEFT JOIN users r ON e.reviewed_by = r.id
      ${where}
      ORDER BY
        CASE e.status WHEN 'PENDING' THEN 0 WHEN 'ENROLLED' THEN 1 WHEN 'REJECTED' THEN 2 ELSE 3 END,
        e.requested_at DESC
    `)
    .all(...params);

  res.json({ enrollments });
});

// POST /api/admin/enrollments/assign — Admin directly enrolls a student OR batch-enrolls a whole academic level!
router.post('/enrollments/assign', (req, res) => {
  const { courseId, userId, levelId, review_note = '教務處直接指派修課' } = req.body || {};
  const cid = Number(courseId);
  if (!cid) return res.status(400).json({ error: 'courseId is required' });

  let targetUsers = [];
  if (userId) {
    const u = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(Number(userId));
    if (!u) return res.status(404).json({ error: 'Student not found' });
    const hasBach = db
      .prepare('SELECT id FROM student_bachelor_courses WHERE user_id = ? AND course_id = ?')
      .get(u.id, cid);
    if (hasBach) {
      return res.status(409).json({
        error: `「${u.full_name}」於學士階段已修過此課程，系統已自動排除重複選課（如需例外修讀，請先至學員「學分與選課」取消該課的學士已修勾選）。`,
      });
    }
    targetUsers = [u];
  } else if (levelId) {
    targetUsers = db
      .prepare("SELECT id, full_name FROM users WHERE academic_level_id = ? AND role = 'student' AND status = 'active'")
      .all(Number(levelId));
  } else {
    return res.status(400).json({ error: 'Specify userId or levelId to assign' });
  }

  const nowIso = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO course_enrollments (course_id, user_id, status, source, review_note, reviewed_by, reviewed_at)
    VALUES (?, ?, 'ENROLLED', 'admin_assigned', ?, ?, ?)
    ON CONFLICT(course_id, user_id) DO UPDATE SET
      status = 'ENROLLED',
      source = 'admin_assigned',
      review_note = excluded.review_note,
      reviewed_by = excluded.reviewed_by,
      reviewed_at = excluded.reviewed_at
  `);
  const checkBach = db.prepare('SELECT id FROM student_bachelor_courses WHERE user_id = ? AND course_id = ?');

  let assignedCount = 0;
  const assignedIds = [];
  const skippedNames = [];
  for (const u of targetUsers) {
    if (checkBach.get(u.id, cid)) {
      skippedNames.push(u.full_name);
      continue;
    }
    upsert.run(cid, u.id, String(review_note || '').trim(), req.user.id, nowIso);
    evaluateCourseCredit(u.id, cid, { persist: true });
    assignedIds.push(u.id);
    assignedCount += 1;
  }

  if (assignedIds.length > 0) {
    notifyCourseOpened(assignedIds, cid);
  }

  res.status(201).json({
    ok: true,
    assignedCount,
    skippedBachelorCount: skippedNames.length,
    skippedNames,
  });
});

// PATCH /api/admin/enrollments/:id — Admin approves, rejects, or revokes a course enrollment
router.patch('/enrollments/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM course_enrollments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Enrollment not found' });

  const { status, review_note = '' } = req.body || {};
  if (!['ENROLLED', 'REJECTED', 'REVOKED', 'PENDING'].includes(status)) {
    return res.status(400).json({ error: 'Invalid enrollment status' });
  }

  if (status === 'ENROLLED') {
    const hasBach = db
      .prepare('SELECT id FROM student_bachelor_courses WHERE user_id = ? AND course_id = ?')
      .get(existing.user_id, existing.course_id);
    if (hasBach) {
      return res.status(409).json({
        error: '該碩士生於學士階段已修過此課程，無法重複核准修課（系統已排除）。',
      });
    }
  }

  db.prepare(`
    UPDATE course_enrollments
    SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ?
  `).run(status, String(review_note || '').trim(), req.user.id, new Date().toISOString(), id);

  if (status === 'ENROLLED' && existing.status !== 'ENROLLED') {
    evaluateCourseCredit(existing.user_id, existing.course_id, { persist: true });
    notifyCourseOpened([existing.user_id], existing.course_id);
  }

  const updated = db.prepare('SELECT * FROM course_enrollments WHERE id = ?').get(id);
  res.json({ enrollment: updated });
});

// GET /api/admin/students — list all students with graduation evaluation & custom credit settings
router.get('/students', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        u.id, u.student_code, u.email, u.full_name, u.academic_level_id,
        u.country_code, u.timezone, u.preferred_lang, u.status, u.notes,
        u.custom_required_credits, u.credit_adjustment, u.credit_adjustment_note, u.created_at,
        al.code AS level_code, al.name_zh_tw AS level_name_zh_tw,
        al.name_zh_cn AS level_name_zh_cn, al.name_en AS level_name_en,
        al.required_credits AS level_required_credits,
        al.allow_credit_award AS level_allow_credit_award,
        COALESCE((SELECT SUM(credits_earned) FROM course_credits cc WHERE cc.user_id = u.id AND cc.status = 'AWARDED'), 0) AS earned_credits,
        COALESCE((SELECT SUM(total_watch_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS total_watch_seconds,
        COALESCE((SELECT SUM(reading_seconds) FROM lesson_progress lp WHERE lp.user_id = u.id), 0) AS total_reading_seconds,
        (SELECT COUNT(*) FROM assignment_submissions s WHERE s.user_id = u.id AND s.status = 'APPROVED') AS approved_assignments,
        (SELECT COUNT(*) FROM assignment_submissions s WHERE s.user_id = u.id AND s.status = 'SUBMITTED') AS pending_assignments,
        (SELECT COUNT(*) FROM course_enrollments e WHERE e.user_id = u.id AND e.status = 'ENROLLED') AS enrolled_courses,
        (SELECT COUNT(*) FROM student_bachelor_courses b WHERE b.user_id = u.id) AS bachelor_completed_count,
        (SELECT COUNT(*) FROM student_bachelor_courses b JOIN course_enrollments e ON e.user_id = b.user_id AND e.course_id = b.course_id WHERE b.user_id = u.id AND e.status = 'ENROLLED') AS bachelor_overlap_count
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.role = 'student'
      ORDER BY u.id DESC
    `)
    .all();

  const students = rows.map((st) => ({
    ...st,
    earned_credits: Number((st.earned_credits + Number(st.credit_adjustment || 0)).toFixed(1)),
    graduation: evaluateGraduationStatus(st.id),
  }));

  res.json({ students });
});

// POST /api/admin/students — Admin provisions a new student account & academic track
router.post('/students', confirmAdmin, (req, res) => {
  const b = req.body || {};
  if (b.password && passwordError(b.password)) return res.status(400).json({error:passwordError(b.password)});
  if (!b.full_name || !b.email || !b.password) {
    return res.status(400).json({ error: 'Name, email, and initial password are required.' });
  }

  let studentCode = String(b.student_code || '').trim().toUpperCase();
  if (!studentCode) {
    const count = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'").get().cnt;
    studentCode = `STD-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`;
  }

  if (duplicateLogin(studentCode,String(b.email).trim())) return res.status(409).json({error:"帳號或 Email 已被使用。"});
  const defaultLevel = db.prepare("SELECT id FROM academic_levels ORDER BY sort_order ASC LIMIT 1").get()?.id || 1;
  const customReq =
    b.custom_required_credits === '' || b.custom_required_credits === null || b.custom_required_credits === undefined
      ? null
      : Math.max(0, Number(b.custom_required_credits));
  const creditAdj = Number(b.credit_adjustment) || 0;

  try {
    const info = db
      .prepare(`
        INSERT INTO users (
          student_code, email, password_hash, full_name, role,
          academic_level_id, country_code, timezone, preferred_lang, status, notes,
          custom_required_credits, credit_adjustment, credit_adjustment_note
        ) VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        studentCode,
        String(b.email).trim().toLowerCase(),
        hashPassword(String(b.password)),
        String(b.full_name).trim(),
        b.academic_level_id ? Number(b.academic_level_id) : defaultLevel,
        String(b.country_code || 'TW').toUpperCase(),
        String(b.timezone || 'Asia/Taipei'),
        ['zh-TW', 'zh-CN', 'en'].includes(b.preferred_lang) ? b.preferred_lang : 'zh-TW',
        ['active', 'on_leave', 'graduated', 'suspended'].includes(b.status) ? b.status : 'active',
        String(b.notes || '').trim(),
        customReq,
        creditAdj,
        String(b.credit_adjustment_note || '').trim()
      );

    const created = db
      .prepare('SELECT id, student_code, email, full_name, academic_level_id, country_code, timezone, preferred_lang, status, notes, custom_required_credits, credit_adjustment, credit_adjustment_note FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ student: created });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? '學號或 Email 已被使用 / Student ID or email already exists.' : err.message });
  }
});

// PATCH /api/admin/students/:id
router.patch('/students/:id', confirmAdmin, requireUnarchived, (req, res) => {
  const studentId = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(studentId);
  if (!existing) return res.status(404).json({ error: 'Student not found' });

  const b = req.body || {};
  if (b.new_password || b.password) return res.status(400).json({error:'密碼須另行重設。'});
  const nextLevelId = b.academic_level_id !== undefined ? Number(b.academic_level_id) : existing.academic_level_id;
  const nextCustomReq =
    b.custom_required_credits === undefined
      ? existing.custom_required_credits
      : b.custom_required_credits === '' || b.custom_required_credits === null
      ? null
      : Math.max(0, Number(b.custom_required_credits));
  const nextCreditAdj = b.credit_adjustment !== undefined ? Number(b.credit_adjustment) || 0 : existing.credit_adjustment;
  const nextCreditNote =
    b.credit_adjustment_note !== undefined ? String(b.credit_adjustment_note).trim() : existing.credit_adjustment_note;

  db.prepare(`
    UPDATE users
    SET full_name = ?,
        academic_level_id = ?,
        country_code = ?,
        timezone = ?,
        preferred_lang = ?,
        status = ?,
        notes = ?,
        custom_required_credits = ?,
        credit_adjustment = ?,
        credit_adjustment_note = ?,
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
    nextCustomReq,
    nextCreditAdj,
    nextCreditNote,
    studentId
  );

  if (nextLevelId !== existing.academic_level_id) {
    db.prepare(`
      INSERT INTO academic_level_history (user_id, from_level_id, to_level_id, reason, changed_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(studentId, existing.academic_level_id, nextLevelId, String(b.level_change_reason || '教務學籍調整').trim(), req.user.id);
  }

  const updated = db
    .prepare('SELECT id, student_code, email, full_name, academic_level_id, country_code, timezone, preferred_lang, status, notes, custom_required_credits, credit_adjustment, credit_adjustment_note FROM users WHERE id = ?')
    .get(studentId);
  res.json({ student: updated, graduation: evaluateGraduationStatus(studentId) });
});

// GET /api/admin/students/:id/enrollments — Admin view & edit individual student's credits, bachelor-completed exclusions & course roster
router.get('/students/:id/enrollments', (req, res) => {
  const studentId = Number(req.params.id);
  const student = db
    .prepare(`
      SELECT u.id, u.student_code, u.full_name, u.email, u.custom_required_credits, u.credit_adjustment, u.credit_adjustment_note,
             al.code AS level_code, al.name_zh_tw AS level_name_zh_tw, al.required_credits AS level_required_credits
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.id = ? AND u.role = 'student'
    `)
    .get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found' });

  const courses = db.prepare('SELECT id, code, title_zh_tw, title_en, credits, category FROM courses ORDER BY CASE WHEN code = \'COR-101\' THEN 0 ELSE 1 END, id ASC').all();
  const enrollMap = new Map(
    db.prepare('SELECT * FROM course_enrollments WHERE user_id = ?').all(studentId).map((e) => [e.course_id, e])
  );
  const bachelorSet = new Set(
    db.prepare('SELECT course_id FROM student_bachelor_courses WHERE user_id = ?').all(studentId).map((r) => r.course_id)
  );

  const items = courses.map((c) => {
    const en = enrollMap.get(c.id);
    const prog = evaluateCourseCredit(studentId, c.id);
    return {
      courseId: c.id,
      code: c.code,
      title_zh_tw: c.title_zh_tw,
      category: c.category || '',
      default_credits: Number(c.credits),
      enrolled: en?.status === 'ENROLLED',
      enrollment_status: en?.status || 'NOT_ENROLLED',
      bachelor_completed: bachelorSet.has(c.id),
      custom_credits: en?.custom_credits ?? '',
      study_mode: en?.study_mode || 'online',
      watch_percent: prog?.courseWatchPercent || 0,
      in_person_lessons: prog?.inPersonLessonCount || 0,
      live_lessons: prog?.liveLessonCount || 0,
      total_lessons: prog?.totalLessonCount || 0,
      credit_awarded: prog?.creditAwarded || false,
    };
  });

  res.json({
    student,
    graduation: evaluateGraduationStatus(studentId),
    bachelor_completed_course_ids: [...bachelorSet],
    items,
  });
});

// PUT /api/admin/students/:id/enrollments — Admin batch-updates student's personal credits, bachelor exclusions & enrolled course list
router.put('/students/:id/enrollments', confirmAdmin, requireUnarchived, (req, res) => {
  const studentId = Number(req.params.id);
  const student = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found' });

  const {
    custom_required_credits,
    credit_adjustment,
    credit_adjustment_note,
    bachelor_completed_course_ids,
    courses: courseList,
  } = req.body || {};

  // 1. Update student-level personal credit settings
  const nextCustomReq =
    custom_required_credits === '' || custom_required_credits === null || custom_required_credits === undefined
      ? null
      : Math.max(0, Number(custom_required_credits));
  const nextAdj = Number(credit_adjustment) || 0;
  const nextNote = String(credit_adjustment_note ?? student.credit_adjustment_note ?? '').trim();

  db.prepare(`
    UPDATE users
    SET custom_required_credits = ?, credit_adjustment = ?, credit_adjustment_note = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextCustomReq, nextAdj, nextNote, studentId);

  // 2. Sync Master's bachelor-completed courses (for comparison & exclusion)
  let bachelorIds = null;
  if (Array.isArray(bachelor_completed_course_ids)) {
    bachelorIds = new Set(bachelor_completed_course_ids.map((x) => Number(x)).filter(Boolean));
  } else if (Array.isArray(courseList) && courseList.some((it) => typeof it.bachelor_completed === 'boolean')) {
    bachelorIds = new Set(courseList.filter((it) => it.bachelor_completed).map((it) => Number(it.courseId)).filter(Boolean));
  }

  let excludedOverlapCount = 0;
  if (bachelorIds !== null) {
    db.prepare('DELETE FROM student_bachelor_courses WHERE user_id = ?').run(studentId);
    const insertBach = db.prepare(`
      INSERT OR IGNORE INTO student_bachelor_courses (user_id, course_id, note, marked_by)
      VALUES (?, ?, '學士已修過（碩士排除重複修課）', ?)
    `);
    const nowIso = new Date().toISOString();
    const excludeOverlap = db.prepare(`
      UPDATE course_enrollments
      SET status = 'REVOKED', review_note = '學士階段已修過，碩士階段自動排除重複修課', reviewed_by = ?, reviewed_at = ?
      WHERE course_id = ? AND user_id = ? AND status IN ('ENROLLED', 'PENDING')
    `);
    for (const cid of bachelorIds) {
      insertBach.run(studentId, cid, req.user.id);
      const info = excludeOverlap.run(req.user.id, nowIso, cid, studentId);
      if (info.changes > 0) excludedOverlapCount += 1;
    }
  }

  // 3. Sync student's course enrollment list & per-course custom credits (respecting bachelor exclusions)
  if (Array.isArray(courseList)) {
    const previouslyEnrolledSet = new Set(
      db
        .prepare("SELECT course_id FROM course_enrollments WHERE user_id = ? AND status = 'ENROLLED'")
        .all(studentId)
        .map((r) => Number(r.course_id))
    );
    const activeBachSet =
      bachelorIds !== null
        ? bachelorIds
        : new Set(db.prepare('SELECT course_id FROM student_bachelor_courses WHERE user_id = ?').all(studentId).map((r) => r.course_id));
    const nowIso = new Date().toISOString();
    const upsertEnroll = db.prepare(`
      INSERT INTO course_enrollments (course_id, user_id, status, source, custom_credits, study_mode, review_note, reviewed_by, reviewed_at)
      VALUES (?, ?, 'ENROLLED', 'admin_assigned', ?, ?, '教務處調整選課與個別學分', ?, ?)
      ON CONFLICT(course_id, user_id) DO UPDATE SET
        status = 'ENROLLED',
        custom_credits = excluded.custom_credits,
        study_mode = excluded.study_mode,
        reviewed_by = excluded.reviewed_by,
        reviewed_at = excluded.reviewed_at
    `);
    const revokeEnroll = db.prepare(`
      UPDATE course_enrollments
      SET status = 'REVOKED', review_note = '教務處自選課列表移除', reviewed_by = ?, reviewed_at = ?
      WHERE course_id = ? AND user_id = ? AND status = 'ENROLLED'
    `);

    for (const item of courseList) {
      const cid = Number(item.courseId);
      if (!cid) continue;
      if (activeBachSet.has(cid)) {
        // Already completed in Bachelor's -> excluded from Master's enrollment
        continue;
      }
      if (item.enrolled) {
        const cc =
          item.custom_credits === '' || item.custom_credits === null || item.custom_credits === undefined
            ? null
            : Math.max(0, Number(item.custom_credits));
        const mode = ['online', 'in_person', 'live', 'hybrid'].includes(item.study_mode) ? item.study_mode : 'online';
        upsertEnroll.run(cid, studentId, cc, mode, req.user.id, nowIso);
        evaluateCourseCredit(studentId, cid, { persist: true });
        if (!previouslyEnrolledSet.has(cid)) {
          notifyCourseOpened([studentId], cid);
        }
      } else {
        revokeEnroll.run(req.user.id, nowIso, cid, studentId);
      }
    }
  }

  res.json({ ok: true, excludedOverlapCount, graduation: evaluateGraduationStatus(studentId) });
});

// GET /api/admin/courses/:courseId/attendance — Per-lesson In-Person Attendance Matrix (實體面授點名表)
router.get('/courses/:courseId/attendance', (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = db.prepare('SELECT id, code, title_zh_tw, title_en, credits, required_watch_percent FROM courses WHERE id = ?').get(courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  const lessons = db
    .prepare('SELECT id, sort_order, title_zh_tw, title_en, duration_seconds FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
    .all(courseId);

  const enrolledStudents = db
    .prepare(`
      SELECT u.id, u.student_code, u.full_name, u.country_code,
             al.code AS level_code, al.name_zh_tw AS level_name_zh_tw,
             e.custom_credits, e.study_mode
      FROM course_enrollments e
      JOIN users u ON e.user_id = u.id
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE e.course_id = ? AND e.status = 'ENROLLED' AND u.role = 'student'
      ORDER BY u.student_code ASC
    `)
    .all(courseId);

  const rows = enrolledStudents.map((st) => {
    const progress = evaluateCourseCredit(st.id, courseId);
    const byLesson = {};
    for (const lp of progress?.lessons || []) {
      byLesson[lp.lessonId] = {
        inPersonAttended: lp.inPersonAttended,
        liveAttended: lp.liveAttended,
        lessonPct: lp.lessonPct,
        isCompleted: lp.isCompleted,
      };
    }
    return {
      ...st,
      courseWatchPercent: progress?.courseWatchPercent || 0,
      watchRequirementMet: progress?.watchRequirementMet || false,
      creditAwarded: progress?.creditAwarded || false,
      creditsEarned: progress?.creditsEarned || 0,
      inPersonLessonCount: progress?.inPersonLessonCount || 0,
      liveLessonCount: progress?.liveLessonCount || 0,
      creditMultiplier: progress?.creditMultiplier,
      creditsPossible: progress?.creditsPossible,
      byLesson,
    };
  });

  res.json({ course, lessons, rows });
});

// POST /api/admin/attendance/in-person — Toggle in-person attendance for a student on one lesson OR all lessons of a course
router.post('/attendance/in-person', (req, res) => {
  const { userId, lessonId, courseId, attended, allLessons = false } = req.body || {};
  const uid = Number(userId);
  if (!uid) return res.status(400).json({ error: 'userId is required' });

  let targetCourseId = Number(courseId || 0);
  let targetLessonIds = [];

  if (allLessons && targetCourseId) {
    targetLessonIds = db
      .prepare('SELECT id FROM lessons WHERE course_id = ?')
      .all(targetCourseId)
      .map((l) => l.id);
  } else if (lessonId) {
    const l = db.prepare('SELECT id, course_id FROM lessons WHERE id = ?').get(Number(lessonId));
    if (!l) return res.status(404).json({ error: 'Lesson not found' });
    targetCourseId = l.course_id;
    targetLessonIds = [l.id];
  } else {
    return res.status(400).json({ error: 'Provide lessonId or (courseId + allLessons: true)' });
  }

  if (!isEnrolled(uid, targetCourseId)) return res.status(409).json({error:'此學員尚未取得修課權限。'});
  const mode = req.body.mode ?? (attended === true ? 'in_person' : attended === false ? 'online' : '');
  if (!['in_person','live','online'].includes(mode) || typeof allLessons!=='boolean' ||
      !targetLessonIds.length || (courseId && Number(courseId)!==targetCourseId)) {
    return res.status(400).json({error:'請確認課程、堂次及出席方式。'});
  }
  const flag = mode==='online' ? 0 : 1;
  const nowIso = flag ? new Date().toISOString() : '';

  const upsert = db.prepare(`
    INSERT INTO lesson_progress (user_id, lesson_id, in_person_attended, live_attended, in_person_marked_by, in_person_marked_at, is_completed)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, lesson_id) DO UPDATE SET
      in_person_attended = excluded.in_person_attended,
      live_attended = excluded.live_attended,
      in_person_marked_by = excluded.in_person_marked_by,
      in_person_marked_at = excluded.in_person_marked_at,
      updated_at = datetime('now')
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const lid of targetLessonIds) {
      upsert.run(uid, lid, Number(mode==='in_person'), Number(mode==='live'), flag ? req.user.id : null, nowIso, flag);
    }
    const courseProgress = evaluateCourseCredit(uid, targetCourseId, {persist:true, attendanceChanged:true});
    const {inPersonLessonCount: physical, liveLessonCount: live, totalLessonCount: total} = courseProgress;
    const hint = physical===total ? 'in_person' : live===total ? 'live' : physical+live ? 'hybrid' : 'online';
    db.prepare('UPDATE course_enrollments SET study_mode=? WHERE course_id=? AND user_id=?').run(hint,targetCourseId,uid);
    db.exec('COMMIT');
    res.json({ok:true,courseId:targetCourseId,userId:uid,attended:Boolean(flag),mode,courseProgress});
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
});

// GET /api/admin/students/:id/transcript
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
    const enroll = db.prepare('SELECT status FROM course_enrollments WHERE course_id = ? AND user_id = ?').get(c.id, studentId);
    return {
      courseId: c.id,
      code: c.code,
      title_zh_tw: c.title_zh_tw,
      title_en: c.title_en,
      credits: Number(c.credits),
      enrollmentStatus: enroll?.status || 'NOT_ENROLLED',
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

  const graduation = evaluateGraduationStatus(studentId);

  res.json({ student, graduation, records, levelHistory });
});

// POST /api/admin/settings/gdrive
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

// POST /api/admin/settings/gdrive-assignments-folder — save & verify Google Shared Drive folder for student assignments
router.post('/settings/gdrive-assignments-folder', async (req, res) => {
  const { folderUrlOrId = '' } = req.body || {};
  try {
    const folderId = saveAssignmentsDriveFolderId(folderUrlOrId);
    const status = await getDriveStatus();
    if (!folderId) {
      return res.json({ ok: true, folderId: '', testResult: null, status });
    }
    try {
      const testResult = await testDriveAssignmentsFolder(folderId);
      return res.json({ ok: true, folderId, testResult, status });
    } catch (testErr) {
      return res.json({
        ok: true,
        folderId,
        testResult: { canWrite: false, error: testErr.message },
        status,
      });
    }
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/admin/login-settings — 學員 / 管理員 / 教師 登入設定
router.get('/login-settings', (_req, res) => {
  res.json({ settings: getLoginSettings() });
});

// PUT /api/admin/login-settings — 更新三角色登入規則
router.put('/login-settings', confirmAdmin, (req, res) => {
  const b = req.body || {};
  const cur = getLoginSettings();
  const next = {
    studentLoginEnabled: b.studentLoginEnabled !== undefined ? Boolean(b.studentLoginEnabled) : cur.studentLoginEnabled,
    teacherLoginEnabled: b.teacherLoginEnabled !== undefined ? Boolean(b.teacherLoginEnabled) : cur.teacherLoginEnabled,
    studentSingleDevice: b.studentSingleDevice !== undefined ? Boolean(b.studentSingleDevice) : cur.studentSingleDevice,
    allowSelfRegister: false, // always admin-provisioned
    minPasswordLength: Math.max(10, Math.min(20, Math.trunc(Number(b.minPasswordLength ?? cur.minPasswordLength) || 12))),
    sessionDays: Math.max(1, Math.min(30, Math.trunc(Number(b.sessionDays ?? cur.sessionDays) || 7))),
    adminCanSwitchTeacher: b.adminCanSwitchTeacher !== undefined ? Boolean(b.adminCanSwitchTeacher) : cur.adminCanSwitchTeacher,
    courseHallEnabled: b.courseHallEnabled !== undefined ? Boolean(b.courseHallEnabled) : (cur.courseHallEnabled !== false),
    loginBannerNote: String(b.loginBannerNote ?? cur.loginBannerNote ?? '').trim(),
  };

  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('login_settings', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(JSON.stringify(next));

  res.json({ ok: true, settings: next });
});

// GET /api/admin/email-settings — Google Workspace email notification config + recent logs
router.get('/email-settings', (_req, res) => {
  res.json({
    settings: getPublicEmailSettings(),
    logs: getRecentEmailLogs(30),
  });
});

// PUT /api/admin/email-settings — Save Google Workspace email notification config
router.put('/email-settings', (req, res) => {
  try {
    const settings = saveEmailSettings(req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/admin/email-settings/test — Send a test email immediately via configured Google Workspace settings
router.post('/email-settings/test', async (req, res) => {
  const toEmail = String(req.body?.toEmail || req.user?.email || '').trim();
  if (!toEmail) {
    return res.status(400).json({ error: '請輸入收件測試信箱地址。' });
  }
  const result = await sendTestEmail(toEmail);
  const logs = getRecentEmailLogs(30);
  if (!result.ok) {
    return res.status(400).json({
      ok: false,
      error: result.error || result.reason || '測試信寄送失敗，請確認 Google Workspace 設定。',
      logs,
    });
  }
  res.json({
    ok: true,
    messageId: result.messageId,
    provider: result.provider,
    logs,
  });
});

// GET /api/admin/accounts — 全平台帳號清單（管理員 / 教師 / 學員）
router.get('/accounts', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT u.require_setup, u.email_pending, EXISTS(SELECT 1 FROM archived_accounts WHERE user_id=u.id) AS archived,
             u.id, u.student_code, u.email, u.full_name, u.role, u.country_code, u.timezone, u.status, u.notes, u.updated_at,
             u.preferred_lang, u.academic_level_id, u.custom_required_credits, u.credit_adjustment, u.credit_adjustment_note,
             al.code AS level_code, al.name_zh_tw AS level_name_zh_tw
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      ORDER BY
        CASE WHEN u.status='suspended' THEN 1 ELSE 0 END, archived,
        CASE u.role WHEN 'admin' THEN 0 WHEN 'teacher' THEN 1 ELSE 2 END,
        u.id ASC
    `)
    .all();
  res.set('Cache-Control','no-store').json({ accounts: rows });
});

// POST /api/admin/accounts — 新增教師或管理員帳號（或學員帳號）
router.post('/accounts', confirmAdmin, (req, res) => {
  const b = req.body || {};
  if (b.password && passwordError(b.password)) return res.status(400).json({error:passwordError(b.password)});
  const role = ['admin', 'teacher', 'student'].includes(b.role) ? b.role : 'teacher';
  const fullName = String(b.full_name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const minLen = getLoginSettings().minPasswordLength;
  const password = String(b.password || '');

  if (!fullName || !email) {
    return res.status(400).json({ error: '請填寫姓名與登入 Email。' });
  }
  if (password.length < minLen) {
    return res.status(400).json({ error: `初始密碼至少需 ${minLen} 個字元。` });
  }

  let code = String(b.student_code || '').trim().toUpperCase();
  if (!code) {
    const prefix = role === 'admin' ? 'ADM' : role === 'teacher' ? 'TCH' : 'STD';
    let serial=db.prepare("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='users'),0)+1 AS n").get().n;
    do {code=prefix+'-'+new Date().getUTCFullYear()+'-'+String(serial++).padStart(3,'0');}
    while(duplicateLogin(code,code));
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || code.length>320)
    return res.status(400).json({error:'請檢查登入帳號和 Email。'});
  if (duplicateLogin(code,email)) return res.status(409).json({error:"帳號或 Email 已被使用。"});
  const levelId =
    role === 'student'
      ? Number(b.academic_level_id) || db.prepare("SELECT id FROM academic_levels WHERE code = 'BACH'").get()?.id || null
      : null;

  try {
    const info = db
      .prepare(`
        INSERT INTO users (student_code, email, password_hash, full_name, role, academic_level_id, country_code, timezone, preferred_lang, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `)
      .run(
        code,
        email,
        hashPassword(password),
        fullName,
        role,
        levelId,
        String(b.country_code || 'TW'),
        String(b.timezone || 'Asia/Taipei'),
        String(b.preferred_lang || 'zh-TW'),
        String(b.notes || '').trim()
      );

    const created = db
      .prepare('SELECT id, student_code, email, full_name, role, country_code, timezone, status, notes FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ account: created });
  } catch (err) {
    res.status(400).json({ error: err.message?.includes('UNIQUE') ? '此 Email 或編號已存在。' : err.message });
  }
});

router.post('/accounts/:id/manage', confirmAdmin, manageAccount);
function requireUnarchived(req,res,next) {
  if(db.prepare('SELECT 1 FROM archived_accounts WHERE user_id=?').get(Number(req.params.id)))
    return res.status(409).json({error:'請先從帳號管理解除封存。'});
  next();
}
router.patch('/accounts/:id', confirmAdmin, requireUnarchived, editAccount);
router.post('/accounts/:id/reset-password', confirmAdmin, requireUnarchived, resetAccount);

// GET /api/admin/students/export-csv — export all or single student course records snapshot (UTF-8 BOM CSV)
router.get('/students/export-csv', (req, res) => {
  const rawId = req.query.studentId;
  if (Object.keys(req.query).some(k => k !== 'studentId')) return res.status(400).send('匯出參數錯誤');
  if (rawId !== undefined && (typeof rawId !== 'string' || !/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(Number(rawId)))) {
    return res.status(400).send('學員編號格式錯誤');
  }
  const singleId = Number(rawId || 0);
  res.setHeader('Cache-Control', 'no-store');
  const students = singleId
    ? db
        .prepare(`
          SELECT u.id, u.student_code, u.full_name, al.name_zh_tw AS level_name_zh_tw
          FROM users u
          LEFT JOIN academic_levels al ON u.academic_level_id = al.id
          WHERE u.role = 'student' AND u.id = ?
        `)
        .all(singleId)
    : db
        .prepare(`
          SELECT u.id, u.student_code, u.full_name, al.name_zh_tw AS level_name_zh_tw
          FROM users u
          LEFT JOIN academic_levels al ON u.academic_level_id = al.id
          WHERE u.role = 'student'
          ORDER BY u.student_code ASC
        `)
        .all();

  if (singleId && !students.length) return res.status(404).send('找不到學員');
  const courses = db.prepare('SELECT * FROM courses ORDER BY id ASC').all();
  const labels = {
    ENROLLED: '已核准',
    PENDING: '待審核',
    REJECTED: '已拒絕',
    REVOKED: '已撤銷',
    NOT_ENROLLED: '未選課',
    NOT_SUBMITTED: '未繳交',
    SUBMITTED: '待批改',
    APPROVED: '已通過',
    NEEDS_REVISION: '需補交',
  };

  const rows = [
    ['學號', '姓名', '學籍', '已取得總學分（含抵免）', '課號', '課程', '選課狀態', '進度', '進度門檻', '作業狀態', '教師回饋', '繳交時間', '批改時間', '學分核發', '取得學分'],
  ];

  for (const s of students) {
    const grad = evaluateGraduationStatus(s.id);
    const info = [s.student_code, s.full_name, s.level_name_zh_tw || '', grad?.earnedCredits ?? 0];
    const startLen = rows.length;

    const enrollRows = db.prepare('SELECT * FROM course_enrollments WHERE user_id = ?').all(s.id);
    const enrollMap = new Map(enrollRows.map((e) => [e.course_id, e]));
    const recorded = new Set(db.prepare('SELECT course_id FROM course_credits WHERE user_id = ?').all(s.id).map(r => r.course_id));
    const bachSet = new Set(
      db.prepare('SELECT course_id FROM student_bachelor_courses WHERE user_id = ?').all(s.id).map((r) => r.course_id)
    );

    for (const c of courses) {
      const en = enrollMap.get(c.id);
      const isBachExcluded = bachSet.has(c.id);
      const latestSub = db
        .prepare('SELECT * FROM assignment_submissions WHERE user_id = ? AND course_id = ? ORDER BY version DESC, id DESC LIMIT 1')
        .get(s.id, c.id);
      const enStatus = en?.status || 'NOT_ENROLLED';
      const prog = en || latestSub || recorded.has(c.id)
        ? evaluateCourseCredit(s.id, c.id) : null;
      const pct = Math.round(prog?.courseWatchPercent || 0);
      const subStatus = latestSub?.status || 'NOT_SUBMITTED';
      const awarded = Boolean(prog?.creditAwarded);
      if (!isBachExcluded && enStatus === 'NOT_ENROLLED' && !pct && !awarded && subStatus === 'NOT_SUBMITTED') continue;
      const active = enStatus === 'ENROLLED' || pct > 0 || awarded || subStatus !== 'NOT_SUBMITTED';
      rows.push([
        ...info,
        c.code,
        c.title_zh_tw,
        isBachExcluded ? '學士已修排除' : labels[enStatus] || enStatus,
        active ? `${pct}%` : '',
        `${c.required_watch_percent ?? 80}%`,
        active ? labels[subStatus] || subStatus : '',
        latestSub?.feedback || '',
        latestSub?.submitted_at || '',
        latestSub?.graded_at || '',
        awarded ? '已核發' : active ? '未核發' : '',
        awarded ? prog?.creditsEarned || 0 : 0,
      ]);
    }
    if (rows.length === startLen) {
      rows.push([...info, '', '', '目前無修課紀錄', '', '', '', '', '', '', '', '']);
    }
  }

  const quote = (val) => {
    let v = String(val ?? '');
    if (/^[\s\u0000-\u001f]*[=+@＝＋＠－-]/u.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  const csv = '\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n');
  const tag = singleId && students[0] ? students[0].student_code : '全體';
  const fileName = `NMBC_修課快照_${tag}_${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  res.send(csv);
});

export default router;
