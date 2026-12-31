import { studyFocus } from '../studyFocus.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db } from '../db.js';
import { getLoginSettings, requireAdmin, requireAuth } from '../auth.js';
import { evaluateCourseCredit, safeParseJson } from '../creditEngine.js';
import { buildDriveEmbedUrl, extractGoogleDriveFileId, fetchDriveFileMetadata } from '../gdrive.js';
import { getHlsStatus, hlsBusy } from '../hlsEngine.js';
import { notifyCourseOpened } from '../mailer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.LMS_STORAGE_DIR ? path.resolve(process.env.LMS_STORAGE_DIR) : '';
const MATERIALS_DIR = STORAGE_ROOT
  ? path.join(STORAGE_ROOT, 'uploads', 'materials')
  : path.join(__dirname, '..', 'uploads', 'materials');
const COVERS_DIR = STORAGE_ROOT
  ? path.join(STORAGE_ROOT, 'uploads', 'covers')
  : path.join(__dirname, '..', 'uploads', 'covers');
fs.mkdirSync(MATERIALS_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });

const ALLOWED_COVER_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);
const ALLOWED_COVER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const COVER_CONTENT_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const materialStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MATERIALS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 14);
    const unique = `mat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    cb(null, unique);
  },
});

const uploadMaterial = multer({
  storage: materialStorage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB max per handout/material
});

const coverStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, COVERS_DIR),
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_COVER_EXTS.has(rawExt) ? rawExt : ALLOWED_COVER_MIMES.get(file.mimetype) || '.jpg';
    const cid = Number(req.params.id) || 0;
    const unique = `cover-${cid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    cb(null, unique);
  },
});

const uploadCover = multer({
  storage: coverStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max per course cover image
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_COVER_MIMES.has(file.mimetype) || (ext && !ALLOWED_COVER_EXTS.has(ext))) {
      const err = new Error('僅支援上傳 JPG、PNG、WebP 或 GIF 格式的課程圖片。');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

function hasValidImageMagicBytes(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const n = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (n < 6) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      n >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return true;
    }
    // GIF: GIF87a or GIF89a
    const head6 = buf.subarray(0, 6).toString('ascii');
    if (head6 === 'GIF87a' || head6 === 'GIF89a') return true;
    // WEBP: RIFF....WEBP
    if (n >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeCoverImageUrl(raw, fallback = '/covers/cover-1.svg') {
  const val = String(raw || '').trim();
  if (/^\/covers\/cover-[1-3]\.svg$/.test(val)) return val;
  if (/^\/api\/courses\/covers\/cover-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/.test(val)) return val;
  return fallback;
}

function cleanupUnusedCoverFile(coverUrl, excludeCourseId = 0) {
  const val = String(coverUrl || '').trim();
  if (!val.startsWith('/api/courses/covers/')) return;
  const filename = path.basename(val);
  if (!/^cover-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/.test(filename)) return;
  const ref = db
    .prepare('SELECT id FROM courses WHERE cover_image = ? AND id != ? LIMIT 1')
    .get(val, Number(excludeCourseId) || 0);
  if (ref) return;
  const absPath = path.join(COVERS_DIR, filename);
  try {
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
  } catch {
    // ignore cleanup failures
  }
}

const router = express.Router();

function parseAllowedCodes(raw) {
  if (Array.isArray(raw)) return raw.map((c) => String(c).toUpperCase());
  const parsed = safeParseJson(raw, ['AUD', 'BACH', 'MAST', 'DOC']);
  return Array.isArray(parsed) ? parsed : ['AUD', 'BACH', 'MAST', 'DOC'];
}

// GET /api/courses — Course Hall & Student Courses with enrollment status & level eligibility
router.get('/', requireAuth, (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const loginCfg = getLoginSettings();
  const courseHallEnabled = loginCfg.courseHallEnabled !== false;
  const rows = isAdmin
    ? db
        .prepare(`
          SELECT c.*,
            al.code AS target_level_code,
            al.name_zh_tw AS target_level_name_zh_tw,
            al.name_zh_cn AS target_level_name_zh_cn,
            al.name_en AS target_level_name_en,
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND (l.gdrive_file_id != '' OR l.video_source_type != 'none')) AS video_lesson_count,
            (SELECT COUNT(*) FROM course_materials m WHERE m.course_id = c.id) AS material_count,
            (SELECT COUNT(*) FROM course_enrollments e WHERE e.course_id = c.id AND e.status = 'ENROLLED') AS enrolled_count,
            (SELECT COUNT(*) FROM course_enrollments e WHERE e.course_id = c.id AND e.status = 'PENDING') AS pending_count
          FROM courses c
          LEFT JOIN academic_levels al ON c.target_level_id = al.id
          ORDER BY CASE WHEN c.code = 'COR-101' THEN 0 ELSE 1 END, c.id ASC
        `)
        .all()
    : db
        .prepare(`
          SELECT c.*,
            al.code AS target_level_code,
            al.name_zh_tw AS target_level_name_zh_tw,
            al.name_zh_cn AS target_level_name_zh_cn,
            al.name_en AS target_level_name_en,
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND (l.gdrive_file_id != '' OR l.video_source_type != 'none')) AS video_lesson_count,
            (SELECT COUNT(*) FROM course_materials m WHERE m.course_id = c.id) AS material_count,
            (SELECT COUNT(*) FROM course_enrollments e WHERE e.course_id = c.id AND e.status = 'ENROLLED') AS enrolled_count,
            (SELECT COUNT(*) FROM course_enrollments e WHERE e.course_id = c.id AND e.status = 'PENDING') AS pending_count
          FROM courses c
          LEFT JOIN academic_levels al ON c.target_level_id = al.id
          WHERE c.is_published = 1 OR EXISTS (SELECT 1 FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.user_id = ? AND ce.status = 'ENROLLED')
          ORDER BY CASE WHEN c.code = 'COR-101' THEN 0 ELSE 1 END, c.id ASC
        `)
        .all(req.user.id);

  const enrollmentMap = new Map();
  const bachelorSet = new Set();
  if (req.user.role === 'student') {
    const enrollRows = db.prepare('SELECT * FROM course_enrollments WHERE user_id = ?').all(req.user.id);
    for (const e of enrollRows) enrollmentMap.set(e.course_id, e);
    const bachRows = db.prepare('SELECT course_id FROM student_bachelor_courses WHERE user_id = ?').all(req.user.id);
    for (const b of bachRows) bachelorSet.add(b.course_id);
  }

  const enriched = rows.map((course) => {
    const allowedCodes = parseAllowedCodes(course.allowed_level_codes);
    const enrollmentRow = enrollmentMap.get(course.id);
    const enrollment = enrollmentRow
      ? {
          id: enrollmentRow.id,
          status: enrollmentRow.status,
          source: enrollmentRow.source,
          apply_reason: enrollmentRow.apply_reason || '',
          review_note: enrollmentRow.review_note || '',
          requested_at: enrollmentRow.requested_at,
          reviewed_at: enrollmentRow.reviewed_at,
        }
      : { status: 'NOT_ENROLLED', source: '', apply_reason: '', review_note: '' };

    const eligibleByLevel =
      isAdmin || !req.user.level_code || allowedCodes.includes(String(req.user.level_code).toUpperCase());
    const bachelorCompleted = bachelorSet.has(course.id);
    const canEnter = isAdmin || enrollment.status === 'ENROLLED';
    const progress = req.user.role === 'student' && canEnter ? evaluateCourseCredit(req.user.id, course.id) : null;

    return {
      ...course,
      allowed_level_codes: allowedCodes,
      allow_self_apply: Boolean(course.allow_self_apply),
      assignment_required: Boolean(course.assignment_required),
      is_published: Boolean(course.is_published),
      enrollment,
      bachelor_completed: bachelorCompleted,
      eligible_by_level: eligibleByLevel,
      can_enter: canEnter,
      progress,
    };
  });

  const focus = req.user.role === 'student' ? studyFocus(db, req.user.id, enriched) : null;
  res.json({ courses: enriched, courseHallEnabled, focus });
});

// GET /api/courses/covers/:filename — serve uploaded course cover images with strict path/type checks
router.get('/covers/:filename', (req, res) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!/^cover-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/.test(filename)) {
    return res.status(400).json({ error: 'Invalid cover image filename' });
  }
  const absPath = path.join(COVERS_DIR, filename);
  if (!fs.existsSync(absPath)) {
    return res.status(404).json({ error: 'Cover image not found' });
  }
  const ext = path.extname(filename).toLowerCase();
  res.setHeader('Content-Type', COVER_CONTENT_TYPES[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(absPath);
});

// GET /api/courses/:id — course detail; enforces ENROLLED status for students
router.get('/:id', requireAuth, (req, res) => {
  const courseId = Number(req.params.id);
  const course = db
    .prepare(`
      SELECT c.*,
        al.code AS target_level_code,
        al.name_zh_tw AS target_level_name_zh_tw,
        al.name_zh_cn AS target_level_name_zh_cn,
        al.name_en AS target_level_name_en
      FROM courses c
      LEFT JOIN academic_levels al ON c.target_level_id = al.id
      WHERE c.id = ?
    `)
    .get(courseId);

  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const allowedCodes = parseAllowedCodes(course.allowed_level_codes);
  const enrollmentRow =
    req.user.role === 'student'
      ? db.prepare('SELECT * FROM course_enrollments WHERE course_id = ? AND user_id = ?').get(courseId, req.user.id)
      : null;

  const isEnrolled = req.user.role === 'admin' || enrollmentRow?.status === 'ENROLLED';
  if (!course.is_published && !isEnrolled) {
    return res.status(404).json({ error: '此課程目前已從課程大廳下架關閉。' });
  }
  const lessons = db
    .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
    .all(courseId);

  if (!isEnrolled) {
    return res.json({
      course: {
        ...course,
        allowed_level_codes: allowedCodes,
        allow_self_apply: Boolean(course.allow_self_apply),
        assignment_required: Boolean(course.assignment_required),
        is_published: Boolean(course.is_published),
      },
      accessDenied: true,
      enrollment: enrollmentRow || { status: 'NOT_ENROLLED' },
      lessons: lessons.map((l) => ({
        id: l.id,
        sort_order: l.sort_order,
        title_zh_tw: l.title_zh_tw,
        title_zh_cn: l.title_zh_cn,
        title_en: l.title_en,
        duration_seconds: l.duration_seconds,
      })),
      progress: null,
      submissions: [],
    });
  }

  const progress = evaluateCourseCredit(req.user.id, courseId);
  const progressByLesson = new Map((progress?.lessons || []).map((l) => [l.lessonId, l]));

  const enrichedLessons = lessons.map((l) => {
    const lp = progressByLesson.get(l.id) || {
      lessonId: l.id,
      lessonPct: 0,
      uniqueWatchedSeconds: 0,
      totalWatchSeconds: 0,
      readingSeconds: 0,
      maxReachedPosition: 0,
      lastPosition: 0,
      watchedSegments: [],
      isCompleted: false,
    };
    const hls = getHlsStatus(l.id);
    return {
      ...l,
      gdrive_embed_url: l.gdrive_file_id ? buildDriveEmbedUrl(l.gdrive_file_id) : '',
      hls: {
        ready: hls.ready,
        encrypted: hls.encrypted,
        segmentCount: hls.segmentCount,
        totalBytes: hls.totalBytes,
        status: hls.ready ? 'ready' : l.hls_status || 'none',
        error: l.hls_error || '',
      },
      stream_url:
        l.video_source_type === 'gdrive_api' || l.video_source_type === 'demo_local'
          ? `/api/videos/lesson/${l.id}/stream`
          : l.video_url || '',
      progress: lp,
    };
  });

  const submissions = db
    .prepare(`
      SELECT s.*, g.full_name AS grader_name
      FROM assignment_submissions s
      LEFT JOIN users g ON s.graded_by = g.id
      WHERE s.course_id = ? AND s.user_id = ?
      ORDER BY s.version DESC, s.id DESC
    `)
    .all(courseId, req.user.id);

  const materials = db
    .prepare(`
      SELECT id, course_id, category, title, description, file_name, file_size, external_url, created_at
      FROM course_materials
      WHERE course_id = ?
      ORDER BY id ASC
    `)
    .all(courseId);

  res.json({
    course: {
      ...course,
      allowed_level_codes: allowedCodes,
      allow_self_apply: Boolean(course.allow_self_apply),
      assignment_required: Boolean(course.assignment_required),
      is_published: Boolean(course.is_published),
    },
    accessDenied: false,
    enrollment: enrollmentRow || { status: 'ENROLLED' },
    lessons: enrichedLessons,
    materials,
    progress,
    submissions,
  });
});

// POST /api/courses/:id/apply — student requests enrollment from Course Hall
router.post('/:id/apply', requireAuth, (req, res) => {
  if (req.user.role !== 'student') {
    return res.status(400).json({ error: 'Only student accounts can submit course applications.' });
  }
  if (getLoginSettings().courseHallEnabled === false) {
    return res.status(403).json({ error: '教務處目前已關閉課程大廳選課，請靜候下次選課開放通知。' });
  }
  const courseId = Number(req.params.id);
  const course = db.prepare('SELECT * FROM courses WHERE id = ? AND is_published = 1').get(courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  if (!course.allow_self_apply) {
    return res.status(403).json({ error: '本課程目前僅限教務處直接指派修課，未開放線上申請選課。' });
  }

  const allowedCodes = parseAllowedCodes(course.allowed_level_codes);
  if (req.user.level_code && !allowedCodes.includes(String(req.user.level_code).toUpperCase())) {
    return res.status(403).json({
      error: `您的學籍（${req.user.level_name_zh_tw || req.user.level_code}）不在此課程開放對象內，如需特批選修請聯繫教務處。`,
    });
  }

  const alreadyInBachelor = db
    .prepare('SELECT id FROM student_bachelor_courses WHERE user_id = ? AND course_id = ?')
    .get(req.user.id, courseId);
  if (alreadyInBachelor) {
    return res.status(403).json({
      error: '您於學士階段已修過本課程，碩士階段系統已自動排除重複選課。',
    });
  }

  const existing = db
    .prepare('SELECT * FROM course_enrollments WHERE course_id = ? AND user_id = ?')
    .get(courseId, req.user.id);

  if (existing && existing.status === 'ENROLLED') {
    return res.status(400).json({ error: '您已具備本課程修課資格。' });
  }

  const reason = String(req.body?.apply_reason || '').trim();
  if (existing) {
    db.prepare(`
      UPDATE course_enrollments
      SET status = 'PENDING', source = 'student_apply', apply_reason = ?, review_note = '',
          requested_at = datetime('now'), reviewed_at = ''
      WHERE id = ?
    `).run(reason, existing.id);
  } else {
    db.prepare(`
      INSERT INTO course_enrollments (course_id, user_id, status, source, apply_reason)
      VALUES (?, ?, 'PENDING', 'student_apply', ?)
    `).run(courseId, req.user.id, reason);
  }

  const updated = db
    .prepare('SELECT * FROM course_enrollments WHERE course_id = ? AND user_id = ?')
    .get(courseId, req.user.id);
  res.status(201).json({ enrollment: updated });
});

// DELETE /api/courses/:id/apply — student withdraws PENDING application
router.delete('/:id/apply', requireAuth, (req, res) => {
  const courseId = Number(req.params.id);
  db.prepare("DELETE FROM course_enrollments WHERE course_id = ? AND user_id = ? AND status = 'PENDING'").run(
    courseId,
    req.user.id
  );
  res.json({ ok: true });
});

// POST /api/courses — admin create course with access control settings
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.title_zh_tw) {
    return res.status(400).json({ error: 'Course code and title are required.' });
  }
  const allowedCodes = parseAllowedCodes(b.allowed_level_codes);
  try {
    const info = db
      .prepare(`
        INSERT INTO courses (
          code, title_zh_tw, title_zh_cn, title_en,
          description_zh_tw, description_zh_cn, description_en,
          instructor_name, category, credits, target_level_id, allowed_level_codes, allow_self_apply, cover_image,
          required_watch_percent, assignment_required, assignment_title,
          assignment_prompt, assignment_due_at, is_published
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(b.code).trim().toUpperCase(),
        String(b.title_zh_tw).trim(),
        String(b.title_zh_cn || b.title_zh_tw).trim(),
        String(b.title_en || b.title_zh_tw).trim(),
        String(b.description_zh_tw || '').trim(),
        String(b.description_zh_cn || b.description_zh_tw || '').trim(),
        String(b.description_en || b.description_zh_tw || '').trim(),
        String(b.instructor_name || 'NMBC 講師團').trim(),
        String(b.category || '聖經研究').trim(),
        Number(b.credits) || 2.0,
        b.target_level_id ? Number(b.target_level_id) : null,
        JSON.stringify(allowedCodes),
        b.allow_self_apply === false ? 0 : 1,
        normalizeCoverImageUrl(b.cover_image, '/covers/cover-1.svg'),
        Math.max(10, Math.min(100, Number(b.required_watch_percent) || 80)),
        b.assignment_required === false ? 0 : 1,
        String(b.assignment_title || '').trim(),
        String(b.assignment_prompt || '').trim(),
        String(b.assignment_due_at || '').trim(),
        b.is_published === false ? 0 : 1
      );
    const createdCourseId = Number(info.lastInsertRowid);
    let enrolledCount = 0;
    const enrolledIds = [];
    if (Array.isArray(b.initial_student_ids) && b.initial_student_ids.length > 0) {
      const uniqueIds = [...new Set(b.initial_student_ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
      const nowIso = new Date().toISOString();
      const checkStudent = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'");
      const upsertEnroll = db.prepare(`
        INSERT INTO course_enrollments (course_id, user_id, status, source, review_note, reviewed_by, reviewed_at)
        VALUES (?, ?, 'ENROLLED', 'admin_assigned', ?, ?, ?)
        ON CONFLICT(course_id, user_id) DO UPDATE SET
          status = 'ENROLLED',
          source = 'admin_assigned',
          review_note = excluded.review_note,
          reviewed_by = excluded.reviewed_by,
          reviewed_at = excluded.reviewed_at
      `);
      for (const uid of uniqueIds) {
        if (!checkStudent.get(uid)) continue;
        upsertEnroll.run(createdCourseId, uid, '建立課程時教務處指派修課', req.user.id, nowIso);
        enrolledIds.push(uid);
        enrolledCount += 1;
      }
    }
    if (enrolledIds.length > 0) {
      notifyCourseOpened(enrolledIds, createdCourseId);
    }
    const created = db.prepare('SELECT * FROM courses WHERE id = ?').get(createdCourseId);
    res.status(201).json({ course: { ...created, allowed_level_codes: allowedCodes }, enrolledCount });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PATCH /api/courses/:id — admin update course & access controls
router.patch('/:id', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!existing) return res.status(404).json({ error: 'Course not found' });

  const b = req.body || {};
  const nextAllowed =
    b.allowed_level_codes !== undefined
      ? JSON.stringify(parseAllowedCodes(b.allowed_level_codes))
      : existing.allowed_level_codes;
  const nextCover =
    b.cover_image !== undefined
      ? normalizeCoverImageUrl(b.cover_image, existing.cover_image || '/covers/cover-1.svg')
      : existing.cover_image;

  try {
    db.prepare(`
      UPDATE courses SET
        code = ?, title_zh_tw = ?, title_zh_cn = ?, title_en = ?,
        description_zh_tw = ?, description_zh_cn = ?, description_en = ?,
        instructor_name = ?, category = ?, credits = ?, target_level_id = ?,
        allowed_level_codes = ?, allow_self_apply = ?, cover_image = ?,
        required_watch_percent = ?, assignment_required = ?, assignment_title = ?,
        assignment_prompt = ?, assignment_due_at = ?, is_published = ?
      WHERE id = ?
    `).run(
      b.code !== undefined ? String(b.code).trim().toUpperCase() || existing.code : existing.code,
      b.title_zh_tw !== undefined ? String(b.title_zh_tw).trim() || existing.title_zh_tw : existing.title_zh_tw,
      b.title_zh_cn !== undefined ? String(b.title_zh_cn).trim() || existing.title_zh_cn : existing.title_zh_cn,
      b.title_en !== undefined ? String(b.title_en).trim() || existing.title_en : existing.title_en,
      b.description_zh_tw ?? existing.description_zh_tw,
      b.description_zh_cn ?? existing.description_zh_cn,
      b.description_en ?? existing.description_en,
      b.instructor_name !== undefined ? String(b.instructor_name).trim() || existing.instructor_name : existing.instructor_name,
      b.category !== undefined ? String(b.category).trim() || existing.category : existing.category,
      b.credits !== undefined ? Math.max(0, Number(b.credits)) : existing.credits,
      b.target_level_id !== undefined ? (b.target_level_id ? Number(b.target_level_id) : null) : existing.target_level_id,
      nextAllowed,
      b.allow_self_apply !== undefined ? (b.allow_self_apply ? 1 : 0) : existing.allow_self_apply,
      nextCover,
      b.required_watch_percent !== undefined ? Number(b.required_watch_percent) : existing.required_watch_percent,
      b.assignment_required !== undefined ? (b.assignment_required ? 1 : 0) : existing.assignment_required,
      b.assignment_title ?? existing.assignment_title,
      b.assignment_prompt ?? existing.assignment_prompt,
      b.assignment_due_at ?? existing.assignment_due_at,
      b.is_published !== undefined ? (b.is_published ? 1 : 0) : existing.is_published,
      courseId
    );
  } catch (err) {
    return res.status(400).json({
      error: err.message?.includes('UNIQUE') ? '此課程編號已被其他課程使用，請更換其他編號。' : err.message,
    });
  }

  if (existing.cover_image && existing.cover_image !== nextCover) {
    cleanupUnusedCoverFile(existing.cover_image, courseId);
  }

  const updated = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  res.json({
    course: {
      ...updated,
      allowed_level_codes: parseAllowedCodes(updated.allowed_level_codes),
      allow_self_apply: Boolean(updated.allow_self_apply),
      is_published: Boolean(updated.is_published),
    },
  });
});

// POST /api/courses/:id/cover — admin uploads custom course cover image
router.post('/:id/cover', requireAuth, requireAdmin, uploadCover.single('cover'), (req, res) => {
  const courseId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  const file = req.file;
  if (!existing) {
    if (file?.path) {
      try { fs.unlinkSync(file.path); } catch {}
    }
    return res.status(404).json({ error: '找不到此課程。' });
  }
  if (!file) {
    return res.status(400).json({ error: '請選擇要上傳的課程圖片（JPG、PNG、WebP 或 GIF，最大 5MB）。' });
  }
  if (!hasValidImageMagicBytes(file.path)) {
    try { fs.unlinkSync(file.path); } catch {}
    return res.status(400).json({ error: '檔案內容不是有效的 JPG、PNG、WebP 或 GIF 圖片。' });
  }

  const coverUrl = `/api/courses/covers/${file.filename}`;
  db.prepare('UPDATE courses SET cover_image = ? WHERE id = ?').run(coverUrl, courseId);
  if (existing.cover_image && existing.cover_image !== coverUrl) {
    cleanupUnusedCoverFile(existing.cover_image, courseId);
  }

  const updated = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  res.status(201).json({
    ok: true,
    cover_image: coverUrl,
    course: {
      ...updated,
      allowed_level_codes: parseAllowedCodes(updated.allowed_level_codes),
      allow_self_apply: Boolean(updated.allow_self_apply),
      is_published: Boolean(updated.is_published),
    },
  });
});

// DELETE /api/courses/:id/cover — admin resets course cover back to default SVG
router.delete('/:id/cover', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!existing) return res.status(404).json({ error: '找不到此課程。' });

  const defaultCover = '/covers/cover-1.svg';
  db.prepare('UPDATE courses SET cover_image = ? WHERE id = ?').run(defaultCover, courseId);
  if (existing.cover_image && existing.cover_image !== defaultCover) {
    cleanupUnusedCoverFile(existing.cover_image, courseId);
  }

  const updated = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  res.json({
    ok: true,
    cover_image: defaultCover,
    course: {
      ...updated,
      allowed_level_codes: parseAllowedCodes(updated.allowed_level_codes),
      allow_self_apply: Boolean(updated.allow_self_apply),
      is_published: Boolean(updated.is_published),
    },
  });
});

// POST /api/courses/:id/lessons — admin add lesson
router.post('/:id/lessons', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.id);
  const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  const b = req.body || {};
  if (!b.title_zh_tw) return res.status(400).json({ error: 'Lesson title is required' });

  const sourceType = b.video_source_type || 'gdrive_embed';
  const rawDrive = b.gdrive_file_id || b.gdrive_url || '';
  const extractedId = extractGoogleDriveFileId(rawDrive);
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE course_id = ?').get(courseId).m;

  const info = db
    .prepare(`
      INSERT INTO lessons (
        course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
        video_source_type, gdrive_file_id, video_url, duration_seconds,
        reading_content, required_reading_seconds
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      courseId,
      Number(b.sort_order) || maxSort + 1,
      String(b.title_zh_tw).trim(),
      String(b.title_zh_cn || b.title_zh_tw).trim(),
      String(b.title_en || b.title_zh_tw).trim(),
      sourceType,
      extractedId,
      String(b.video_url || '').trim(),
      Math.max(10, Number(b.duration_seconds) || 600),
      String(b.reading_content || '').trim(),
      Math.max(0, Number(b.required_reading_seconds) || 60)
    );

  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ lesson });
});

// PATCH /api/courses/:courseId/lessons/:lessonId — admin update lesson video source or Drive link
router.patch('/:courseId/lessons/:lessonId', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.courseId);
  const lessonId = Number(req.params.lessonId);
  const existing = db.prepare('SELECT * FROM lessons WHERE id = ? AND course_id = ?').get(lessonId, courseId);
  if (!existing) return res.status(404).json({ error: 'Lesson not found' });

  const b = req.body || {};
  const nextSource = b.video_source_type || existing.video_source_type;
  const rawDrive = b.gdrive_url ?? b.gdrive_file_id;
  const nextDriveId = rawDrive !== undefined ? extractGoogleDriveFileId(rawDrive) : existing.gdrive_file_id;

  if (hlsBusy(lessonId)) return res.status(409).json({ error: '影片處理中，請稍後再修改。' });
  if ((nextDriveId !== existing.gdrive_file_id || nextSource !== existing.video_source_type ||
       (b.video_url ?? existing.video_url) !== existing.video_url) && getHlsStatus(lessonId).ready) {
    return res.status(409).json({ error: '請先切回原片，避免新來源播放到舊 HLS。' });
  }

  db.prepare(`
    UPDATE lessons
    SET title_zh_tw = ?, title_zh_cn = ?, title_en = ?,
        video_source_type = ?, gdrive_file_id = ?, video_url = ?, duration_seconds = ?
    WHERE id = ? AND course_id = ?
  `).run(
    b.title_zh_tw ?? existing.title_zh_tw,
    b.title_zh_cn ?? existing.title_zh_cn,
    b.title_en ?? existing.title_en,
    nextSource,
    nextDriveId,
    b.video_url ?? existing.video_url,
    b.duration_seconds !== undefined ? Math.max(10, Number(b.duration_seconds) || existing.duration_seconds) : existing.duration_seconds,
    lessonId,
    courseId
  );

  const updated = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
  res.json({ lesson: updated });
});

// DELETE /api/courses/:courseId/lessons/:lessonId
router.delete('/:courseId/lessons/:lessonId', requireAuth, requireAdmin, (req, res) => {
  if (hlsBusy(Number(req.params.lessonId))) return res.status(409).json({ error: '影片處理中，請稍後再刪除。' });
  db.prepare('DELETE FROM lessons WHERE id = ? AND course_id = ?').run(Number(req.params.lessonId), Number(req.params.courseId));
  res.json({ ok: true });
});

// POST /api/courses/parse-gdrive
router.post('/parse-gdrive', requireAuth, requireAdmin, async (req, res) => {
  const { urlOrId } = req.body || {};
  const fileId = extractGoogleDriveFileId(urlOrId || '');
  if (!fileId) {
    return res.status(400).json({ error: '無法解析有效的 Google Drive 檔案連結或 File ID' });
  }
  try {
    const meta = await fetchDriveFileMetadata(fileId);
    res.json({ fileId, meta });
  } catch (err) {
    res.json({
      fileId,
      meta: {
        id: fileId,
        mode: 'embed_ready',
        embedUrl: buildDriveEmbedUrl(fileId),
        note: `Drive API metadata lookup warning: ${err.message}`,
      },
    });
  }
});

// GET /api/courses/:courseId/materials — list lecture handouts & supplementary materials
router.get('/:courseId/materials', requireAuth, (req, res) => {
  const courseId = Number(req.params.courseId);
  if (req.user.role === 'student') {
    const en = db
      .prepare("SELECT id FROM course_enrollments WHERE course_id = ? AND user_id = ? AND status = 'ENROLLED'")
      .get(courseId, req.user.id);
    if (!en) return res.status(403).json({ error: '尚未取得本課程修課權限。' });
  }
  const materials = db
    .prepare(`
      SELECT id, course_id, category, title, description, file_name, file_size, external_url, created_at
      FROM course_materials
      WHERE course_id = ?
      ORDER BY id ASC
    `)
    .all(courseId);
  res.json({ materials });
});

// POST /api/courses/:courseId/materials — admin uploads handout file and/or adds supplementary link
router.post('/:courseId/materials', requireAuth, requireAdmin, uploadMaterial.single('file'), (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId);
  if (!course) return res.status(404).json({ error: '找不到此課程。' });

  const b = req.body || {};
  const category = ['handout', 'supplement', 'link'].includes(b.category) ? b.category : 'handout';
  const title = String(b.title || '').trim();
  const description = String(b.description || '').trim();
  const externalUrl = String(b.external_url || '').trim();
  const file = req.file;

  if (!title) {
    if (file?.path) { try { fs.unlinkSync(file.path); } catch {} }
    return res.status(400).json({ error: '請填寫講義或補充資料標題。' });
  }
  if (!file && !externalUrl) {
    return res.status(400).json({ error: '請上傳檔案或填寫外部／Google Drive 連結（至少擇一）。' });
  }
  if (externalUrl) {
    try {
      const parsed = new URL(externalUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('bad protocol');
      }
    } catch {
      if (file?.path) { try { fs.unlinkSync(file.path); } catch {} }
      return res.status(400).json({ error: '外部連結僅支援 http:// 或 https:// 網址。' });
    }
  }

  // Normalize original UTF-8 filename from multipart upload
  let originalName = '';
  if (file?.originalname) {
    try {
      originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    } catch {
      originalName = file.originalname;
    }
  }

  const info = db
    .prepare(`
      INSERT INTO course_materials (course_id, category, title, description, file_name, file_path, file_size, external_url, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      courseId,
      category,
      title,
      description,
      originalName,
      file ? file.filename : '',
      file ? Number(file.size || 0) : 0,
      externalUrl,
      req.user.id
    );

  const created = db
    .prepare('SELECT id, course_id, category, title, description, file_name, file_size, external_url, created_at FROM course_materials WHERE id = ?')
    .get(info.lastInsertRowid);
  res.status(201).json({ material: created });
});

// GET /api/courses/:courseId/materials/:materialId/download — authorized file download
router.get('/:courseId/materials/:materialId/download', requireAuth, (req, res) => {
  const courseId = Number(req.params.courseId);
  const materialId = Number(req.params.materialId);
  if (req.user.role === 'student') {
    const en = db
      .prepare("SELECT id FROM course_enrollments WHERE course_id = ? AND user_id = ? AND status = 'ENROLLED'")
      .get(courseId, req.user.id);
    if (!en) return res.status(403).json({ error: '尚未取得本課程修課權限。' });
  }
  const mat = db
    .prepare('SELECT * FROM course_materials WHERE id = ? AND course_id = ?')
    .get(materialId, courseId);
  if (!mat || !mat.file_path) return res.status(404).json({ error: '找不到可下載的講義檔案。' });

  const absPath = path.join(MATERIALS_DIR, path.basename(mat.file_path));
  if (!fs.existsSync(absPath)) return res.status(404).json({ error: '講義檔案不存在於伺服器磁碟。' });

  const dlName = mat.file_name || path.basename(absPath);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(dlName)}`);
  res.sendFile(absPath);
});

// DELETE /api/courses/:courseId/materials/:materialId — admin removes material & disk file
router.delete('/:courseId/materials/:materialId', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.courseId);
  const materialId = Number(req.params.materialId);
  const mat = db
    .prepare('SELECT * FROM course_materials WHERE id = ? AND course_id = ?')
    .get(materialId, courseId);
  if (!mat) return res.status(404).json({ error: '找不到此筆資料。' });
  if (mat.file_path) {
    const absPath = path.join(MATERIALS_DIR, path.basename(mat.file_path));
    try { if (fs.existsSync(absPath)) fs.unlinkSync(absPath); } catch {}
  }
  db.prepare('DELETE FROM course_materials WHERE id = ? AND course_id = ?').run(materialId, courseId);
  res.json({ ok: true });
});

export default router;
