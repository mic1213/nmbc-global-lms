import React, { useEffect, useState } from 'react';
import {
  Search,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Lock,
  Send,
  Users,
  X,
  AlertCircle,
  ArrowRight,
  Compass,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { cleanStudentCourseDescription, getCategoryColor, translateCategory } from '../utils/categoryColors.js';

const TRACK_LABELS = {
  AUD: { 'zh-TW': '旁聽生', 'zh-CN': '旁听生', en: 'Audit' },
  BACH: { 'zh-TW': '學士生', 'zh-CN': '学士生', en: 'Bachelor' },
  MAST: { 'zh-TW': '碩士生', 'zh-CN': '硕士生', en: 'Master' },
  DOC: { 'zh-TW': '博士生', 'zh-CN': '博士生', en: 'Doctor' },
};

export default function CourseHall({ user, onOpenCourse }) {
  const { lang, pickField, t } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const [courses, setCourses] = useState([]);
  const [courseHallEnabled, setCourseHallEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [videoOnly, setVideoOnly] = useState(false);
  const [hideBachelorDone, setHideBachelorDone] = useState(false);
  const [applyModal, setApplyModal] = useState(null); // course object
  const [applyReason, setApplyReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmWithdrawId, setConfirmWithdrawId] = useState(null);
  const [toast, setToast] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadCourses = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/courses');
      setCourses(res.courses || []);
      setCourseHallEnabled(res.courseHallEnabled !== false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCourses();
  }, []);

  const showToast = (msg) => {
    setErrorMsg('');
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const handleApplySubmit = async (e) => {
    e.preventDefault();
    if (!applyModal) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await apiFetch(`/api/courses/${applyModal.id}/apply`, {
        method: 'POST',
        body: { apply_reason: applyReason },
      });
      setApplyModal(null);
      setApplyReason('');
      await loadCourses();
      showToast(
        lbl(
          '已送出選課申請，待教務處審核核准即可進入教室上課。',
          '已提交选课申请，待教务处审核核准即可进入教室上课。',
          'Application submitted. Once approved, you can enter the classroom.'
        )
      );
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (courseId) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/courses/${courseId}/apply`, { method: 'DELETE' });
      setConfirmWithdrawId(null);
      await loadCourses();
      showToast(lbl('已撤回選課申請。', '已撤回选课申请。', 'Application withdrawn.'));
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const trackLabel = (code) => TRACK_LABELS[code]?.[lang] || TRACK_LABELS[code]?.['zh-TW'] || code;

  const publishedCourses = courses.filter((c) => c.is_published !== false);
  const categories = Array.from(new Set(publishedCourses.map((c) => (c.category || '核心課程').trim()).filter(Boolean)));
  const bachelorDoneCount = publishedCourses.filter((c) => c.bachelor_completed).length;

  const filtered = publishedCourses.filter((c) => {
    if (videoOnly && !(Number(c.video_lesson_count || 0) > 0)) return false;
    if (hideBachelorDone && c.bachelor_completed) return false;
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${c.code} ${c.title_zh_tw} ${c.title_zh_cn} ${c.title_en} ${c.instructor_name} ${c.category || ''} ${translateCategory(c.category, lang)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const cat = (c.category || '核心課程').trim();
    if (categoryFilter !== 'ALL' && cat !== categoryFilter) {
      return false;
    }
    const st = c.enrollment?.status || 'NOT_ENROLLED';
    if (statusFilter === 'ENROLLED' && st !== 'ENROLLED') return false;
    if (statusFilter === 'PENDING' && st !== 'PENDING') return false;
    if (statusFilter === 'AVAILABLE' && (st === 'ENROLLED' || st === 'PENDING' || c.bachelor_completed)) return false;
    return true;
  });

  const userTrackName =
    lang === 'en' ? user?.level_name_en : lang === 'zh-CN' ? user?.level_name_zh_cn : user?.level_name_zh_tw;

  if (!loading && !courseHallEnabled) {
    return (
      <div className="container main-content">
        <section className="card card-pad" style={{ maxWidth: 640, margin: '24px auto', textAlign: 'center', padding: '40px 28px' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>🔒</div>
          <span className="badge badge-crimson" style={{ marginBottom: 10 }}>
            {lbl('課程大廳目前關閉中', '课程大厅目前关闭中', 'Course Hall Closed')}
          </span>
          <h1 className="section-title" style={{ marginBottom: 10 }}>
            {lbl('目前非開放選課期間', '目前非开放选课期间', 'Enrollment is currently closed')}
          </h1>
          <p className="section-subtitle" style={{ margin: '0 auto', maxWidth: 480, lineHeight: 1.75 }}>
            {lbl(
              '您已核准修讀的課程不受影響，請直接前往「我的課程」繼續上課。',
              '您已核准修读的课程不受影响，请直接前往「我的课程」继续上课。',
              'Your approved courses are unaffected. Go to My Courses to continue studying.'
            )}
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="container main-content">
      {/* Header Banner */}
      <section className="card card-pad" style={{ marginBottom: 22 }}>
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div className="flex-gap" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
              <span className="badge badge-gold">
                <Compass size={13} />
                {lbl('您的學籍：', '您的学籍：', 'Track: ')}{user?.level_code} · {userTrackName}
              </span>
            </div>
            <h1 className="section-title">{lbl('課程大廳', '课程大厅', 'Course Hall')}</h1>
          </div>
          <div style={{ minWidth: 240, flex: '0 1 320px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--ink-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder={lbl('搜尋課程名稱、代碼、講師…', '搜索课程名称、代码、讲师…', 'Search course title, code, instructor…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Category & Status Filter Bar */}
        <div className="flex-between" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-hairline)', flexWrap: 'wrap', gap: 10 }}>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${categoryFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCategoryFilter('ALL')}
            >
              {lbl('全部分類', '全部分类', 'All Categories')}
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`btn btn-sm ${categoryFilter === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {translateCategory(cat, lang)}
              </button>
            ))}
          </div>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: lbl('全部狀態', '全部状态', 'All Statuses') },
              { id: 'ENROLLED', label: lbl('已核准修課', '已核准修课', 'Enrolled') },
              { id: 'AVAILABLE', label: lbl('尚未選修', '尚未选修', 'Available') },
              { id: 'PENDING', label: lbl('審核中', '审核中', 'Pending') },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                className={`btn btn-sm ${statusFilter === s.id ? 'btn-emerald' : 'btn-ghost'}`}
                onClick={() => setStatusFilter(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-between" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-hairline)', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            {lbl(
              `目前顯示 ${filtered.length} 門課程（🎬 已有影片 ${filtered.filter((c) => Number(c.video_lesson_count || 0) > 0).length} 門）`,
              `目前显示 ${filtered.length} 门课程（🎬 已有视频 ${filtered.filter((c) => Number(c.video_lesson_count || 0) > 0).length} 门）`,
              `Showing ${filtered.length} courses (🎬 ${filtered.filter((c) => Number(c.video_lesson_count || 0) > 0).length} with videos)`
            )}
            {bachelorDoneCount > 0 &&
              ` · 🎓 ${lbl(`學士已修排除 ${bachelorDoneCount} 門`, `学士已修排除 ${bachelorDoneCount} 门`, `${bachelorDoneCount} completed in Bachelor`)}`}
          </span>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13.5, padding: '6px 10px' }}>
              <input type="checkbox" checked={videoOnly} onChange={(e) => setVideoOnly(e.target.checked)} />
              <span>{lbl('只看有影片的課', '只看有视频的课', 'Videos only')}</span>
            </label>
            {bachelorDoneCount > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13.5, padding: '6px 10px' }}>
                <input type="checkbox" checked={hideBachelorDone} onChange={(e) => setHideBachelorDone(e.target.checked)} />
                <span>{lbl('隱藏學士已修過的課', '隐藏学士已修过的课', 'Hide Bachelor completed')}</span>
              </label>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSearch('');
                setCategoryFilter('ALL');
                setStatusFilter('ALL');
                setVideoOnly(false);
                setHideBachelorDone(false);
              }}
            >
              {lbl('清除篩選', '清除筛选', 'Clear Filters')}
            </button>
          </div>
        </div>
      </section>

      {toast && (
        <div className="alert-emerald" style={{ marginBottom: 18 }}>
          {toast}
        </div>
      )}
      {errorMsg && (
        <div className="alert-crimson" style={{ marginBottom: 18 }}>
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          {lbl('載入課程大廳中…', '加载课程大厅中…', 'Loading courses…')}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          {lbl('找不到符合篩選條件的課程。', '找不到符合筛选条件的课程。', 'No matching courses found.')}
        </div>
      ) : (
        <div className="course-grid">
          {filtered.map((course) => {
            const st = course.enrollment?.status || 'NOT_ENROLLED';
            const isEnrolled = st === 'ENROLLED';
            const isPending = st === 'PENDING';
            const isRejected = st === 'REJECTED';
            const isRevoked = st === 'REVOKED';
            const isBachDone = Boolean(course.bachelor_completed);
            const allowed = course.allowed_level_codes || [];
            const categoryName = (course.category || '核心課程').trim();
            const catLabel = translateCategory(categoryName, lang);
            const catColor = getCategoryColor(categoryName);
            const cleanDesc = cleanStudentCourseDescription(pickField(course, 'description'));

            return (
              <article key={course.id} className="course-card" style={isBachDone ? { opacity: 0.78 } : undefined}>
                <div className="course-cover-wrap">
                  <img src={course.cover_image || '/covers/cover-1.svg'} alt={pickField(course, 'title')} />
                  <div className="course-cover-badges">
                    <span className="badge mono" style={{ background: 'rgba(16,34,59,0.88)', color: '#f3dfb8' }}>
                      {course.code} · {catLabel}
                    </span>
                    <span className="badge badge-gold">
                      <Award size={12} />
                      {course.credits} {t('creditsUnit')}
                    </span>
                  </div>
                </div>

                <div className="course-body">
                  <div>
                    <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 18, lineHeight: 1.35 }}>
                      {pickField(course, 'title')}
                    </h3>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4, flexWrap: 'wrap' }} className="flex-gap">
                      <span>{course.instructor_name}</span>
                      <span>· {course.lesson_count} {lbl('單元', '单元', 'Lessons')}</span>
                      <span className="flex-gap" style={{ gap: 3 }}>
                        <Users size={12} /> {course.enrolled_count || 0} {lbl('人修課', '人修课', 'enrolled')}
                      </span>
                    </div>
                  </div>

                  {cleanDesc && (
                    <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', flex: 1, whiteSpace: 'pre-wrap' }}>
                      {cleanDesc}
                    </p>
                  )}

                  {/* Category & Status Area */}
                  <div style={{ paddingTop: 8, marginTop: 'auto', borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{lbl('課程分類：', '课程分类：', 'Category:')}</span>
                      <span
                        className="badge"
                        style={{ fontSize: 11.5, background: catColor.badgeBg, color: catColor.badgeFg }}
                      >
                        {catLabel}
                      </span>
                      {Number(course.video_lesson_count || 0) > 0 && (
                        <span className="badge badge-emerald" style={{ fontSize: 11.5 }}>
                          🎬 {course.video_lesson_count} {lbl('堂錄影', '堂录像', 'videos')}
                        </span>
                      )}
                      {isBachDone && (
                        <span className="badge badge-gold" style={{ fontSize: 11.5 }}>
                          🎓 {lbl('學士已修過', '学士已修过', 'Completed in Bachelor')}
                        </span>
                      )}
                    </div>

                    {isRejected && course.enrollment?.review_note && (
                      <div className="alert-crimson" style={{ fontSize: 12.5, padding: '8px 10px' }}>
                        <AlertCircle size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
                        {lbl('教務審核回覆：', '教务审核回复：', 'Review note: ')}{course.enrollment.review_note}
                      </div>
                    )}

                    {/* Action Area */}
                    {isBachDone ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> {lbl('學士階段已修過', '学士阶段已修过', 'Already completed in Bachelor')}
                      </button>
                    ) : isEnrolled ? (
                      <button
                        type="button"
                        className="btn btn-emerald"
                        style={{ width: '100%' }}
                        onClick={() => onOpenCourse(course.id)}
                      >
                        <CheckCircle2 size={15} />
                        {lbl('已核准修課・進入教室上課', '已核准修课・进入教室上课', 'Enrolled · Enter Classroom')}
                        <ArrowRight size={15} />
                      </button>
                    ) : isPending ? (
                      confirmWithdrawId === course.id ? (
                        <div className="flex-gap" style={{ width: '100%' }}>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{ flex: 1 }}
                            onClick={() => handleWithdraw(course.id)}
                          >
                            {lbl('確認撤回', '确认撤回', 'Confirm Withdraw')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setConfirmWithdrawId(null)}
                          >
                            {t('cancelBtn')}
                          </button>
                        </div>
                      ) : (
                        <div className="flex-gap" style={{ width: '100%' }}>
                          <span className="badge badge-gold" style={{ flex: 1, justifyContent: 'center', padding: '8px 10px' }}>
                            <Clock size={14} /> {lbl('選課申請審核中', '选课申请审核中', 'Pending Review')}
                          </span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setConfirmWithdrawId(course.id)}
                          >
                            {lbl('撤回', '撤回', 'Withdraw')}
                          </button>
                        </div>
                      )
                    ) : !course.allow_self_apply ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> {lbl('僅限教務處指派修課', '仅限教务处指派修课', 'Assigned by Registrar Only')}
                      </button>
                    ) : !course.eligible_by_level ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> {lbl(`僅限 ${allowed.map(trackLabel).join('／')} 修讀`, `仅限 ${allowed.map(trackLabel).join('／')} 修读`, `${allowed.map(trackLabel).join(' / ')} only`)}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        onClick={() => {
                          setApplyModal(course);
                          setApplyReason('');
                          setErrorMsg('');
                        }}
                      >
                        <Send size={14} />
                        {isRejected || isRevoked
                          ? lbl('重新申請選課', '重新申请选课', 'Reapply')
                          : lbl('申請選課', '申请选课', 'Apply to Enroll')}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Apply Course Modal */}
      {applyModal && (
        <div className="modal-backdrop" onClick={() => setApplyModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{lbl('申請選課：', '申请选课：', 'Apply: ')}{applyModal.code}</h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {pickField(applyModal, 'title')}（{applyModal.credits} {t('creditsUnit')}）
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setApplyModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleApplySubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="notice-box">
                {lbl(
                  '送出選課申請後，待教務處審核核准即可進入教室上課。',
                  '提交选课申请后，待教务处审核核准即可进入教室上课。',
                  'Submit your application for Academic Affairs approval. Once approved, you can enter the classroom.'
                )}
              </div>
              {errorMsg && <div className="alert-crimson">{errorMsg}</div>}
              <div className="form-field">
                <label className="form-label">{lbl('選課動機或備註（選填）', '选课动机或备注（选填）', 'Note / Motivation (Optional)')}</label>
                <textarea
                  className="textarea"
                  placeholder={lbl(
                    '例如：希望裝備聖經領導原則並應用在目前職場團隊管理中…',
                    '例如：希望装备圣经领导原则并应用在目前职场团队管理中…',
                    'Optional note for your enrollment application…'
                  )}
                  value={applyReason}
                  onChange={(e) => setApplyReason(e.target.value)}
                />
              </div>
              <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setApplyModal(null)}>
                  {t('cancelBtn')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  <BookOpen size={15} />
                  {submitting
                    ? lbl('送出申請中…', '提交申请中…', 'Submitting…')
                    : lbl('確認送出選課申請', '确认提交选课申请', 'Submit Application')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
