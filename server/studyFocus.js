// courses already contains this student's computed progress, including attendance.
export function studyFocus(db, userId, courses) {
  const enrolled = courses.filter(c => c.enrollment.status === 'ENROLLED' && !c.bachelor_completed);
  const available = enrolled.filter(c => c.progress?.lessons?.length);
  if (!available.length) return null;
  const last = db.prepare(`
    SELECT s.course_id, s.lesson_id FROM study_logs s
    JOIN lessons l ON l.id=s.lesson_id AND l.course_id=s.course_id
    JOIN course_enrollments e ON e.course_id=s.course_id AND e.user_id=s.user_id
    WHERE s.user_id=? AND s.delta_seconds>0 AND e.status='ENROLLED'
      AND NOT EXISTS (SELECT 1 FROM student_bachelor_courses b
        WHERE b.user_id=s.user_id AND b.course_id=s.course_id)
    ORDER BY s.recorded_at DESC, s.id DESC LIMIT 1
  `).get(userId);
  const recent = available.find(c => c.id === last?.course_id);
  const unfinished = c => c.progress.courseWatchPercent < 100;
  if (recent && unfinished(recent)) {
    const lessons = recent.progress.lessons;
    const i = lessons.findIndex(l => l.lessonId === last.lesson_id);
    const next = [...lessons.slice(i), ...lessons.slice(0,i)].find(l => l.lessonPct < 100);
    if (next) return { courseId: recent.id, lessonId: next.lessonId, mode: 'resume' };
  }

  // Creation time, not course code, enrollment date or grading threshold.
  const pending = available.filter(unfinished);
  const pool = pending.length ? pending : available;
  const latest = pool.flatMap(c => c.progress.lessons
    .filter(l => !pending.length || l.lessonPct < 100)
    .map(l => ({ courseId:c.id, lessonId:l.lessonId, createdAt:l.createdAt })))
    .sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.lessonId - a.lessonId)[0];
  return latest ? { courseId: latest.courseId, lessonId: latest.lessonId,
    mode: pending.length ? 'latest' : 'review' } : null;
}
