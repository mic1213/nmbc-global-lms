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
import { cleanStudentCourseDescription, getCategoryColor } from '../utils/categoryColors.js';

const TRACK_LABELS = {
  AUD: { 'zh-TW': '旁聽生', 'zh-CN': '旁听生', en: 'Audit' },
  BACH: { 'zh-TW': '學士生', 'zh-CN': '学士生', en: 'Bachelor' },
  MAST: { 'zh-TW': '碩士生', 'zh-CN': '硕士生', en: 'Master' },
  DOC: { 'zh-TW': '博士生', 'zh-CN': '博士生', en: 'Doctor' },
};

export default function CourseHall({ user, onOpenCourse }) {
  const { lang, pickField } = useI18n();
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
  const [toast, setToast] = useState('');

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
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const handleApplySubmit = async (e) => {
    e.preventDefault();
    if (!applyModal) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/courses/${applyModal.id}/apply`, {
        method: 'POST',
        body: { apply_reason: applyReason },
      });
      setApplyModal(null);
      setApplyReason('');
      await loadCourses();
      showToast('已送出選課申請！教務後台審核核准後，即可立即進入教室上課。');
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (courseId) => {
    if (!confirm('確定撤回此門課的選課申請？')) return;
    await apiFetch(`/api/courses/${courseId}/apply`, { method: 'DELETE' });
    await loadCourses();
    showToast('已撤回選課申請。');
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
      const hay = `${c.code} ${c.title_zh_tw} ${c.title_zh_cn} ${c.title_en} ${c.instructor_name} ${c.category || ''}`.toLowerCase();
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
          <span className="badge badge-crimson" style={{ marginBottom: 10 }}>課程大廳目前關閉中</span>
          <h1 className="section-title" style={{ marginBottom: 10 }}>目前非開放選課期間</h1>
          <p className="section-subtitle" style={{ margin: '0 auto', maxWidth: 480, lineHeight: 1.75 }}>
            教務處目前已暫時關閉「課程大廳」瀏覽與加選功能。您已核准修讀的課程不受影響，請直接前往「我的課程」繼續上課與繳交作業。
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
            <div className="flex-gap" style={{ marginBottom: 6 }}>
              <span className="badge badge-navy">
                <Compass size={13} />
                課程大廳 · Course Hall
              </span>
              <span className="badge badge-gold">
                您的學籍：{user?.level_code} · {userTrackName}
              </span>
            </div>
            <h1 className="section-title">NMBC 課程大廳與線上選課</h1>
            <p className="section-subtitle">
              選課核准後可進入教室。想看錄影，請勾選「只看有影片的課」。
            </p>
          </div>
          <div style={{ minWidth: 260, flex: '0 1 320px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--ink-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="搜尋課程名稱、代碼、講師…"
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
              全部分類
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`btn btn-sm ${categoryFilter === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: '全部狀態' },
              { id: 'ENROLLED', label: '已核准修課' },
              { id: 'AVAILABLE', label: '尚未選修' },
              { id: 'PENDING', label: '審核中' },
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
            目前顯示 <strong>{filtered.length}</strong> 門課程（🎬 已有影片 {filtered.filter((c) => Number(c.video_lesson_count || 0) > 0).length} 門）
            {bachelorDoneCount > 0 && ` · 🎓 學士已修排除 ${bachelorDoneCount} 門`}
          </span>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13.5, padding: '6px 10px' }}>
              <input type="checkbox" checked={videoOnly} onChange={(e) => setVideoOnly(e.target.checked)} />
              <span>只看有影片的課</span>
            </label>
            {bachelorDoneCount > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13.5, padding: '6px 10px' }}>
                <input type="checkbox" checked={hideBachelorDone} onChange={(e) => setHideBachelorDone(e.target.checked)} />
                <span>隱藏學士已修過的課</span>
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
              清除搜尋與篩選
            </button>
          </div>
        </div>
      </section>

      {toast && (
        <div className="alert-emerald" style={{ marginBottom: 18 }}>
          {toast}
        </div>
      )}

      {loading ? (
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          載入課程大廳中…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
          找不到符合篩選條件的課程。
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
            const catColor = getCategoryColor(categoryName);
            const cleanDesc = cleanStudentCourseDescription(pickField(course, 'description'));

            return (
              <article key={course.id} className="course-card" style={isBachDone ? { opacity: 0.78 } : undefined}>
                <div className="course-cover-wrap">
                  <img src={course.cover_image || '/covers/cover-1.svg'} alt={pickField(course, 'title')} />
                  <div className="course-cover-badges">
                    <span className="badge mono" style={{ background: 'rgba(16,34,59,0.88)', color: '#f3dfb8' }}>
                      {course.code} · {categoryName}
                    </span>
                    <span className="badge badge-gold">
                      <Award size={12} />
                      {course.credits} 學分
                    </span>
                  </div>
                </div>

                <div className="course-body">
                  <div>
                    <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 18, lineHeight: 1.35 }}>
                      {pickField(course, 'title')}
                    </h3>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }} className="flex-gap">
                      <span>{course.instructor_name}</span>
                      <span>· {course.lesson_count} 單元</span>
                      <span className="flex-gap" style={{ gap: 3 }}>
                        <Users size={12} /> {course.enrolled_count || 0} 人修課
                      </span>
                    </div>
                  </div>

                  {cleanDesc && (
                    <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', flex: 1 }}>
                      {cleanDesc}
                    </p>
                  )}

                  {/* Category & Status Area */}
                  <div style={{ paddingTop: 8, marginTop: 'auto', borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>課程分類：</span>
                      <span
                        className="badge"
                        style={{ fontSize: 11.5, background: catColor.badgeBg, color: catColor.badgeFg }}
                      >
                        {categoryName}
                      </span>
                      {Number(course.video_lesson_count || 0) > 0 && (
                        <span className="badge badge-emerald" style={{ fontSize: 11.5 }}>
                          🎬 {course.video_lesson_count} 堂錄影
                        </span>
                      )}
                      {isBachDone && (
                        <span className="badge badge-gold" style={{ fontSize: 11.5 }}>
                          🎓 學士已修過（碩士排除）
                        </span>
                      )}
                    </div>

                    {isRejected && course.enrollment?.review_note && (
                      <div className="alert-crimson" style={{ fontSize: 12.5, padding: '8px 10px' }}>
                        <AlertCircle size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
                        教務審核回覆：{course.enrollment.review_note}
                      </div>
                    )}

                    {/* Action Area */}
                    {isBachDone ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> 學士階段已修過・碩士自動排除重複選課
                      </button>
                    ) : isEnrolled ? (
                      <button
                        type="button"
                        className="btn btn-emerald"
                        style={{ width: '100%' }}
                        onClick={() => onOpenCourse(course.id)}
                      >
                        <CheckCircle2 size={15} />
                        已核准修課・進入教室上課
                        <ArrowRight size={15} />
                      </button>
                    ) : isPending ? (
                      <div className="flex-gap" style={{ width: '100%' }}>
                        <span className="badge badge-gold" style={{ flex: 1, justifyContent: 'center', padding: '8px 10px' }}>
                          <Clock size={14} /> 選課申請審核中
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleWithdraw(course.id)}
                        >
                          撤回
                        </button>
                      </div>
                    ) : !course.allow_self_apply ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> 僅限教務處指派修課
                      </button>
                    ) : !course.eligible_by_level ? (
                      <button type="button" className="btn btn-secondary" disabled style={{ width: '100%' }}>
                        <Lock size={14} /> 僅限 {allowed.map(trackLabel).join('／')} 修讀
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        onClick={() => {
                          setApplyModal(course);
                          setApplyReason('');
                        }}
                      >
                        <Send size={14} />
                        {isRejected || isRevoked ? '重新申請選課' : '申請選課'}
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
                <h3>申請選課：{applyModal.code}</h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {pickField(applyModal, 'title')}（{applyModal.credits} 學分）
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setApplyModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleApplySubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="notice-box">
                送出選課申請後，教務處將於後台審核您的學籍（<strong>{userTrackName}</strong>）與修課資格；核准後系統會自動開通本課程的加密影片教室與作業繳交權限。
              </div>
              <div className="form-field">
                <label className="form-label">選課動機或備註（選填）</label>
                <textarea
                  className="textarea"
                  placeholder="例如：希望裝備聖經領導原則並應用在目前職場團隊管理中…"
                  value={applyReason}
                  onChange={(e) => setApplyReason(e.target.value)}
                />
              </div>
              <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setApplyModal(null)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  <BookOpen size={15} />
                  {submitting ? '送出申請中…' : '確認送出選課申請'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
