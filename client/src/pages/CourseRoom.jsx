import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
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
import { formatDuration } from '../utils/timezone.js';
import VideoPlayer from '../components/VideoPlayer.jsx';
import ReadingPanel from '../components/ReadingPanel.jsx';
import CourseMaterialsPanel from '../components/CourseMaterialsPanel.jsx';
import AssignmentPanel from '../components/AssignmentPanel.jsx';

export default function CourseRoom({ courseId, entryLessonId, user, onBack }) {
  const { t, pickField } = useI18n();
  const [data, setData] = useState(null);
  const [activeLessonId, setActiveLessonId] = useState(null);
  const [activeTab, setActiveTab] = useState('learn'); // learn | assignment
  const [loading, setLoading] = useState(true);
  const [justAwardedNotice, setJustAwardedNotice] = useState(false);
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
    setJustAwardedNotice(false);
    loadCourse(false);
  }, [courseId, entryLessonId]);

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
          正在載入教室與影片資源…
        </div>
      </div>
    );
  }

  const { course, lessons, progress, submissions } = data;
  const activeLesson = lessons.find((l) => l.id === activeLessonId) || lessons[0];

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
            <div className="flex-gap" style={{ marginBottom: 6 }}>
              <span className="badge badge-navy mono">{course.code}</span>
              <span className="badge badge-gold">
                <Award size={12} />
                {course.credits} {t('creditsUnit')}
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

          <div className="flex-gap">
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
          <div className="card" style={{ padding: '14px 12px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-muted)', padding: '0 8px 10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {t('lessonList')} ({lessons.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {lessons.map((lesson, idx) => {
                const isActive = activeTab === 'learn' && activeLesson?.id === lesson.id;
                const lp = lesson.progress || {};
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    className={`lesson-nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setActiveLessonId(lesson.id);
                      setActiveTab('learn');
                    }}
                  >
                    <div className="flex-between" style={{ width: '100%' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
                        0{idx + 1}
                      </span>
                      <span className={`mono ${lp.isCompleted ? '' : 'text-muted'}`} style={{ fontSize: 11.5, color: lp.isCompleted ? 'var(--emerald)' : undefined }}>
                        {lp.inPersonAttended ? '🏫 實體 100%' : `${lp.lessonPct || 0}%`}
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
                onClick={() => setActiveTab('assignment')}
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
        <main>
          {activeTab === 'learn' && activeLesson ? (
            <div>
              <div style={{ marginBottom: 14 }}>
                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 22, color: 'var(--navy)' }}>
                  {pickField(activeLesson, 'title')}
                </h2>
              </div>

              {activeLesson.progress?.inPersonAttended && (
                <div className="alert-emerald" style={{ marginBottom: 14 }}>
                  🏫 教務處已勾選您完成本堂課「實體面授出席」（出席率已自動計為 100%，無需再補看線上影片；下方影片仍保留供您自由複習）。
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
