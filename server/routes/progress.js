import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { getHlsStatus } from '../hlsEngine.js';
import { isEnrolled, evaluateCourseCredit, evaluateGraduationStatus, mergeSegments, safeParseJson, sumSegments } from '../creditEngine.js';

const router = express.Router();

/**
 * POST /api/progress/video-heartbeat
 * Body: {
 *   lessonId: number,
 *   segmentStart: number,
 *   segmentEnd: number,
 *   currentPosition: number,
 *   durationSeconds?: number,
 *   elapsedWallSeconds?: number,
 *   playbackRate?: number,
 *   mode?: 'video' | 'embed_study'
 * }
 */
router.post('/video-heartbeat', requireAuth, (req, res) => {
  const {
    lessonId,
    segmentStart = 0,
    segmentEnd = 0,
    currentPosition = 0,
    durationSeconds,
    elapsedWallSeconds = 5,
    playbackRate = 1.0,
    mode = 'video',
  } = req.body || {};

  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(Number(lessonId));
  if (!lesson) {
    return res.status(404).json({ error: 'Lesson not found' });
  }

  if (!isEnrolled(req.user.id, lesson.course_id)) return res.status(403).json({ error: '尚未取得修課權限' });

  // Never let student heartbeats shorten or arbitrarily overwrite canonical lesson duration.
  // Only populate duration_seconds if it was previously unset (<= 0).
  const storedDuration = Number(lesson.duration_seconds) || 0;
  let effectiveDuration = storedDuration > 0 ? storedDuration : 60;
  if (storedDuration <= 0 && durationSeconds && Number(durationSeconds) >= 5 && lesson.video_source_type !== 'none') {
    effectiveDuration = Math.min(86400, Math.round(Number(durationSeconds)));
    db.prepare('UPDATE lessons SET duration_seconds = ? WHERE id = ?').run(effectiveDuration, lesson.id);
  }

  let row = db
    .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
    .get(req.user.id, lesson.id);

  if (!row) {
    db.prepare(`
      INSERT INTO lesson_progress (user_id, lesson_id, watched_segments, unique_watched_seconds, total_watch_seconds, max_reached_position, last_position, reading_seconds)
      VALUES (?, ?, '[]', 0, 0, 0, 0, 0)
    `).run(req.user.id, lesson.id);
    row = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
      .get(req.user.id, lesson.id);
  }

  const safeRate = Math.max(0.5, Math.min(2.0, Number(playbackRate) || 1.0));
  const safeWall = Math.max(0, Math.min(30, Number(elapsedWallSeconds) || 0));

  let segments = safeParseJson(row.watched_segments, []);
  let uniqueWatched = Number(row.unique_watched_seconds) || 0;
  let totalWatch = Number(row.total_watch_seconds) || 0;
  let maxReached = Number(row.max_reached_position) || 0;
  let lastPos = Math.max(0, Math.min(effectiveDuration, Number(currentPosition) || 0));
  let deltaAdded = 0;

  // Only allow embed_study timer mode for genuine gdrive_embed lessons without encrypted HLS
  const allowEmbedStudy =
    mode === 'embed_study' && lesson.video_source_type === 'gdrive_embed' && !getHlsStatus(lesson.id).ready;

  if (allowEmbedStudy) {
    // Active-focus study timer for Google Drive iframe embeds
    deltaAdded = Math.min(20, safeWall);
    totalWatch = Number((totalWatch + deltaAdded).toFixed(2));
    uniqueWatched = Math.min(effectiveDuration, Number((uniqueWatched + deltaAdded).toFixed(2)));
    maxReached = Math.max(maxReached, uniqueWatched);
    lastPos = uniqueWatched;
  } else {
    // Precision HTML5 video tracking with server-side anti-skip validation
    const rawStart = Math.max(0, Number(segmentStart) || 0);
    const rawEnd = Math.max(rawStart, Math.min(effectiveDuration, Number(segmentEnd) || 0));
    const segmentSpan = rawEnd - rawStart;

    // Server-side anti-cheat: reject impossible jumps exceeding playbackRate * wallTime + 3.5s grace
    const maxPlausibleSpan = Math.max(8, safeWall * safeRate + 3.5);
    // Also reject segments that jump far ahead of previously reached position (unless lesson already completed)
    const allowedAhead = row.is_completed ? effectiveDuration : maxReached + maxPlausibleSpan;

    if (segmentSpan > 0 && segmentSpan <= maxPlausibleSpan && rawEnd <= allowedAhead + 2) {
      segments = mergeSegments(segments, rawStart, rawEnd, effectiveDuration);
      uniqueWatched = sumSegments(segments);
      deltaAdded = Math.min(segmentSpan, safeWall > 0 ? safeWall : segmentSpan);
      totalWatch = Number((totalWatch + deltaAdded).toFixed(2));
      maxReached = Math.max(maxReached, rawEnd);
    }
  }

  // A rejected jump must not move the cross-device bookmark.
  if (!allowEmbedStudy) {
    lastPos = deltaAdded > 0 ? Math.min(lastPos, maxReached) : row.last_position;
  }
  db.prepare(`
    UPDATE lesson_progress
    SET watched_segments = ?,
        unique_watched_seconds = ?,
        total_watch_seconds = ?,
        max_reached_position = ?,
        last_position = ?,
        last_heartbeat_at = datetime('now'),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(JSON.stringify(segments), uniqueWatched, totalWatch, maxReached, lastPos, row.id);

  if (deltaAdded > 0) {
    db.prepare(`
      INSERT INTO study_logs (user_id, course_id, lesson_id, activity_type, delta_seconds)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.id, lesson.course_id, lesson.id, mode === 'embed_study' ? 'embed_study' : 'video', deltaAdded);
  }

  const courseProgress = evaluateCourseCredit(req.user.id, lesson.course_id, { persist: true });
  res.json({
    ok: true,
    lessonId: lesson.id,
    uniqueWatchedSeconds: uniqueWatched,
    totalWatchSeconds: totalWatch,
    maxReachedPosition: maxReached,
    lastPosition: lastPos,
    watchedSegments: segments,
    courseProgress,
  });
});

/**
 * POST /api/progress/reading-heartbeat
 * Records active reading time on course text materials and triggers credit re-evaluation.
 */
router.post('/reading-heartbeat', requireAuth, (req, res) => {
  const { lessonId, deltaSeconds = 10 } = req.body || {};
  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(Number(lessonId));
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

  if (!isEnrolled(req.user.id, lesson.course_id)) return res.status(403).json({ error: '尚未取得修課權限' });
  const safeDelta = Math.max(1, Math.min(30, Number(deltaSeconds) || 0));

  let row = db
    .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
    .get(req.user.id, lesson.id);

  if (!row) {
    db.prepare(`
      INSERT INTO lesson_progress (user_id, lesson_id, reading_seconds, last_heartbeat_at)
      VALUES (?, ?, ?, datetime('now'))
    `).run(req.user.id, lesson.id, safeDelta);
  } else {
    db.prepare(`
      UPDATE lesson_progress
      SET reading_seconds = reading_seconds + ?, last_heartbeat_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(safeDelta, row.id);
  }

  db.prepare(`
    INSERT INTO study_logs (user_id, course_id, lesson_id, activity_type, delta_seconds)
    VALUES (?, ?, ?, 'reading', ?)
  `).run(req.user.id, lesson.course_id, lesson.id, safeDelta);

  const courseProgress = evaluateCourseCredit(req.user.id, lesson.course_id, { persist: true });
  const updated = db
    .prepare('SELECT reading_seconds FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
    .get(req.user.id, lesson.id);

  res.json({
    ok: true,
    lessonId: lesson.id,
    readingSeconds: Number(updated?.reading_seconds || 0),
    courseProgress,
  });
});

// GET /api/progress/transcript — logged-in student's full academic transcript + graduation progress
router.get('/transcript', requireAuth, (req, res) => {
  const courses = db.prepare('SELECT * FROM courses ORDER BY id ASC').all();
  const enrollMap = new Map(
    db.prepare('SELECT course_id, status FROM course_enrollments WHERE user_id = ?').all(req.user.id).map((e) => [e.course_id, e.status])
  );
  const records = courses
    .map((c) => {
      const evalRes = evaluateCourseCredit(req.user.id, c.id);
      return {
        courseId: c.id,
        code: c.code,
        title_zh_tw: c.title_zh_tw,
        title_zh_cn: c.title_zh_cn,
        title_en: c.title_en,
        credits: Number(c.credits),
        enrollmentStatus: enrollMap.get(c.id) || 'NOT_ENROLLED',
        ...evalRes,
      };
    }).filter(r => r.enrollmentStatus === 'ENROLLED' || r.totalStudySeconds > 0 || r.creditAwarded);
  const totalWatchSeconds = records.reduce((sum, r) => sum + r.totalWatchSeconds, 0);
  const totalReadingSeconds = records.reduce((sum, r) => sum + r.totalReadingSeconds, 0);
  const graduation = evaluateGraduationStatus(req.user.id);

  const levelHistory = db
    .prepare(`
      SELECT h.*, fl.name_zh_tw AS from_name_zh_tw, fl.name_en AS from_name_en,
             tl.name_zh_tw AS to_name_zh_tw, tl.name_en AS to_name_en
      FROM academic_level_history h
      LEFT JOIN academic_levels fl ON h.from_level_id = fl.id
      LEFT JOIN academic_levels tl ON h.to_level_id = tl.id
      WHERE h.user_id = ?
      ORDER BY h.changed_at DESC
    `)
    .all(req.user.id);

  res.json({
    summary: {
      totalEarnedCredits: graduation.earnedCredits,
      courseCreditsSum: graduation.courseCreditsSum,
      creditAdjustment: graduation.creditAdjustment,
      requiredLevelCredits: graduation.requiredCredits,
      totalWatchSeconds: Math.round(totalWatchSeconds),
      totalReadingSeconds: Math.round(totalReadingSeconds),
      totalStudySeconds: Math.round(totalWatchSeconds + totalReadingSeconds),
      completedCourses: records.filter((r) => r.creditAwarded).length,
      totalCourses: records.length,
    },
    graduation,
    records,
    levelHistory,
  });
});

export default router;
