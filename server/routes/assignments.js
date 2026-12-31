import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db } from '../db.js';
import { requireAdmin, requireTeacherOrAdmin, requireAuth } from '../auth.js';
import { isEnrolled, evaluateCourseCredit } from '../creditEngine.js';
import { notifyAssignmentGraded } from '../mailer.js';
import {
  getAssignmentsDriveFolderId,
  trashDriveFile,
  uploadAssignmentToDrive,
} from '../gdrive.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.LMS_STORAGE_DIR ? path.resolve(process.env.LMS_STORAGE_DIR) : '';
const UPLOAD_DIR = STORAGE_ROOT ? path.join(STORAGE_ROOT, 'uploads') : path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_ASSIGNMENT_EXTS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx',
  '.txt', '.zip', '.jpg', '.jpeg', '.png', '.webp', '.gif',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 12);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ext || !ALLOWED_ASSIGNMENT_EXTS.has(ext)) {
      const err = new Error('不支援此檔案格式。僅支援 PDF、Word、PowerPoint、Excel、TXT、ZIP 或圖片檔。');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

const router = express.Router();

async function syncSubmissionToDrive(submissionId) {
  const folderId = getAssignmentsDriveFolderId();
  if (!folderId) return { skipped: true, reason: '未設定 Google Drive 作業資料夾' };

  const row = db
    .prepare(`
      SELECT s.*, c.code AS course_code, c.title_zh_tw AS course_title_zh_tw,
             u.student_code, u.full_name AS student_name
      FROM assignment_submissions s
      JOIN courses c ON s.course_id = c.id
      JOIN users u ON s.user_id = u.id
      WHERE s.id = ?
    `)
    .get(Number(submissionId));
  if (!row) return { skipped: true, reason: '找不到作業紀錄' };

  const fileFullPath = row.file_path ? path.join(UPLOAD_DIR, path.basename(row.file_path)) : '';
  try {
    const result = await uploadAssignmentToDrive({
      folderId,
      courseCode: row.course_code,
      courseTitle: row.course_title_zh_tw,
      studentCode: row.student_code,
      studentName: row.student_name,
      version: row.version || 1,
      contentText: row.content_text || '',
      fileFullPath,
      originalFileName: row.file_name || '',
    });
    if (result?.ok && result.fileId) {
      db.prepare(`
        UPDATE assignment_submissions
        SET gdrive_file_id = ?, gdrive_web_url = ?, gdrive_sync_status = 'UPLOADED', gdrive_sync_error = ''
        WHERE id = ?
      `).run(result.fileId, result.webViewLink || '', row.id);
      return result;
    }
    return result;
  } catch (err) {
    const msg = err?.message || String(err);
    db.prepare(`
      UPDATE assignment_submissions
      SET gdrive_sync_status = 'FAILED', gdrive_sync_error = ?
      WHERE id = ?
    `).run(msg.slice(0, 400), row.id);
    console.error(`[Assignments] Google Drive upload failed for submission #${row.id}:`, msg);
    return { ok: false, error: msg };
  }
}

// POST /api/assignments/course/:courseId/submit — student submits text + optional file attachment
router.post('/course/:courseId/submit', requireAuth, (req, res, next) => {
  if (!isEnrolled(req.user.id, Number(req.params.courseId))) return res.status(403).json({error:'尚未取得修課權限'});
  next();
}, upload.single('attachment'), (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  let contentText = String(req.body?.content_text || '').trim();
  const file = req.file;

  if (course.code==='NMBC-TONGUES') {
    if (req.body?.practice_confirmed !== '1') {
      if (file) fs.rmSync(file.path,{force:true});
      return res.status(400).json({error:'請先勾選確認已完成方言禱告操練。'});
    }
    contentText = ['☑ 連續一個月每天操練方言禱告一小時',contentText].filter(Boolean).join('\n');
  }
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
  const courseProgress = evaluateCourseCredit(req.user.id, courseId, { persist: true });

  // Asynchronously mirror student submission to configured Google Shared Drive folder
  if (getAssignmentsDriveFolderId()) {
    syncSubmissionToDrive(submission.id).catch(() => {});
  }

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

  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  if (!/\.(pdf|gif|jpe?g|png|webp|txt)$/i.test(fullPath)) return res.download(fullPath,sub.file_name || sub.file_path);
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
      live_lesson_count: progress?.liveLessonCount ?? 0,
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
  const creditResult = evaluateCourseCredit(sub.user_id, sub.course_id, { persist: true });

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

// POST /api/assignments/:id/sync-drive — admin manually uploads/retries syncing a submission to Google Shared Drive
router.post('/:id/sync-drive', requireAuth, requireAdmin, async (req, res) => {
  const subId = Number(req.params.id);
  const sub = db.prepare('SELECT id FROM assignment_submissions WHERE id = ?').get(subId);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });

  const result = await syncSubmissionToDrive(subId);
  const updated = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(subId);
  if (!result?.ok) {
    return res.status(400).json({
      ok: false,
      error: result?.error || result?.reason || '上傳 Google 雲端失敗',
      submission: updated,
    });
  }
  res.json({ ok: true, submission: updated, drive: result });
});

// DELETE /api/assignments/:id — admin permanently deletes an assignment submission & cleans up files/credits
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const subId = Number(req.params.id);
  const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(subId);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });

  db.prepare('DELETE FROM assignment_submissions WHERE id = ?').run(subId);

  // Clean up local disk attachment if present
  if (sub.file_path) {
    try {
      const fullPath = path.join(UPLOAD_DIR, path.basename(sub.file_path));
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // ignore fs cleanup error
    }
  }

  // Best-effort trash mirrored cloud copy in Google Drive if present
  if (sub.gdrive_file_id) {
    trashDriveFile(sub.gdrive_file_id).catch(() => {});
  }

  // If this deleted submission was APPROVED and no other APPROVED submission remains, revert AWARDED course credit when assignment is required
  if (sub.status === 'APPROVED') {
    const remainingApproved = db
      .prepare("SELECT id FROM assignment_submissions WHERE course_id = ? AND user_id = ? AND status = 'APPROVED' LIMIT 1")
      .get(sub.course_id, sub.user_id);
    if (!remainingApproved) {
      const course = db.prepare('SELECT assignment_required FROM courses WHERE id = ?').get(sub.course_id);
      const stuLevel = db
        .prepare('SELECT al.require_assignment_pass FROM users u LEFT JOIN academic_levels al ON u.academic_level_id = al.id WHERE u.id = ?')
        .get(sub.user_id);
      const reqAssign = Boolean(course?.assignment_required) && (stuLevel ? Boolean(stuLevel.require_assignment_pass) : true);
      if (reqAssign) {
        db.prepare(`
          UPDATE course_credits
          SET status = 'IN_PROGRESS', credits_earned = 0, awarded_at = '', updated_at = datetime('now')
          WHERE user_id = ? AND course_id = ? AND status = 'AWARDED'
        `).run(sub.user_id, sub.course_id);
      }
    }
  }

  const creditResult = evaluateCourseCredit(sub.user_id, sub.course_id, { persist: true });
  res.json({ ok: true, deletedId: subId, creditResult });
});

export default router;
