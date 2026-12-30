import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';

export default function LearningHome({ user, onOpenCourse, onNavigateView }) {
  const { lang, t, pickField } = useI18n();
  const [courses, setCourses] = useState([]);
  const [gradData, setGradData] = useState(null);
  const [loading, setLoading] = useState(true);

  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);

  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    Promise.all([apiFetch('/api/courses'), apiFetch('/api/progress/transcript')])
      .then(([cRes, tRes]) => {
        if (!live) return;
        setCourses(cRes.courses || []);
        setGradData(tRes);
      })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [attempt]);

  if (failed) return <main className="container learning" role="alert">
    <p>{lbl('無法載入修課資料，請確認網路連線。','无法加载修课资料，请确认网络连接。','Unable to load courses. Check your connection.')}</p>
    <button className="btn btn-primary" onClick={() => retry(n => n+1)}>{lbl('重新載入','重新加载','Retry')}</button>
  </main>;

  if (loading) {
    return (
      <div className="container learning" style={{ color: 'var(--ink-muted)' }}>
        {lbl('載入學習首頁中…', '加载学习首页中…', 'Loading learning home…')}
      </div>
    );
  }

  const enrolled = courses.filter((c) => c.enrollment?.status === 'ENROLLED');
  const pendingCount = courses.filter((c) => c.enrollment?.status === 'PENDING').length;

  const focusCourse =
    enrolled.find((c) => Number(c.progress?.courseWatchPercent || 0) > 0 && Number(c.progress?.courseWatchPercent || 0) < 100) ||
    enrolled.find((c) => Number(c.lesson_count)>0 && !Number(c.progress?.courseWatchPercent)) ||
    enrolled[0];

  const focusPct = Math.round(focusCourse?.progress?.courseWatchPercent || 0);
  const grad = gradData?.graduation || {};
  const allowCredits = grad.allowCreditAward !== false;
  const earnedVal = allowCredits ? Number(grad.earnedCredits || 0) : Number(((grad.totalStudySeconds || 0) / 3600).toFixed(1));
  const targetVal = allowCredits ? Number(grad.requiredCredits || 0) : Number(grad.minStudyHours || 0);

  const cleanTitle = (c) =>
    String(pickField(c, 'title') || '')
      .replace(/^\d+\.\s*/, '')
      .replace(/（\d{4}_\d+：(.+)）/, ' · $1');

  return (
    <main className="container learning">
      <h1 style={{ fontFamily: 'var(--font-serif)' }}>{lbl('學習首頁', '学习首页', 'Learning home')}</h1>

      <section className="focus-course">
        {focusCourse ? (
          <>
            <small>
              {focusCourse.code}　·　{lbl('共', '共', '')} {focusCourse.lesson_count || 0} {lbl('單元', '单元', 'Lessons')}
            </small>
            <h2>{cleanTitle(focusCourse)}</h2>
            {Number(focusCourse.lesson_count) > 0 && <>
              <p>{lbl('課程進度', '课程进度', 'Course progress')} · {focusPct}%</p>
              <progress aria-label={lbl('課程進度', '课程进度', 'Course progress')} max="100" value={focusPct} />
            </>}
            <button type="button" className="btn" onClick={() => onOpenCourse(focusCourse.id)}>
              {focusPct >= 100 ? lbl('複習課程 →','复习课程 →','Review course →') : focusPct > 0
                ? lbl('繼續上課 →', '继续上课 →', 'Resume course →')
                : lbl('進入教室 →', '进入教室 →', 'Open classroom →')}
            </button>
          </>
        ) : (
          <>
            <h2>{lbl('尚無已核准課程', '暂无已核准课程', 'No approved courses yet')}</h2>
            <button type="button" className="btn" onClick={() => onNavigateView('hall')}>
              {t('courseHall') || lbl('課程大廳', '课程大厅', 'Course Hall')} →
            </button>
          </>
        )}
      </section>

      <div className="overview">
        <button type="button" className="card" onClick={() => onNavigateView('dashboard')}>
          {t('myCourses')}
          <strong>{enrolled.length}</strong>
        </button>
        <button type="button" className="card" onClick={() => onNavigateView('hall')}>
          {lbl('審核中', '审核中', 'Pending')}
          <strong>{pendingCount}</strong>
        </button>
        <button type="button" className="card" onClick={() => onNavigateView('transcript')}>
          {allowCredits ? lbl('已修學分', '已修学分', 'Credits') : lbl('時數', '时数', 'Hours')}
          <strong style={allowCredits && grad.creditsMet ? { color: 'var(--emerald)' } : undefined}>
            {earnedVal}
            {targetVal ? ` / ${targetVal}` : ''}
          </strong>
        </button>
      </div>

      <div className="shelf-title">
        <h2>{t('myCourses')}</h2>
        <button type="button" className="btn btn-ghost" onClick={() => onNavigateView('hall')}>
          {lbl('課程大廳', '课程大厅', 'Course Hall')} →
        </button>
      </div>

      {enrolled.length === 0 ? (
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          {lbl('目前尚無已核准的課程，請前往「課程大廳」申請選課。', '目前暂无已核准的课程，请前往「课程大厅」申请选课。', 'No enrolled courses yet. Visit Course Hall to apply.')}
        </div>
      ) : (
        <div className="shelf">
          {enrolled.map((c, idx) => {
            const pct = Math.round(c.progress?.courseWatchPercent || 0);
            return (
              <button key={c.id} type="button" className="card" onClick={() => onOpenCourse(c.id)}>
                <span className="spine">{String(idx + 1).padStart(2, '0')}</span>
                <span>
                  <b>{String(pickField(c, 'title') || '').replace(/^\d+\.\s*/, '')}</b>
                  <small>
                    {c.code} · {c.credits} {lbl('學分', '学分', 'Credits')} · {lbl('進度', '进度', 'Progress')} {pct}%
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
