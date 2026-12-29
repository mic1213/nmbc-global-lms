import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db } from '../db.js';
import { requireTeacherOrAdmin, requireAuth } from '../auth.js';
import { evaluateCourseCredit } from '../creditEngine.js';
import { notifyAssignmentGraded } from '../mailer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.LMS_STORAGE_DIR ? path.resolve(process.env.LMS_STORAGE_DIR) : '';
const UPLOAD_DIR = STORAGE_ROOT ? path.join(STORAGE_ROOT, 'uploads') : path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 12);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
});

const router = express.Router();

// POST /api/assignments/course/:courseId/submit — student submits text + optional file attachment
router.post('/course/:courseId/submit', requireAuth, upload.single('attachment'), (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  const contentText = String(req.body?.content_text || '').trim();
  const file = req.file;

  if (!contentText && !file) {
    return res.status(400).json({ error: 'Please write an assignment response or upload an attachment.' });
  }

  const prevMax = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM assignment_submissions WHERE course_id = ? AND user_id = ?')
    .get(courseId, req.user.id).v;

  // Fix UTF-8 filename encoding from multipart headers when needed
  let originalName = file ? file.originalname : '';
  try {
    if (originalName) {
      originalName = Buffer.from(originalName, 'latin1').toString('utf8');
    }
  } catch {
    // keep original
  }

  const info = db
    .prepare(`
      INSERT INTO assignment_submissions (
        course_id, user_id, version, content_text, file_name, file_path, file_size, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUBMITTED')
    `)
    .run(
      courseId,
      req.user.id,
      prevMax + 1,
      contentText,
      originalName,
      file ? file.filename : '',
      file ? file.size : 0
    );

  const submission = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(info.lastInsertRowid);
  const courseProgress = evaluateCourseCredit(req.user.id, courseId);

  res.status(201).json({ submission, courseProgress });
});

// GET /api/assignments/:id/download — download uploaded attachment (student owner, teacher, or admin)
router.get('/:id/download', requireAuth, (req, res) => {
  const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(Number(req.params.id));
  if (!sub || !sub.file_path) return res.status(404).json({ error: 'Attachment not found' });

  if (req.user.role !== 'admin' && req.user.role !== 'teacher' && sub.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const fullPath = path.join(UPLOAD_DIR, path.basename(sub.file_path));
  if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File missing on disk' });

  res.download(fullPath, sub.file_name || sub.file_path);
});

// GET /api/assignments/:id/preview — inline view uploaded attachment (PDF/image/text) in browser
router.get('/:id/preview', requireAuth, (req, res) => {
  const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(Number(req.params.id));
  if (!sub || !sub.file_path) return res.status(404).json({ error: 'Attachment not found' });

  if (req.user.role !== 'admin' && req.user.role !== 'teacher' && sub.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const fullPath = path.join(UPLOAD_DIR, path.basename(sub.file_path));
  if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File missing on disk' });

  res.sendFile(fullPath);
});

function handleSubmissionList(req, res) {
  const statusFilter = req.query.status ? String(req.query.status) : '';
  const courseFilter = req.query.courseId ? Number(req.query.courseId) : 0;

  let where = 'WHERE 1=1';
  const params = [];
  if (statusFilter && ['SUBMITTED', 'APPROVED', 'NEEDS_REVISION'].includes(statusFilter)) {
    where += ' AND s.status = ?';
    params.push(statusFilter);
  }
  if (courseFilter > 0) {
    where += ' AND s.course_id = ?';
    params.push(courseFilter);
  }

  const rows = db
    .prepare(`
      SELECT s.*,
        u.student_code, u.full_name AS student_name, u.email AS student_email,
        u.country_code, u.timezone,
        al.code AS level_code, al.name_zh_tw AS level_name_zh_tw, al.name_en AS level_name_en,
        c.code AS course_code, c.title_zh_tw AS course_title_zh_tw, c.title_zh_cn AS course_title_zh_cn,
        c.title_en AS course_title_en, c.credits AS course_credits, c.required_watch_percent,
        c.assignment_title, c.assignment_prompt, c.assignment_due_at,
        g.full_name AS grader_name
      FROM assignment_submissions s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      JOIN courses c ON s.course_id = c.id
      LEFT JOIN users g ON s.graded_by = g.id
      ${where}
      ORDER BY
        CASE s.status WHEN 'SUBMITTED' THEN 0 WHEN 'NEEDS_REVISION' THEN 1 ELSE 2 END,
        s.submitted_at DESC
    `)
    .all(...params);

  const enriched = rows.map((row) => {
    const progress = evaluateCourseCredit(row.user_id, row.course_id);
    return {
      ...row,
      student_watch_percent: progress?.courseWatchPercent ?? 0,
      watch_requirement_met: progress?.watchRequirementMet ?? false,
      in_person_lesson_count: progress?.inPersonLessonCount ?? 0,
      total_lesson_count: progress?.totalLessonCount ?? 0,
      credit_awarded: progress?.creditAwarded ?? false,
    };
  });

  const courses = db
    .prepare("SELECT id, code, title_zh_tw, title_en, credits FROM courses ORDER BY CASE WHEN code = 'COR-101' THEN 0 ELSE 1 END, id ASC")
    .all();

  res.json({ submissions: enriched, courses });
}

// GET /api/assignments/admin/list & /api/assignments/teacher/list — review queue with live student progress
router.get('/admin/list', requireAuth, requireTeacherOrAdmin, handleSubmissionList);
router.get('/teacher/list', requireAuth, requireTeacherOrAdmin, handleSubmissionList);

// POST /api/assignments/:id/grade — teacher/admin grades submission, saves feedback, & auto-evaluates credits
router.post('/:id/grade', requireAuth, requireTeacherOrAdmin, (req, res) => {
  const subId = Number(req.params.id);
  const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(subId);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });

  const { status, score, feedback } = req.body || {};
  if (!['APPROVED', 'NEEDS_REVISION'].includes(status)) {
    return res.status(400).json({ error: 'Status must be APPROVED or NEEDS_REVISION' });
  }

  const parsedScore = score === '' || score === null || score === undefined ? null : Math.max(0, Math.min(100, Number(score)));

  db.prepare(`
    UPDATE assignment_submissions
    SET status = ?, score = ?, feedback = ?, graded_by = ?, graded_at = ?
    WHERE id = ?
  `).run(status, parsedScore, String(feedback || '').trim(), req.user.id, new Date().toISOString(), subId);

  const updated = db
    .prepare(`
      SELECT s.*, g.full_name AS grader_name
      FROM assignment_submissions s
      LEFT JOIN users g ON s.graded_by = g.id
      WHERE s.id = ?
    `)
    .get(subId);
  // Immediately re-evaluate credit eligibility!
  const creditResult = evaluateCourseCredit(sub.user_id, sub.course_id);

  // Send official Google Workspace email notification to student
  notifyAssignmentGraded({
    userId: sub.user_id,
    courseId: sub.course_id,
    status,
    feedback: String(feedback || '').trim(),
    graderName: updated?.grader_name || req.user.full_name || '',
    creditResult,
  });

  res.json({
    submission: updated,
    creditResult,
  });
});

export default router;
