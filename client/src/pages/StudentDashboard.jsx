import React, { useEffect, useState } from 'react';
import { Award, Clock, BookOpen, CheckCircle2, ArrowRight, GraduationCap, FileCheck2 } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { formatDateTimeInTz, formatDuration, getCountryMeta, getCountryName } from '../utils/timezone.js';

export default function StudentDashboard({ user, viewMode = 'dashboard', onOpenCourse }) {
  const { lang, t, pickField } = useI18n();
  const [courses, setCourses] = useState([]);
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([apiFetch('/api/courses'), apiFetch('/api/progress/transcript')])
      .then(([courseRes, transRes]) => {
        if (!active) return;
        setCourses(courseRes.courses || []);
        setTranscript(transRes);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewMode]);

  const summary = transcript?.summary || {
    totalEarnedCredits: 0,
    requiredLevelCredits: user?.level_required_credits || 12,
    totalWatchSeconds: 0,
    totalReadingSeconds: 0,
    totalStudySeconds: 0,
    completedCourses: 0,
    totalCourses: courses.length,
  };

  const levelPct = Math.min(
    100,
    Math.round((summary.totalEarnedCredits / Math.max(1, summary.requiredLevelCredits)) * 100)
  );
  const country = getCountryMeta(user?.country_code);
  const levelName =
    lang === 'en'
      ? user?.level_name_en
      : lang === 'zh-CN'
      ? user?.level_name_zh_cn
      : user?.level_name_zh_tw;

  if (loading) {
    return (
      <div className="container main-content">
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          載入學籍與修業紀錄中…
        </div>
      </div>
    );
  }

  return (
    <div className="container main-content">
      {/* Academic Standing Header */}
      <section className="card card-pad" style={{ marginBottom: 24 }}>
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div className="flex-gap" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-navy">
                <GraduationCap size={13} />
                {user?.level_code} · {levelName}
              </span>
              <span className="badge badge-neutral">
                {country.flag} {getCountryName(user?.country_code, lang)} ({user?.timezone})
              </span>
              <span className="badge badge-emerald">{t(`status_${user?.status || 'active'}`)}</span>
            </div>
            <h1 className="section-title">
              {user?.full_name}
              <span className="mono text-muted" style={{ fontSize: 15, marginLeft: 10, fontWeight: 500 }}>
                {user?.student_code}
              </span>
            </h1>
          </div>

          <div style={{ minWidth: 260 }}>
            <div className="flex-between" style={{ fontSize: 13, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>{t('earnedCredits')}</span>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--navy)' }}>
                {summary.totalEarnedCredits} / {summary.requiredLevelCredits} {t('creditsUnit')} ({levelPct}%)
              </span>
            </div>
            <div className="progress-track" style={{ height: 10 }}>
              <div className="progress-fill gold" style={{ width: `${levelPct}%` }} />
            </div>
          </div>
        </div>
      </section>

      {/* KPI Row */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t('academicLevel')}</div>
          <div className="kpi-value">{user?.level_code || 'L1'}</div>
          <div className="kpi-sub">{levelName}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t('earnedCredits')}</div>
          <div className="kpi-value" style={{ color: 'var(--gold)' }}>
            {summary.totalEarnedCredits}
          </div>
          <div className="kpi-sub">
            {t('requiredCredits')}: {summary.requiredLevelCredits} {t('creditsUnit')}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t('studyHours')}</div>
          <div className="kpi-value">{formatDuration(summary.totalStudySeconds)}</div>
          <div className="kpi-sub">
            {t('videoHours')} {formatDuration(summary.totalWatchSeconds)} · {t('readingHours')}{' '}
            {formatDuration(summary.totalReadingSeconds)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t('completedCourses')}</div>
          <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
            {summary.completedCourses} / {summary.totalCourses}
          </div>
          <div className="kpi-sub">{t('creditAwarded')}</div>
        </div>
      </div>

      {viewMode === 'transcript' ? (
        <section className="card card-pad">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <div>
              <h2 className="section-title" style={{ fontSize: 21 }}>
                {t('transcript')}
              </h2>
              <p className="section-subtitle">
                即時統計您的影片觀看覆蓋率、閱讀時數、作業審查與自動核發學分紀錄
              </p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>課程代碼</th>
                  <th>課程名稱</th>
                  <th>影片進度</th>
                  <th>累計時數</th>
                  <th>作業狀態</th>
                  <th>核發學分</th>
                  <th>核發時間 ({user?.timezone})</th>
                </tr>
              </thead>
              <tbody>
                {(transcript?.records || []).map((rec) => (
                  <tr key={rec.courseId}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {rec.code}
                    </td>
                    <td>{pickField(rec, 'title')}</td>
                    <td>
                      <div style={{ minWidth: 110 }}>
                        <div className="mono" style={{ fontSize: 12.5, marginBottom: 4 }}>
                          {rec.courseWatchPercent}% / {rec.requiredWatchPercent}%
                        </div>
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${rec.watchRequirementMet ? 'emerald' : ''}`}
                            style={{ width: `${rec.courseWatchPercent}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="mono">{formatDuration(rec.totalStudySeconds)}</td>
                    <td>
                      <span
                        className={`badge ${
                          rec.assignmentStatus === 'APPROVED'
                            ? 'badge-emerald'
                            : rec.assignmentStatus === 'SUBMITTED'
                            ? 'badge-gold'
                            : rec.assignmentStatus === 'NEEDS_REVISION'
                            ? 'badge-crimson'
                            : 'badge-neutral'
                        }`}
                      >
                        {t(`status_${rec.assignmentStatus}`)}
                      </span>
                    </td>
                    <td>
                      {rec.creditAwarded ? (
                        <span className="badge badge-emerald mono">
                          <Award size={12} /> +{rec.creditsEarned}
                        </span>
                      ) : (
                        <span className="text-muted mono">0 / {rec.credits}</span>
                      )}
                    </td>
                    <td className="mono text-secondary" style={{ fontSize: 12.5 }}>
                      {rec.awardedAt ? formatDateTimeInTz(rec.awardedAt, user?.timezone, lang) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {transcript?.levelHistory?.length > 0 && (
            <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-hairline)' }}>
              <h3 style={{ fontSize: 16, marginBottom: 10 }}>學級異動紀錄 / Academic Level History</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {transcript.levelHistory.map((h) => (
                  <div
                    key={h.id}
                    style={{
                      padding: '10px 14px',
                      background: 'var(--bg-inset)',
                      borderRadius: 8,
                      fontSize: 13.5,
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <span>
                      <strong>{h.from_name_zh_tw || '初始註冊'}</strong> → <strong>{h.to_name_zh_tw}</strong> · {h.reason}
                    </span>
                    <span className="mono text-muted" style={{ fontSize: 12.5 }}>
                      {formatDateTimeInTz(h.changed_at, user?.timezone, lang)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Courses Grid */
        <section>
          <div className="section-header">
            <div>
              <h2 className="section-title">{t('myCourses')}</h2>
              <p className="section-subtitle">
                {t('thresholdHint', { pct: 80 })}
              </p>
            </div>
          </div>

          <div className="course-grid">
            {courses.map((course) => {
              const prog = course.progress || {};
              const awarded = Boolean(prog.creditAwarded);
              const watchPct = prog.courseWatchPercent || 0;
              const assignStatus = prog.assignmentStatus || 'NOT_SUBMITTED';

              return (
                <article key={course.id} className="course-card">
                  <div className="course-cover-wrap">
                    <img src={course.cover_image || '/covers/cover-1.svg'} alt={pickField(course, 'title')} />
                    <div className="course-cover-badges">
                      <span className="badge mono" style={{ background: 'rgba(16,34,59,0.86)', color: '#f3dfb8' }}>
                        {course.code}
                      </span>
                      {awarded ? (
                        <span className="badge badge-emerald">
                          <CheckCircle2 size={12} />
                          {t('creditAwarded')} (+{course.credits})
                        </span>
                      ) : (
                        <span className="badge badge-gold">
                          <Award size={12} />
                          {course.credits} {t('creditsUnit')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="course-body">
                    <div>
                      <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 18, lineHeight: 1.35 }}>
                        {pickField(course, 'title')}
                      </h3>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                        {course.instructor_name} · {course.lesson_count} 單元
                      </div>
                    </div>

                    <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', flex: 1 }}>
                      {pickField(course, 'description')}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
                      <div>
                        <div className="flex-between" style={{ fontSize: 12.5, marginBottom: 4 }}>
                          <span className="text-secondary">{t('watchProgress')}</span>
                          <span className="mono" style={{ fontWeight: 600 }}>
                            {watchPct}% / {course.required_watch_percent}%
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${prog.watchRequirementMet ? 'emerald' : ''}`}
                            style={{ width: `${watchPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex-between" style={{ fontSize: 12.5 }}>
                        <span className="flex-gap text-secondary">
                          <FileCheck2 size={14} />
                          {t('assignmentStatus')}
                        </span>
                        <span
                          className={`badge ${
                            assignStatus === 'APPROVED'
                              ? 'badge-emerald'
                              : assignStatus === 'SUBMITTED'
                              ? 'badge-gold'
                              : assignStatus === 'NEEDS_REVISION'
                              ? 'badge-crimson'
                              : 'badge-neutral'
                          }`}
                        >
                          {t(`status_${assignStatus}`)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`btn ${awarded ? 'btn-secondary' : 'btn-primary'}`}
                      style={{ width: '100%', marginTop: 4 }}
                      onClick={() => onOpenCourse(course.id)}
                    >
                      <BookOpen size={15} />
                      {awarded ? t('reviewCourse') : t('enterClassroom')}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
