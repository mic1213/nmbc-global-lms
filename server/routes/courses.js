import express from 'express';
import { db } from '../db.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { evaluateCourseCredit } from '../creditEngine.js';
import { buildDriveEmbedUrl, extractGoogleDriveFileId, fetchDriveFileMetadata } from '../gdrive.js';
import { getHlsStatus } from '../hlsEngine.js';

const router = express.Router();

// GET /api/courses — list courses with per-student live progress & credit state
router.get('/', requireAuth, (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const rows = db
    .prepare(`
      SELECT c.*,
        al.code AS target_level_code,
        al.name_zh_tw AS target_level_name_zh_tw,
        al.name_zh_cn AS target_level_name_zh_cn,
        al.name_en AS target_level_name_en,
        (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count
      FROM courses c
      LEFT JOIN academic_levels al ON c.target_level_id = al.id
      ${isAdmin ? '' : 'WHERE c.is_published = 1'}
      ORDER BY CASE WHEN c.code = 'COR-101' THEN 0 ELSE 1 END, c.id ASC
    `)
    .all();

  const enriched = rows.map((course) => {
    const progress = req.user.role === 'student' ? evaluateCourseCredit(req.user.id, course.id) : null;
    return {
      ...course,
      assignment_required: Boolean(course.assignment_required),
      is_published: Boolean(course.is_published),
      progress,
    };
  });

  res.json({ courses: enriched });
});

// GET /api/courses/:id — full course detail + lessons + student progress + latest submissions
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

  if (!course || (!course.is_published && req.user.role !== 'admin')) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const lessons = db
    .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
    .all(courseId);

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
        l.video_source_type === 'gdrive_api'
          ? `/api/videos/lesson/${l.id}/stream`
          : l.video_source_type === 'demo_local'
          ? l.video_url || '/api/videos/demo/lecture-1.mp4'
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

  res.json({
    course: {
      ...course,
      assignment_required: Boolean(course.assignment_required),
      is_published: Boolean(course.is_published),
    },
    lessons: enrichedLessons,
    progress,
    submissions,
  });
});

// POST /api/courses — admin create course
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.code || !b.title_zh_tw) {
    return res.status(400).json({ error: 'Course code and title are required.' });
  }
  try {
    const info = db
      .prepare(`
        INSERT INTO courses (
          code, title_zh_tw, title_zh_cn, title_en,
          description_zh_tw, description_zh_cn, description_en,
          instructor_name, credits, target_level_id, cover_image,
          required_watch_percent, assignment_required, assignment_title,
          assignment_prompt, assignment_due_at, is_published
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(b.code).trim().toUpperCase(),
        String(b.title_zh_tw).trim(),
        String(b.title_zh_cn || b.title_zh_tw).trim(),
        String(b.title_en || b.title_zh_tw).trim(),
        String(b.description_zh_tw || '').trim(),
        String(b.description_zh_cn || b.description_zh_tw || '').trim(),
        String(b.description_en || b.description_zh_tw || '').trim(),
        String(b.instructor_name || 'Faculty').trim(),
        Number(b.credits) || 2.0,
        b.target_level_id ? Number(b.target_level_id) : null,
        b.cover_image || '/covers/cover-1.svg',
        Math.max(10, Math.min(100, Number(b.required_watch_percent) || 80)),
        b.assignment_required === false ? 0 : 1,
        String(b.assignment_title || '').trim(),
        String(b.assignment_prompt || '').trim(),
        String(b.assignment_due_at || '').trim(),
        b.is_published === false ? 0 : 1
      );
    const created = db.prepare('SELECT * FROM courses WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ course: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PATCH /api/courses/:id — admin update course
router.patch('/:id', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!existing) return res.status(404).json({ error: 'Course not found' });

  const b = req.body || {};
  db.prepare(`
    UPDATE courses SET
      code = ?, title_zh_tw = ?, title_zh_cn = ?, title_en = ?,
      description_zh_tw = ?, description_zh_cn = ?, description_en = ?,
      instructor_name = ?, credits = ?, target_level_id = ?, cover_image = ?,
      required_watch_percent = ?, assignment_required = ?, assignment_title = ?,
      assignment_prompt = ?, assignment_due_at = ?, is_published = ?
    WHERE id = ?
  `).run(
    b.code ? String(b.code).trim().toUpperCase() : existing.code,
    b.title_zh_tw ?? existing.title_zh_tw,
    b.title_zh_cn ?? existing.title_zh_cn,
    b.title_en ?? existing.title_en,
    b.description_zh_tw ?? existing.description_zh_tw,
    b.description_zh_cn ?? existing.description_zh_cn,
    b.description_en ?? existing.description_en,
    b.instructor_name ?? existing.instructor_name,
    b.credits !== undefined ? Number(b.credits) : existing.credits,
    b.target_level_id !== undefined ? (b.target_level_id ? Number(b.target_level_id) : null) : existing.target_level_id,
    b.cover_image ?? existing.cover_image,
    b.required_watch_percent !== undefined ? Number(b.required_watch_percent) : existing.required_watch_percent,
    b.assignment_required !== undefined ? (b.assignment_required ? 1 : 0) : existing.assignment_required,
    b.assignment_title ?? existing.assignment_title,
    b.assignment_prompt ?? existing.assignment_prompt,
    b.assignment_due_at ?? existing.assignment_due_at,
    b.is_published !== undefined ? (b.is_published ? 1 : 0) : existing.is_published,
    courseId
  );

  const updated = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  res.json({ course: updated });
});

// POST /api/courses/:id/lessons — admin add lesson (auto-parses Google Drive link!)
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

// PATCH /api/courses/:courseId/lessons/:lessonId — admin update lesson video source or Google Drive link
router.patch('/:courseId/lessons/:lessonId', requireAuth, requireAdmin, (req, res) => {
  const courseId = Number(req.params.courseId);
  const lessonId = Number(req.params.lessonId);
  const existing = db.prepare('SELECT * FROM lessons WHERE id = ? AND course_id = ?').get(lessonId, courseId);
  if (!existing) return res.status(404).json({ error: 'Lesson not found' });

  const b = req.body || {};
  const nextSource = b.video_source_type || existing.video_source_type;
  const rawDrive = b.gdrive_url ?? b.gdrive_file_id;
  const nextDriveId = rawDrive !== undefined ? extractGoogleDriveFileId(rawDrive) : existing.gdrive_file_id;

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

// DELETE /api/courses/:courseId/lessons/:lessonId — admin delete lesson
router.delete('/:courseId/lessons/:lessonId', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM lessons WHERE id = ? AND course_id = ?').run(Number(req.params.lessonId), Number(req.params.courseId));
  res.json({ ok: true });
});

// POST /api/courses/parse-gdrive — helper for admin to paste any Drive link and inspect file ID & metadata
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

export default router;
