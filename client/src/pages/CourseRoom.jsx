import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ListVideo,
  Award,
  CheckCircle2,
  Circle,
  PlayCircle,
  FileText,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { cleanStudentCourseDescription } from '../utils/categoryColors.js';
import { formatDuration } from '../utils/timezone.js';
import VideoPlayer from '../components/VideoPlayer.jsx';
import ReadingPanel from '../components/ReadingPanel.jsx';
import CourseMaterialsPanel from '../components/CourseMaterialsPanel.jsx';
import AssignmentPanel from '../components/AssignmentPanel.jsx';

export default function CourseRoom({ courseId, entryLessonId, user, onBack }) {
  const { lang, t, pickField } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const [data, setData] = useState(null);
  const [activeLessonId, setActiveLessonId] = useState(null);
  const [activeTab, setActiveTab] = useState('learn'); // learn | assignment
  const [loading, setLoading] = useState(true);
  const [justAwardedNotice, setJustAwardedNotice] = useState(false);
  const workspaceRef = useRef(null);
  const chapterToggleRef = useRef(null);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);

  const loadCourse = async (preserveLesson = false) => {
    const res = await apiFetch(`/api/courses/${courseId}`);
    setData(res);
    if (!preserveLesson && res.lessons?.length > 0) {
      setActiveLessonId(res.lessons.find(l => l.id === entryLessonId)?.id ?? res.lessons[0].id);
    }
    setLoading(false);
  };

  useEffect(() => {
    setLoading(true);
    setChaptersOpen(false);
    setJustAwardedNotice(false);
    loadCourse(false);
  }, [courseId, entryLessonId]);

  function selectChapter(lessonId) {
    if (lessonId != null) setActiveLessonId(lessonId);
    setActiveTab(lessonId == null ? 'assignment' : 'learn');
    // The CSS breakpoint also respects the user's manual desktop/mobile override.
    if (!chapterToggleRef.current?.getClientRects().length) return;
    setChaptersOpen(false);
    requestAnimationFrame(() => {
      const workspace = workspaceRef.current;
      workspace?.focus({ preventScroll: true });
      workspace?.scrollIntoView({ block: 'start' });
    });
  }

  const handleProgressSynced = (updatedCourseProgress) => {
    if (!updatedCourseProgress) return;
    if (updatedCourseProgress.justAwarded) {
      setJustAwardedNotice(true);
    }
    setData((prev) => {
      if (!prev) return prev;
      const byId = new Map((updatedCourseProgress.lessons || []).map((l) => [l.lessonId, l]));
      return {
        ...prev,
        progress: updatedCourseProgress,
        lessons: prev.lessons.map((lesson) => ({
          ...lesson,
          progress: byId.get(lesson.id) || lesson.progress,
        })),
      };
    });
  };

  if (loading || !data) {
    return (
      <div className="container main-content">
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          {lbl('正在載入教室…', '正在加载教室…', 'Loading classroom…')}
        </div>
      </div>
    );
  }

  const { course, lessons, progress, submissions } = data;
  const activeLesson = lessons.find((l) => l.id === activeLessonId) || lessons[0];
  const courseNote = cleanStudentCourseDescription(pickField(course, 'description'));

  return (
    <div className="container main-content">
      {/* Top breadcrumb & Course header */}
      <div style={{ marginBottom: 18 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginBottom: 8, paddingLeft: 0 }}>
          <ArrowLeft size={15} />
          {t('backToCourses')}
        </button>

        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div className="flex-gap" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
              <span className="badge badge-navy mono">{course.code}</span>
              <span className="badge badge-gold">
                <Award size={12} />
                {progress?.creditAwarded ? progress.creditsEarned : progress?.creditsPossible ?? course.credits} {t('creditsUnit')}
                {progress?.creditMultiplier===2 && progress.creditsPossible>0 && lbl('（全實體 ×2）','（全实体 ×2）',' (in-person ×2)')}
              </span>
              {progress?.creditAwarded && (
                <span className="badge badge-emerald">
                  <CheckCircle2 size={12} />
                  {t('creditAwarded')}
                </span>
              )}
            </div>
            <h1 className="section-title">{pickField(course, 'title')}</h1>
            <p className="section-subtitle">{course.instructor_name}</p>
          </div>

          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn ${activeTab === 'learn' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setActiveTab('learn')}
            >
              <PlayCircle size={16} />
              {t('videoAndReading')}
            </button>
            <button
              type="button"
              className={`btn ${activeTab === 'assignment' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setActiveTab('assignment')}
            >
              <FileText size={16} />
              {t('assignmentTab')}
            </button>
          </div>
        </div>

        {courseNote && (
          <div
            className="notice-box"
            style={{ marginTop: 14, whiteSpace: 'pre-wrap', lineHeight: 1.7 }}
          >
            <strong style={{ display: 'block', marginBottom: 4, color: 'var(--navy)' }}>
              {lbl('課程說明', '课程说明', 'Course Notes')}
            </strong>
            {courseNote}
          </div>
        )}
      </div>

      {/* Automatic Credit Awarded Banner */}
      {(progress?.creditAwarded || justAwardedNotice) && (
        <div className="alert-emerald" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Sparkles size={20} style={{ flexShrink: 0 }} />
          <strong>{t('creditGrantedBanner', { credits: course.credits })}</strong>
        </div>
      )}

      <div className="classroom-grid">
        {/* Left Sidebar: Credit Checklist + Lesson Navigation */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Automatic Credit Verification Card */}
          <div className="card card-pad" style={{ padding: '16px 18px' }}>
            <h3 style={{ fontSize: 15, marginBottom: 12, color: 'var(--navy)' }}>{t('creditStatusPanel')}</h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13.5 }}>
              <div>
                <div className="flex-between" style={{ marginBottom: 5 }}>
                  <span className="flex-gap">
                    {progress?.watchRequirementMet ? (
                      <CheckCircle2 size={15} color="var(--emerald)" />
                    ) : (
                      <Circle size={15} color="var(--ink-muted)" />
                    )}
                    <span>{t('watchCondition')}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 600 }}>
                    {progress?.courseWatchPercent || 0}% / {course.required_watch_percent}%
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${progress?.watchRequirementMet ? 'emerald' : ''}`}
                    style={{ width: `${progress?.courseWatchPercent || 0}%` }}
                  />
                </div>
              </div>

              {course.assignment_required && (
                <div className="flex-between">
                  <span className="flex-gap">
                    {progress?.assignmentRequirementMet ? (
                      <CheckCircle2 size={15} color="var(--emerald)" />
                    ) : (
                      <Circle size={15} color="var(--ink-muted)" />
                    )}
                    <span>{t('assignmentCondition')}</span>
                  </span>
                  <span
                    className={`badge ${
                      progress?.assignmentStatus === 'APPROVED'
                        ? 'badge-emerald'
                        : progress?.assignmentStatus === 'SUBMITTED'
                        ? 'badge-gold'
                        : 'badge-neutral'
                    }`}
                  >
                    {t(`status_${progress?.assignmentStatus || 'NOT_SUBMITTED'}`)}
                  </span>
                </div>
              )}

              <div
                style={{
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-hairline)',
                  fontSize: 12.5,
                  color: 'var(--ink-secondary)',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span className="flex-gap">
                  <Clock size={13} /> {t('studyHours')}
                </span>
                <span className="mono" style={{ fontWeight: 600 }}>
                  {formatDuration(progress?.totalStudySeconds || 0)}
                </span>
              </div>
            </div>
          </div>

          {/* Syllabus / Lesson List */}
          <div className="card chapter-panel">
            <h3 className="chapter-title">{t('lessonList')} ({lessons.length})</h3>
            <button
              type="button"
              ref={chapterToggleRef}
              className="chapter-toggle"
              aria-expanded={chaptersOpen}
              aria-controls="classroom-chapters"
              onClick={() => setChaptersOpen(open => !open)}
            >
              <ListVideo size={20} aria-hidden="true" />
              {t('lessonList')}
              <span className="chapter-count">
                {activeTab === 'learn' && activeLesson ? (lessons.indexOf(activeLesson) + 1) + ' / ' : ''}{lessons.length}
              </span>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            <div id="classroom-chapters" className="chapter-list">
              {lessons.map((lesson, idx) => {
                const isActive = activeTab === 'learn' && activeLesson?.id === lesson.id;
                const lp = lesson.progress || {};
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    className={`lesson-nav-item ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'step' : undefined}
                    onClick={() => selectChapter(lesson.id)}
                  >
                    <div className="flex-between" style={{ width: '100%' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className={`mono ${lp.isCompleted ? '' : 'text-muted'}`} style={{ fontSize: 11.5, color: lp.isCompleted ? 'var(--emerald)' : undefined }}>
                        {lp.liveAttended ? lbl('直播 100%','直播 100%','Live 100%') : lp.inPersonAttended ? `🏫 ${lbl('實體 100%', '实体 100%', 'In-person 100%')}` : `${lp.lessonPct || 0}%`}
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--ink-primary)', lineHeight: 1.4 }}>
                      {pickField(lesson, 'title')}
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                className={`lesson-nav-item ${activeTab === 'assignment' ? 'active' : ''}`}
                style={{ marginTop: 6, borderTop: '1px solid var(--border-hairline)', borderRadius: 6 }}
                onClick={() => selectChapter(null)}
              >
                <div className="flex-between">
                  <span className="flex-gap" style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--navy)' }}>
                    <FileText size={14} />
                    {t('assignmentTab')}
                  </span>
                </div>
              </button>
            </div>
          </div>
        </aside>

        {/* Right Workspace */}
        <main ref={workspaceRef} tabIndex={-1} className="classroom-workspace">
          {activeTab === 'learn' && activeLesson ? (
            <div>
              <div style={{ marginBottom: 14 }}>
                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 22, color: 'var(--navy)' }}>
                  {pickField(activeLesson, 'title')}
                </h2>
              </div>

              {activeLesson.progress?.liveAttended && <div className="alert-emerald" style={{marginBottom:14}}>
                {lbl('本堂已登記直播出席，進度為 100%。可自由複習影片。','本堂已登记直播出席，进度为 100%。可自由复习影片。','Live attendance recorded (100%). You can review the video below.')}
              </div>}
              {activeLesson.progress?.inPersonAttended && (
                <div className="alert-emerald" style={{ marginBottom: 14 }}>
                  🏫{' '}
                  {lbl(
                    '教務處已勾選您完成本堂課「實體面授出席」（出席率已自動計為 100%，下方影片保留供您自由複習）。',
                    '教务处已勾选您完成本堂课「实体面授出席」（出勤率已自动计为 100%，下方视频保留供您自由复习）。',
                    'In-person attendance recorded (100% completed). The lecture video below remains available for review.'
                  )}
                </div>
              )}

              <VideoPlayer
                key={activeLesson.id}
                lesson={activeLesson}
                requiredPercent={course.required_watch_percent}
                onProgressSynced={handleProgressSynced}
                onPlayStateChange={setVideoPlaying}
              />

              <ReadingPanel
                lesson={activeLesson}
                onProgressSynced={handleProgressSynced}
                isActive={activeLesson.video_source_type === 'none' ? true : videoPlaying}
              />

              <CourseMaterialsPanel
                courseId={course.id}
                materials={data.materials || []}
                canManage={user?.role === 'admin'}
                onChanged={() => loadCourse(true)}
              />
            </div>
          ) : (
            <AssignmentPanel
              key={course.id}
              course={course}
              submissions={submissions}
              userTimezone={user?.timezone}
              onSubmitted={() => loadCourse(true)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
