import { db } from './db.js';

/**
 * Merges overlapping or adjacent [start, end] watched intervals so that
 * re-watching the same 10-second loop cannot falsely inflate unique watched percentage.
 */
export function mergeSegments(existingSegments, newStart, newEnd, maxDuration) {
  const safeDuration = Math.max(1, Number(maxDuration) || 1);
  const start = Math.max(0, Math.min(Number(newStart) || 0, safeDuration));
  const end = Math.max(start, Math.min(Number(newEnd) || 0, safeDuration));

  const intervals = Array.isArray(existingSegments)
    ? existingSegments
        .filter((s) => Array.isArray(s) && s.length === 2)
        .map(([a, b]) => [Math.max(0, Number(a) || 0), Math.min(safeDuration, Number(b) || 0)])
        .filter(([a, b]) => b > a)
    : [];

  if (end > start) {
    intervals.push([start, end]);
  }

  if (intervals.length === 0) return [];

  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];

  for (let i = 1; i < intervals.length; i++) {
    const [curStart, curEnd] = intervals[i];
    const last = merged[merged.length - 1];
    // Merge intervals within 1.5s tolerance (normal video timer jitter)
    if (curStart <= last[1] + 1.5) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }

  return merged.map(([a, b]) => [Number(a.toFixed(2)), Number(b.toFixed(2))]);
}

export function sumSegments(segments) {
  if (!Array.isArray(segments)) return 0;
  return Number(
    segments.reduce((acc, [a, b]) => acc + Math.max(0, (Number(b) || 0) - (Number(a) || 0)), 0).toFixed(2)
  );
}

/**
 * Computes comprehensive course progress for a student across all lessons:
 * - Video unique watched percentage (weighted by lesson duration)
 * - Reading completion for reading-only lessons (or combined study time)
 * - Latest assignment submission status
 * - Evaluates & automatically awards course credits when ALL requirements are satisfied!
 */
export function evaluateCourseCredit(userId, courseId) {
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!course) return null;

  const lessons = db.prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId);

  let totalTargetSeconds = 0;
  let totalAchievedSeconds = 0;
  let totalWatchSeconds = 0;
  let totalReadingSeconds = 0;

  const lessonBreakdown = lessons.map((lesson) => {
    const prog = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
      .get(userId, lesson.id);

    const uniqueWatched = prog ? Number(prog.unique_watched_seconds) : 0;
    const watchSec = prog ? Number(prog.total_watch_seconds) : 0;
    const readingSec = prog ? Number(prog.reading_seconds) : 0;
    totalWatchSeconds += watchSec;
    totalReadingSeconds += readingSec;

    let target = 0;
    let achieved = 0;

    if (lesson.video_source_type === 'none') {
      // Reading-only lesson
      target = Math.max(1, Number(lesson.required_reading_seconds) || 60);
      achieved = Math.min(target, readingSec);
    } else {
      // Video lesson (may also have reading material)
      target = Math.max(1, Number(lesson.duration_seconds) || 60);
      if (lesson.video_source_type === 'gdrive_embed') {
        // Embed mode uses verified active-focus study seconds capped at duration
        achieved = Math.min(target, Math.max(uniqueWatched, watchSec));
      } else {
        achieved = Math.min(target, uniqueWatched);
      }
    }

    totalTargetSeconds += target;
    totalAchievedSeconds += achieved;

    const lessonPct = Math.min(100, Number(((achieved / target) * 100).toFixed(1)));
    const lessonMet = lessonPct >= course.required_watch_percent;

    if (prog && (lessonMet ? 1 : 0) !== prog.is_completed) {
      db.prepare('UPDATE lesson_progress SET is_completed = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run(lessonMet ? 1 : 0, prog.id);
    }

    return {
      lessonId: lesson.id,
      lessonPct,
      uniqueWatchedSeconds: uniqueWatched,
      totalWatchSeconds: watchSec,
      readingSeconds: readingSec,
      maxReachedPosition: prog ? Number(prog.max_reached_position) : 0,
      lastPosition: prog ? Number(prog.last_position) : 0,
      watchedSegments: prog ? safeParseJson(prog.watched_segments, []) : [],
      isCompleted: lessonMet,
    };
  });

  const courseWatchPercent =
    totalTargetSeconds > 0
      ? Math.min(100, Number(((totalAchievedSeconds / totalTargetSeconds) * 100).toFixed(1)))
      : 0;

  const watchRequirementMet = lessons.length > 0 && courseWatchPercent >= Number(course.required_watch_percent);

  const latestSubmission = db
    .prepare(`
      SELECT * FROM assignment_submissions
      WHERE course_id = ? AND user_id = ?
      ORDER BY version DESC, id DESC
      LIMIT 1
    `)
    .get(courseId, userId);

  const assignmentRequirementMet = !course.assignment_required || (latestSubmission && latestSubmission.status === 'APPROVED');

  const existingCredit = db
    .prepare('SELECT * FROM course_credits WHERE user_id = ? AND course_id = ?')
    .get(userId, courseId);

  const totalStudySeconds = Number((totalWatchSeconds + totalReadingSeconds).toFixed(1));
  let creditAwarded = existingCredit?.status === 'AWARDED';
  let justAwarded = false;
  let awardedAt = existingCredit?.awarded_at || '';

  if (watchRequirementMet && assignmentRequirementMet && !creditAwarded) {
    awardedAt = new Date().toISOString();
    if (existingCredit) {
      db.prepare(`
        UPDATE course_credits
        SET credits_earned = ?, watch_percent_snapshot = ?, total_study_seconds_snapshot = ?,
            status = 'AWARDED', awarded_at = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(course.credits, courseWatchPercent, totalStudySeconds, awardedAt, existingCredit.id);
    } else {
      db.prepare(`
        INSERT INTO course_credits (user_id, course_id, credits_earned, watch_percent_snapshot, total_study_seconds_snapshot, status, awarded_at)
        VALUES (?, ?, ?, ?, ?, 'AWARDED', ?)
      `).run(userId, courseId, course.credits, courseWatchPercent, totalStudySeconds, awardedAt);
    }
    creditAwarded = true;
    justAwarded = true;
  } else if (!creditAwarded) {
    if (existingCredit) {
      db.prepare(`
        UPDATE course_credits
        SET watch_percent_snapshot = ?, total_study_seconds_snapshot = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(courseWatchPercent, totalStudySeconds, existingCredit.id);
    } else if (totalStudySeconds > 0 || latestSubmission) {
      db.prepare(`
        INSERT INTO course_credits (user_id, course_id, credits_earned, watch_percent_snapshot, total_study_seconds_snapshot, status)
        VALUES (?, ?, 0, ?, ?, 'IN_PROGRESS')
      `).run(userId, courseId, courseWatchPercent, totalStudySeconds);
    }
  }

  return {
    courseId,
    courseWatchPercent,
    requiredWatchPercent: Number(course.required_watch_percent),
    watchRequirementMet,
    assignmentRequired: Boolean(course.assignment_required),
    assignmentStatus: latestSubmission ? latestSubmission.status : 'NOT_SUBMITTED',
    assignmentScore: latestSubmission?.score ?? null,
    assignmentRequirementMet,
    totalWatchSeconds: Number(totalWatchSeconds.toFixed(1)),
    totalReadingSeconds: Number(totalReadingSeconds.toFixed(1)),
    totalStudySeconds,
    creditsPossible: Number(course.credits),
    creditsEarned: creditAwarded ? Number(course.credits) : 0,
    creditAwarded,
    justAwarded,
    awardedAt,
    lessons: lessonBreakdown,
  };
}

export function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
