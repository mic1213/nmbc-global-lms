import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ArrowRight,
  GraduationCap,
  FileCheck2,
  Compass,
  Clock,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { cleanStudentCourseDescription } from '../utils/categoryColors.js';
import { formatDateTimeInTz, formatDuration, getCountryMeta, getCountryName, getTimezoneOptions } from '../utils/timezone.js';

export default function StudentDashboard({ user, viewMode = 'dashboard', onOpenCourse, onOpenHall, onUserUpdate }) {
  const { lang, t, pickField } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const [courses, setCourses] = useState([]);
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tzSaving, setTzSaving] = useState(false);

  const handleTimezoneChange = async (nextTz) => {
    if (!nextTz) return;
    setTzSaving(true);
    try {
      const res = await apiFetch('/api/auth/preferences', {
        method: 'PATCH',
        body: { timezone: nextTz },
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
    } catch {
      // non-blocking
    } finally {
      setTzSaving(false);
    }
  };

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

  const enrolledCourses = courses.filter((c) => c.can_enter);
  const pendingApplications = courses.filter((c) => c.enrollment?.status === 'PENDING');

  const summary = transcript?.summary || {
    totalEarnedCredits: 0,
    courseCreditsSum: 0,
    creditAdjustment: 0,
    requiredLevelCredits: user?.level_required_credits || 0,
    totalWatchSeconds: 0,
    totalReadingSeconds: 0,
    totalStudySeconds: 0,
    completedCourses: 0,
    totalCourses: enrolledCourses.length,
  };

  const grad = transcript?.graduation || {
    requiredCredits: Number(user?.level_required_credits || 0),
    allowCreditAward: user?.level_allow_credit_award !== 0,
    graduationNote: user?.level_graduation_note || '',
    courseCreditsSum: summary.courseCreditsSum || 0,
    creditAdjustment: summary.creditAdjustment || 0,
    creditAdjustmentNote: '',
    earnedCredits: summary.totalEarnedCredits,
    completedCourses: summary.completedCourses,
    totalStudyHours: Number((summary.totalStudySeconds / 3600).toFixed(1)),
    creditsMet: false,
    eligible: false,
  };

  const totalEarnedWithAdj = Number(grad.earnedCredits ?? summary.totalEarnedCredits ?? 0);
  const creditAdj = Number(grad.creditAdjustment || 0);
  const courseCreditsSum = Number(grad.courseCreditsSum ?? Number((totalEarnedWithAdj - creditAdj).toFixed(1)));
  const isGradMet = Boolean(grad.allowCreditAward && (grad.eligible || grad.creditsMet));

  const creditPct =
    grad.allowCreditAward && grad.requiredCredits > 0
      ? Math.min(100, Math.round((totalEarnedWithAdj / grad.requiredCredits) * 100))
      : grad.allowCreditAward
      ? 100
      : 0;

  const country = getCountryMeta(user?.country_code);
  const tzOptions = getTimezoneOptions(user?.timezone || 'Asia/Taipei');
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
          {lbl('載入學籍與修業紀錄中…', '加载学籍与修业记录中…', 'Loading academic records…')}
        </div>
      </div>
    );
  }

  return (
    <div className="container main-content">
      {/* Academic Standing & Graduation Progress Banner */}
      <section className="card card-pad" style={{ marginBottom: 24 }}>
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div className="flex-gap" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-navy">
                <GraduationCap size={13} />
                {user?.level_code} · {levelName}
              </span>
              <span className="badge badge-neutral">
                {country.flag} {getCountryName(user?.country_code, lang)}
              </span>
              <select
                className="select"
                aria-label={lbl('調整個人時區', '调整个人时区', 'Timezone')}
                disabled={tzSaving}
                style={{ width: 'auto', maxWidth: 260, padding: '4px 10px', fontSize: 12.5, minHeight: 30 }}
                value={user?.timezone || 'Asia/Taipei'}
                onChange={(e) => handleTimezoneChange(e.target.value)}
              >
                {tzOptions.map((opt) => (
                  <option key={opt.tz} value={opt.tz}>
                    🌐 {opt.label}
                  </option>
                ))}
              </select>
              {isGradMet ? (
                <span className="badge badge-emerald">🎓 {lbl('已達畢業學分資格', '已达毕业学分资格', 'Graduation Eligible')}</span>
              ) : (
                <span className="badge badge-gold">
                  {grad.allowCreditAward
                    ? lbl('學分修業追蹤中', '学分修业追踪中', 'In Progress')
                    : lbl('旁聽裝備修業中', '旁听装备修业中', 'Audit Track')}
                </span>
              )}
            </div>
            <h1 className="section-title">
              {user?.full_name}
              <span className="mono text-muted" style={{ fontSize: 15, marginLeft: 10, fontWeight: 500 }}>
                {user?.student_code}
              </span>
            </h1>
          </div>

          <div style={{ minWidth: 260, maxWidth: '100%' }}>
            <div className="flex-between" style={{ fontSize: 13, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
                {grad.allowCreditAward
                  ? lbl('畢業學分進度', '毕业学分进度', 'Graduation Progress')
                  : lbl('旁聽裝備學習', '旁听装备学习', 'Audit Study')}
              </span>
              <span className="mono" style={{ fontWeight: 700, color: isGradMet ? 'var(--emerald)' : 'var(--navy)' }}>
                {grad.allowCreditAward
                  ? `${totalEarnedWithAdj} / ${grad.requiredCredits} ${t('creditsUnit')} (${creditPct}%)`
                  : `${lbl('累計', '累计', 'Total')} ${grad.totalStudyHours}h`}
              </span>
            </div>
            <div className="progress-track" style={{ height: 10 }}>
              <div className={`progress-fill ${isGradMet ? 'emerald' : 'gold'}`} style={{ width: `${creditPct}%` }} />
            </div>
          </div>
        </div>

        {/* Graduation Conditions Summary Bar */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            alignItems: 'center',
            fontSize: 13,
          }}
        >
          <strong style={{ color: 'var(--navy)' }}>{lbl('個人畢業條件：', '个人毕业条件：', 'Graduation Requirement:')}</strong>
          {grad.allowCreditAward ? (
            <span className={`badge mono ${isGradMet ? 'badge-emerald' : 'badge-neutral'}`}>
              {isGradMet ? '✓' : '○'} {lbl('學分', '学分', 'Credits')} {totalEarnedWithAdj}/{grad.requiredCredits}
              {grad.customRequiredCredits !== null && grad.customRequiredCredits !== undefined
                ? ` (${lbl('個別設定', '个别设定', 'Custom')})`
                : ''}
            </span>
          ) : (
            <span className="badge badge-neutral">
              {lbl('旁聽學籍（不計學位學分）', '旁听学籍（不计学位学分）', 'Audit Track (Non-credit)')}
            </span>
          )}
          {creditAdj !== 0 && (
            <span className={`badge mono ${isGradMet ? 'badge-emerald' : 'badge-gold'}`}>
              {lbl('含抵免／調整', '含抵免／调整', 'Incl. transfer/adj.')} {creditAdj > 0 ? `+${creditAdj}` : creditAdj}{' '}
              {t('creditsUnit')}
              {grad.creditAdjustmentNote ? ` (${grad.creditAdjustmentNote})` : ''}
            </span>
          )}
        </div>
      </section>

      {/* KPI Row */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{lbl('學籍身分', '学籍身份', 'Academic Track')}</div>
          <div className="kpi-value" style={{ fontSize: 24 }}>{levelName}</div>
          <div className="kpi-sub mono">{user?.level_code}</div>
        </div>
        <div
          className="kpi-card"
          style={
            isGradMet
              ? { borderColor: 'var(--emerald)', background: 'var(--emerald-soft, #ecfdf5)' }
              : undefined
          }
        >
          <div className="kpi-label">{t('earnedCredits')}</div>
          <div className="kpi-value" style={{ color: isGradMet ? 'var(--emerald)' : 'var(--gold)' }}>
            {grad.allowCreditAward ? totalEarnedWithAdj : lbl('旁聽', '旁听', 'Audit')}
          </div>
          <div className="kpi-sub" style={isGradMet ? { color: 'var(--emerald)', fontWeight: 600 } : undefined}>
            {grad.allowCreditAward
              ? isGradMet
                ? `✓ ${lbl(`已達畢業門檻（${grad.requiredCredits} 學分）`, `已达毕业门槛（${grad.requiredCredits} 学分）`, `Requirement met (${grad.requiredCredits} cr)`)}${creditAdj !== 0 ? `｜${lbl('課程', '课程', 'Courses')} ${courseCreditsSum} + ${lbl('抵免', '抵免', 'Adj')} ${creditAdj > 0 ? `+${creditAdj}` : creditAdj}` : ''}`
                : `${lbl(`畢業門檻：${grad.requiredCredits} 學分`, `毕业门槛：${grad.requiredCredits} 学分`, `Required: ${grad.requiredCredits} cr`)}${creditAdj !== 0 ? `（${lbl('課程', '课程', 'Courses')} ${courseCreditsSum} + ${lbl('抵免', '抵免', 'Adj')} ${creditAdj > 0 ? `+${creditAdj}` : creditAdj}）` : ''}`
              : lbl('旁聽紀錄修業時數', '旁听记录修业时数', 'Tracking study hours')}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t('studyHours')}</div>
          <div className="kpi-value">{formatDuration(summary.totalStudySeconds)}</div>
          {summary.totalReadingSeconds > 0 && (
            <div className="kpi-sub">
              {t('videoHours')} {formatDuration(summary.totalWatchSeconds)} · {t('readingHours')}{' '}
              {formatDuration(summary.totalReadingSeconds)}
            </div>
          )}
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{lbl('已核准修讀課程', '已核准修读课程', 'Enrolled Courses')}</div>
          <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
            {enrolledCourses.length} {lbl('門', '门', '')}
          </div>
          <div className="kpi-sub">
            {pendingApplications.length > 0
              ? lbl(`尚有 ${pendingApplications.length} 門選課審核中`, `尚有 ${pendingApplications.length} 门选课审核中`, `${pendingApplications.length} pending approval`)
              : lbl('可至課程大廳申請加選', '可至课程大厅申请加选', 'Browse Course Hall to enroll')}
          </div>
        </div>
      </div>

      {viewMode === 'transcript' ? (
        <section className="card card-pad">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <div>
              <h2 className="section-title" style={{ fontSize: 21 }}>
                {t('transcript')}
              </h2>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{lbl('課程代碼', '课程代码', 'Code')}</th>
                  <th>{lbl('課程名稱', '课程名称', 'Course')}</th>
                  <th>{lbl('影片進度', '视频进度', 'Progress')}</th>
                  <th>{lbl('累計時數', '累计时数', 'Study Time')}</th>
                  <th>{lbl('作業狀態', '作业状态', 'Assignment')}</th>
                  <th>{lbl('核發學分', '核发学分', 'Credits')}</th>
                  <th>{lbl('核發時間', '核发时间', 'Awarded')} ({user?.timezone})</th>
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
                      {!rec.allowCreditAward ? (
                        <span className="badge badge-neutral">{lbl('旁聽不計分', '旁听不计分', 'Audit')}</span>
                      ) : rec.creditAwarded ? (
                        <span className="badge badge-emerald mono">
                          <Award size={12} /> +{rec.creditsEarned}
                        </span>
                      ) : (
                        <span className="text-muted mono">0 / {rec.creditsPossible ?? rec.credits}</span>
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
        </section>
      ) : (
        /* Enrolled Courses Grid */
        <section>
          <div className="section-header">
            <div>
              <h2 className="section-title">{t('myCourses')}</h2>
              <p className="section-subtitle">{t('thresholdHint', { pct: 80 })}</p>
            </div>
            {onOpenHall && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenHall}>
                <Compass size={15} />
                {lbl('前往課程大廳選課', '前往课程大厅选课', 'Browse Course Hall')}
              </button>
            )}
          </div>

          {pendingApplications.length > 0 && (
            <div className="notice-box" style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <span className="flex-gap">
                <Clock size={15} />
                {lbl(
                  `您有 ${pendingApplications.length} 門課程的選課申請審核中：${pendingApplications.map((c) => c.code).join('、')}`,
                  `您有 ${pendingApplications.length} 门课程的选课申请审核中：${pendingApplications.map((c) => c.code).join('、')}`,
                  `${pendingApplications.length} course application(s) pending review: ${pendingApplications.map((c) => c.code).join(', ')}`
                )}
              </span>
              {onOpenHall && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenHall}>
                  {lbl('查看申請進度', '查看申请进度', 'View Status')}
                </button>
              )}
            </div>
          )}

          {enrolledCourses.length === 0 ? (
            <div className="card card-pad" style={{ textAlign: 'center', padding: '42px 24px' }}>
              <h3 style={{ marginBottom: 8 }}>
                {lbl('您目前尚未有已核准的修讀課程', '您目前尚未有已核准的修读课程', 'No enrolled courses yet')}
              </h3>
              <p className="text-secondary" style={{ marginBottom: 16 }}>
                {lbl(
                  '請前往「課程大廳」瀏覽學院開設課程並送出選課申請。',
                  '请前往「课程大厅」浏览学院开设课程并提交选课申请。',
                  'Visit the Course Hall to browse available courses and apply.'
                )}
              </p>
              {onOpenHall && (
                <button type="button" className="btn btn-primary" onClick={onOpenHall}>
                  <Compass size={16} /> {lbl('前往課程大廳', '前往课程大厅', 'Open Course Hall')}
                </button>
              )}
            </div>
          ) : (
            <div className="course-grid">
              {enrolledCourses.map((course) => {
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
                        {!prog.allowCreditAward ? (
                          <span className="badge badge-neutral">{lbl('旁聽修讀', '旁听修读', 'Audit')}</span>
                        ) : awarded ? (
                          <span className="badge badge-emerald">
                            <CheckCircle2 size={12} />
                            {t('creditAwarded')} (+{prog.creditsEarned})
                          </span>
                        ) : (
                          <span className="badge badge-gold">
                            <Award size={12} />
                            {prog.creditsPossible ?? course.credits} {t('creditsUnit')}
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
                          {course.instructor_name} · {course.lesson_count} {lbl('單元', '单元', 'Lessons')}
                        </div>
                      </div>

                      {(() => {
                        const desc = cleanStudentCourseDescription(pickField(course, 'description'));
                        return desc ? (
                          <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', flex: 1, whiteSpace: 'pre-wrap' }}>
                            {desc}
                          </p>
                        ) : null;
                      })()}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto', paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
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
          )}
        </section>
      )}
    </div>
  );
}
