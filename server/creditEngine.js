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

export function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

/**
 * Computes comprehensive course progress for a student across all lessons:
 * - Supports per-lesson `in_person_attended` (實體面授出席 -> automatically counts as 100% completed without watching online!)
 * - Supports per-student `course_enrollments.custom_credits` override
 * - Respects student track's `allow_credit_award` & `require_assignment_pass`
 */
export function isEnrolled(userId, courseId) {
  return Boolean(db.prepare(`SELECT 1 FROM course_enrollments e
    JOIN users u ON u.id=e.user_id AND u.role='student'
    WHERE e.user_id=? AND e.course_id=? AND e.status='ENROLLED'
    AND NOT EXISTS (SELECT 1 FROM student_bachelor_courses b
      WHERE b.user_id=e.user_id AND b.course_id=e.course_id)`).get(userId,courseId));
}

// Read-only by default. Only a grading, attendance, enrollment or study event may write.
export function evaluateCourseCredit(userId, courseId, { persist = false, attendanceChanged = false } = {}) {
  const readOnly = !persist || !isEnrolled(userId, courseId);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!course) return null;

  const studentLevel = db
    .prepare(`
      SELECT al.*
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.id = ?
    `)
    .get(userId);

  const enrollment = db
    .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
    .get(userId, courseId);

  const hasCustomCourseCredits =
    enrollment && enrollment.custom_credits !== null && enrollment.custom_credits !== undefined;
  const baseCredits = hasCustomCourseCredits ? Number(enrollment.custom_credits) : Number(course.credits);

  // If admin explicitly set a positive custom_credits on this enrollment, honor it even for audit tracks
  const allowCreditAward =
    (hasCustomCourseCredits && baseCredits > 0) ||
    (studentLevel ? Boolean(studentLevel.allow_credit_award) : true);
  const levelRequiresAssignment = studentLevel ? Boolean(studentLevel.require_assignment_pass) : true;

  const lessons = db.prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId);

  let totalTargetSeconds = 0;
  let totalAchievedSeconds = 0;
  let totalWatchSeconds = 0;
  let totalReadingSeconds = 0;
  let inPersonLessonCount = 0;
  let liveLessonCount = 0;

  const lessonBreakdown = lessons.map((lesson) => {
    const prog = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
      .get(userId, lesson.id);

    const uniqueWatched = prog ? Number(prog.unique_watched_seconds) : 0;
    const watchSec = prog ? Number(prog.total_watch_seconds) : 0;
    const readingSec = prog ? Number(prog.reading_seconds) : 0;
    const inPersonAttended = Boolean(prog?.in_person_attended);
    const liveAttended = !inPersonAttended && Boolean(prog?.live_attended);
    const present = liveAttended || inPersonAttended;
    if (inPersonAttended) inPersonLessonCount += 1;
    if (liveAttended) liveLessonCount += 1;

    totalWatchSeconds += watchSec;
    totalReadingSeconds += readingSec;

    let target = 0;
    let achieved = 0;

    if (lesson.video_source_type === 'none') {
      target = Math.max(1, Number(lesson.required_reading_seconds) || 60);
      achieved = present ? target : Math.min(target, readingSec);
    } else {
      target = Math.max(1, Number(lesson.duration_seconds) || 60);
      if (present) {
        // In-person attendance satisfies 100% of this lesson's attendance requirement!
        achieved = target;
      } else if (lesson.video_source_type === 'gdrive_embed') {
        achieved = Math.min(target, Math.max(uniqueWatched, watchSec));
      } else {
        achieved = Math.min(target, uniqueWatched);
      }
    }

    totalTargetSeconds += target;
    totalAchievedSeconds += achieved;

    const lessonPct = present ? 100 : Math.min(100, Number(((achieved / target) * 100).toFixed(1)));
    const lessonMet = present || lessonPct >= course.required_watch_percent;

    if (!readOnly && prog && (lessonMet ? 1 : 0) !== prog.is_completed) {
      db.prepare("UPDATE lesson_progress SET is_completed = ?, updated_at = datetime('now') WHERE id = ?")
        .run(lessonMet ? 1 : 0, prog.id);
    }

    return {
      lessonId: lesson.id,
      createdAt: lesson.created_at,
      lessonPct,
      uniqueWatchedSeconds: uniqueWatched,
      totalWatchSeconds: watchSec,
      readingSeconds: readingSec,
      maxReachedPosition: prog ? Number(prog.max_reached_position) : 0,
      lastPosition: prog ? Number(prog.last_position) : 0,
      watchedSegments: prog ? safeParseJson(prog.watched_segments, []) : [],
      inPersonAttended, liveAttended,
      inPersonMarkedAt: prog?.in_person_marked_at || '',
      isCompleted: lessonMet,
    };
  });

  // Study mode alone never earns a bonus. A livestream satisfies attendance only.
  const creditMultiplier = lessons.length > 0 && inPersonLessonCount === lessons.length ? 2 : 1;
  const effectiveCourseCredits = baseCredits * creditMultiplier;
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

  const effectiveAssignmentRequired = Boolean(course.assignment_required) && levelRequiresAssignment;
  const assignmentRequirementMet = !effectiveAssignmentRequired || (latestSubmission && latestSubmission.status === 'APPROVED');

  const existingCredit = db
    .prepare('SELECT * FROM course_credits WHERE user_id = ? AND course_id = ?')
    .get(userId, courseId);

  const totalStudySeconds = Number((totalWatchSeconds + totalReadingSeconds).toFixed(1));
  let creditAwarded = existingCredit?.status === 'AWARDED';
  let justAwarded = false;
  let awardedAt = existingCredit?.awarded_at || '';

  const eligible = allowCreditAward && watchRequirementMet && assignmentRequirementMet;
  if (!readOnly && attendanceChanged && creditAwarded && !eligible) {
    db.prepare("UPDATE course_credits SET status='IN_PROGRESS', credits_earned=0, awarded_at='' WHERE id=?").run(existingCredit.id);
    creditAwarded = false;
    awardedAt = '';
  }
  if (!readOnly && eligible) {
    if (!creditAwarded) {
      awardedAt = new Date().toISOString();
      if (existingCredit) {
        db.prepare(`
          UPDATE course_credits
          SET credits_earned = ?, watch_percent_snapshot = ?, total_study_seconds_snapshot = ?,
              status = 'AWARDED', awarded_at = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(effectiveCourseCredits, courseWatchPercent, totalStudySeconds, awardedAt, existingCredit.id);
      } else {
        db.prepare(`
          INSERT INTO course_credits (user_id, course_id, credits_earned, watch_percent_snapshot, total_study_seconds_snapshot, status, awarded_at)
          VALUES (?, ?, ?, ?, ?, 'AWARDED', ?)
        `).run(userId, courseId, effectiveCourseCredits, courseWatchPercent, totalStudySeconds, awardedAt);
      }
      creditAwarded = true;
      justAwarded = true;
    } else if (existingCredit && Number(existingCredit.credits_earned) !== effectiveCourseCredits) {
      // Keep awarded credits in sync if admin customized this student's course credits
      db.prepare("UPDATE course_credits SET credits_earned = ?, updated_at = datetime('now') WHERE id = ?")
        .run(effectiveCourseCredits, existingCredit.id);
    }
  } else if (!readOnly && !creditAwarded) {
    if (existingCredit) {
      db.prepare(`
        UPDATE course_credits
        SET watch_percent_snapshot = ?, total_study_seconds_snapshot = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(courseWatchPercent, totalStudySeconds, existingCredit.id);
    } else if (totalStudySeconds > 0 || latestSubmission || inPersonLessonCount + liveLessonCount > 0) {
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
    inPersonLessonCount, liveLessonCount, creditMultiplier,
    totalLessonCount: lessons.length,
    assignmentRequired: effectiveAssignmentRequired,
    assignmentStatus: latestSubmission ? latestSubmission.status : 'NOT_SUBMITTED',
    assignmentScore: latestSubmission?.score ?? null,
    assignmentRequirementMet,
    totalWatchSeconds: Number(totalWatchSeconds.toFixed(1)),
    totalReadingSeconds: Number(totalReadingSeconds.toFixed(1)),
    totalStudySeconds,
    allowCreditAward,
    creditsPossible: allowCreditAward ? effectiveCourseCredits : 0,
    creditsEarned: creditAwarded ? (!readOnly && eligible ? effectiveCourseCredits : Number(existingCredit.credits_earned)) : 0,
    customCreditsApplied: hasCustomCourseCredits,
    creditAwarded,
    justAwarded,
    awardedAt,
    lessons: lessonBreakdown,
  };
}

/**
 * Evaluates a student's overall graduation eligibility incorporating:
 * - Per-student `custom_required_credits` override (if set by Admin)
 * - Per-student `credit_adjustment` (transfer / manually granted credits by Admin)
 */
export function evaluateGraduationStatus(userId) {
  const row = db
    .prepare(`
      SELECT
        u.custom_required_credits, u.credit_adjustment, u.credit_adjustment_note,
        al.code AS level_code, al.name_zh_tw, al.name_zh_cn, al.name_en,
        al.required_credits, al.min_completed_courses, al.min_study_hours,
        al.require_assignment_pass, al.allow_credit_award, al.graduation_note
      FROM users u
      LEFT JOIN academic_levels al ON u.academic_level_id = al.id
      WHERE u.id = ?
    `)
    .get(userId);

  const creditRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(credits_earned), 0) AS earned_credits,
        COUNT(*) AS completed_courses
      FROM course_credits
      WHERE user_id = ? AND status = 'AWARDED'
    `)
    .get(userId);

  const studyRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_watch_seconds), 0) AS watch_sec,
        COALESCE(SUM(reading_seconds), 0) AS read_sec
      FROM lesson_progress
      WHERE user_id = ?
    `)
    .get(userId);

  const courseCreditsSum = Number(creditRow?.earned_credits || 0);
  const creditAdjustment = Number(row?.credit_adjustment || 0);
  const earnedCredits = Number((courseCreditsSum + creditAdjustment).toFixed(1));
  const completedCourses = Number(creditRow?.completed_courses || 0);
  const totalStudyHours = Number((((studyRow?.watch_sec || 0) + (studyRow?.read_sec || 0)) / 3600).toFixed(2));

  const hasCustomReq = row?.custom_required_credits !== null && row?.custom_required_credits !== undefined;
  const trackDefaultCredits = Number(row?.required_credits || 0);
  const reqCredits = hasCustomReq ? Number(row.custom_required_credits) : trackDefaultCredits;
  const minCourses = Number(row?.min_completed_courses || 0);
  const minHours = Number(row?.min_study_hours || 0);
  const allowCreditAward = row ? Boolean(row.allow_credit_award) : true;

  const creditsMet = allowCreditAward ? earnedCredits >= reqCredits : reqCredits > 0 ? earnedCredits >= reqCredits : false;
  const coursesMet = true;
  const hoursMet = true;
  const eligible = creditsMet;

  return {
    levelCode: row?.level_code || 'BACH',
    requiredCredits: reqCredits,
    trackDefaultCredits,
    customRequiredCredits: hasCustomReq ? Number(row.custom_required_credits) : null,
    creditAdjustment,
    creditAdjustmentNote: row?.credit_adjustment_note || '',
    courseCreditsSum,
    minCompletedCourses: minCourses,
    minStudyHours: minHours,
    requireAssignmentPass: row ? Boolean(row.require_assignment_pass) : true,
    allowCreditAward,
    graduationNote: row?.graduation_note || '',
    earnedCredits,
    completedCourses,
    totalStudyHours,
    creditsMet,
    coursesMet,
    hoursMet,
    eligible,
  };
}
