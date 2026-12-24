import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  ExternalLink,
  Search,
  MessageSquare,
  Award,
  Eye,
  X,
  Send,
  RotateCcw,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, withAuthQuery } from '../utils/api.js';
import { formatDateTimeInTz, getCountryMeta } from '../utils/timezone.js';

const QUICK_FEEDBACKS = [
  '反思深刻且能緊密結合職場與教會實務，論述條理清晰，予以高分通過！',
  '內容完整達標，看見你在課程中的真實領受，鼓勵持續在職場中實踐見證。',
  '架構良好，建議再補充具體的經文出處與個人職場應用案例後重新提交。',
];

export default function TeacherDashboard({ user }) {
  const { lang } = useI18n();
  const [submissions, setSubmissions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');

  // Selected submission for full reading & teacher feedback grading
  const [selected, setSelected] = useState(null);
  const [score, setScore] = useState('92');
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/assignments/teacher/list');
      setSubmissions(res.submissions || []);
      setCourses(res.courses || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const stats = useMemo(() => {
    const pending = submissions.filter((s) => s.status === 'SUBMITTED').length;
    const approved = submissions.filter((s) => s.status === 'APPROVED').length;
    const revision = submissions.filter((s) => s.status === 'NEEDS_REVISION').length;
    const scored = submissions.filter((s) => s.score !== null && s.score !== undefined);
    const avg = scored.length
      ? (scored.reduce((sum, s) => sum + Number(s.score), 0) / scored.length).toFixed(1)
      : '—';
    return { pending, approved, revision, avg, total: submissions.length };
  }, [submissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (courseFilter && String(s.course_id) !== String(courseFilter)) return false;
      if (q) {
        const hay = `${s.student_name} ${s.student_code} ${s.course_code} ${s.course_title_zh_tw} ${s.content_text || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [submissions, statusFilter, courseFilter, search]);

  const openReview = (sub) => {
    setSelected(sub);
    setScore(sub.score !== null && sub.score !== undefined ? String(sub.score) : '92');
    setFeedback(sub.feedback || '');
  };

  const handleGrade = async (nextStatus) => {
    if (!selected) return;
    setSaving(true);
    setNotice('');
    try {
      const res = await apiFetch(`/api/assignments/${selected.id}/grade`, {
        method: 'POST',
        body: {
          status: nextStatus,
          score: score === '' ? null : Number(score),
          feedback: feedback.trim(),
        },
      });
      await loadData();
      setSelected(null);
      if (nextStatus === 'APPROVED') {
        setNotice(
          res.creditResult?.creditAwarded
            ? `✅ 已批改通過並儲存教師回饋！「${selected.student_name}」影片與作業皆達標，系統已自動核發 ${res.creditResult.creditsEarned} 學分。`
            : `✅ 已批改通過並儲存教師回饋給「${selected.student_name}」（待學生影片觀看達標後將自動核發學分）。`
        );
      } else {
        setNotice(`↩️ 已退回「${selected.student_name}」的作業並附上教師回饋，學生登入後可立即查看並補交。`);
      }
    } catch (err) {
      setNotice(`⚠️ 批改失敗：${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const renderStatus = (st) => {
    if (st === 'APPROVED') {
      return (
        <span className="badge badge-emerald">
          <CheckCircle2 size={12} /> 已通過
        </span>
      );
    }
    if (st === 'NEEDS_REVISION') {
      return (
        <span className="badge badge-crimson">
          <AlertCircle size={12} /> 需修改補交
        </span>
      );
    }
    return (
      <span className="badge badge-gold">
        <Clock size={12} /> 待批改
      </span>
    );
  };

  return (
    <div className="container" style={{ paddingTop: 28, paddingBottom: 60 }}>
      <div className="flex-between" style={{ marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="flex-gap" style={{ marginBottom: 6 }}>
            <span className="badge badge-navy">👨‍🏫 教師專屬工作台</span>
            <span className="badge badge-gold">{user?.full_name}</span>
          </div>
          <h1 className="section-title">教師作業批改與回饋系統</h1>
          <p className="section-subtitle">
            集中檢閱全球學員繳交的線上文字作業與附件檔案、填寫專屬教師回饋評語，核准通過後將自動聯動學分核發。
          </p>
        </div>
      </div>

      {notice && (
        <div className={notice.startsWith('⚠️') ? 'alert-crimson' : 'alert-emerald'} style={{ marginBottom: 18 }}>
          {notice}
        </div>
      )}

      {/* KPI Summary */}
      <div className="kpi-grid" style={{ marginBottom: 22 }}>
        <div className="kpi-card">
          <div className="kpi-label">⏳ 待批改作業</div>
          <div className="kpi-value mono" style={{ color: stats.pending > 0 ? 'var(--gold)' : 'var(--navy)' }}>
            {stats.pending}
          </div>
          <div className="kpi-hint">等待教師檢閱與填寫回饋</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">✅ 已批改通過</div>
          <div className="kpi-value mono" style={{ color: 'var(--emerald)' }}>
            {stats.approved}
          </div>
          <div className="kpi-hint">通過後自動檢核學分資格</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">↩️ 退回修改中</div>
          <div className="kpi-value mono" style={{ color: 'var(--crimson)' }}>
            {stats.revision}
          </div>
          <div className="kpi-hint">等待學生依回饋重新提交</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">📊 已評分平均</div>
          <div className="kpi-value mono">{stats.avg}</div>
          <div className="kpi-hint">共 {stats.total} 份作業提交紀錄</div>
        </div>
      </div>

      {/* Filters */}
      <div className="card card-pad" style={{ marginBottom: 18, padding: '14px 18px' }}>
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            {[
              { val: '', label: `全部 (${stats.total})` },
              { val: 'SUBMITTED', label: `⏳ 待批改 (${stats.pending})` },
              { val: 'APPROVED', label: `✅ 已通過 (${stats.approved})` },
              { val: 'NEEDS_REVISION', label: `↩️ 需補交 (${stats.revision})` },
            ].map((item) => (
              <button
                key={item.val}
                type="button"
                className={`btn btn-sm ${statusFilter === item.val ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setStatusFilter(item.val)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ width: 'auto', minWidth: 190 }}
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            >
              <option value="">全部課程</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title_zh_tw}
                </option>
              ))}
            </select>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }} />
              <input
                type="text"
                className="input"
                style={{ paddingLeft: 32, width: 220 }}
                placeholder="搜尋學生姓名、學號或內容…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Submissions Table */}
      <div className="card table-wrap">
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-muted)' }}>載入學生作業清單中…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-muted)' }}>
            目前沒有符合篩選條件的學生作業提交。
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>學生 / 學籍 / 地區</th>
                <th>課程與版本</th>
                <th>上課達標率</th>
                <th>作業內容摘要 / 附件</th>
                <th>批改狀態與教師回饋</th>
                <th style={{ textAlign: 'right' }}>批改操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sub) => {
                const country = getCountryMeta(sub.country_code);
                return (
                  <tr key={sub.id}>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{sub.student_name}</div>
                      <div className="mono text-muted" style={{ fontSize: 12 }}>
                        {sub.student_code} · {sub.level_name_zh_tw || '學員'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        {country.flag} {country.name}
                      </div>
                    </td>
                    <td>
                      <div className="flex-gap" style={{ marginBottom: 4 }}>
                        <span className="badge badge-navy mono">{sub.course_code}</span>
                        <span className="badge badge-neutral mono">v{sub.version}</span>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 600 }}>{sub.course_title_zh_tw}</div>
                      <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                        繳交：{formatDateTimeInTz(sub.submitted_at, user?.timezone, lang)}
                      </div>
                    </td>
                    <td>
                      <span className={`badge mono ${sub.watch_requirement_met ? 'badge-emerald' : 'badge-gold'}`}>
                        {sub.student_watch_percent}% / {sub.required_watch_percent}%
                      </span>
                      {sub.in_person_lesson_count > 0 && (
                        <div style={{ fontSize: 11.5, color: 'var(--emerald)', marginTop: 4 }}>
                          🏫 實體 {sub.in_person_lesson_count}/{sub.total_lesson_count} 堂
                        </div>
                      )}
                      {sub.credit_awarded && (
                        <div style={{ fontSize: 11.5, color: 'var(--emerald)', fontWeight: 600, marginTop: 2 }}>
                          ✓ 已核發學分
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 280 }}>
                      {sub.content_text ? (
                        <div
                          style={{
                            fontSize: 13,
                            color: 'var(--ink-primary)',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            lineHeight: 1.5,
                          }}
                        >
                          {sub.content_text}
                        </div>
                      ) : (
                        <span className="text-muted" style={{ fontSize: 12.5 }}>（僅附件提交）</span>
                      )}
                      {sub.file_name && (
                        <div style={{ marginTop: 6 }}>
                          <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>
                            <FileText size={12} /> {sub.file_name}
                          </span>
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 240 }}>
                      <div className="flex-gap" style={{ marginBottom: 4 }}>
                        {renderStatus(sub.status)}
                        {sub.score !== null && sub.score !== undefined && (
                          <span className="badge badge-gold mono">{sub.score} 分</span>
                        )}
                      </div>
                      {sub.feedback ? (
                        <div
                          style={{
                            fontSize: 12.5,
                            color: 'var(--ink-secondary)',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          💬 {sub.feedback}
                        </div>
                      ) : (
                        <span className="text-muted" style={{ fontSize: 12 }}>尚未填寫教師回饋</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${sub.status === 'SUBMITTED' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => openReview(sub)}
                      >
                        <Eye size={14} />
                        {sub.status === 'SUBMITTED' ? '查看並批改' : '檢視 / 修改回饋'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Full Assignment Viewer & Teacher Feedback Grading Modal */}
      {selected && (
        <div
          className="modal-backdrop"
          onClick={() => !saving && setSelected(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(13, 22, 36, 0.56)',
            zIndex: 80,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 780,
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: 24,
            }}
          >
            <div className="flex-between" style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
              <div>
                <div className="flex-gap" style={{ marginBottom: 6 }}>
                  <span className="badge badge-navy mono">{selected.course_code}</span>
                  <span className="badge badge-neutral mono">v{selected.version}</span>
                  {renderStatus(selected.status)}
                </div>
                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 21, color: 'var(--navy)' }}>
                  學生作業檢閱與教師回饋：{selected.student_name}（{selected.student_code}）
                </h2>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>
                <X size={18} />
              </button>
            </div>

            {/* Student Study Progress Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: 10,
                padding: 12,
                background: 'var(--bg-inset)',
                borderRadius: 8,
                border: '1px solid var(--border-hairline)',
                marginBottom: 16,
                fontSize: 13,
              }}
            >
              <div>
                <div className="text-muted" style={{ fontSize: 11.5 }}>學籍與地區</div>
                <strong>{selected.level_name_zh_tw || '學員'}</strong> · {getCountryMeta(selected.country_code).flag}{' '}
                {getCountryMeta(selected.country_code).name}
              </div>
              <div>
                <div className="text-muted" style={{ fontSize: 11.5 }}>課程完課／實體進度</div>
                <strong className="mono" style={{ color: selected.watch_requirement_met ? 'var(--emerald)' : 'var(--gold)' }}>
                  {selected.student_watch_percent}% / {selected.required_watch_percent}%
                </strong>
                {selected.in_person_lesson_count > 0 && `（含實體 ${selected.in_person_lesson_count} 堂）`}
              </div>
              <div>
                <div className="text-muted" style={{ fontSize: 11.5 }}>繳交時間</div>
                <strong className="mono">{formatDateTimeInTz(selected.submitted_at, user?.timezone, lang)}</strong>
              </div>
            </div>

            {/* Course Assignment Prompt */}
            {selected.assignment_prompt && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-muted)', marginBottom: 6 }}>
                  📋 課程作業題目：{selected.assignment_title || selected.course_title_zh_tw}
                </div>
                <div
                  style={{
                    padding: '10px 14px',
                    background: '#f8f6f0',
                    borderRadius: 8,
                    border: '1px solid var(--border-hairline)',
                    fontSize: 13.5,
                    color: 'var(--ink-secondary)',
                    lineHeight: 1.65,
                  }}
                >
                  {selected.assignment_prompt}
                </div>
              </div>
            )}

            {/* Full Student Submission Content + Attachment */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>
                📄 學生繳交作業全文
              </div>
              <div
                style={{
                  padding: '14px 16px',
                  background: '#ffffff',
                  borderRadius: 8,
                  border: '1px solid var(--border-strong, #cbd5e1)',
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.8,
                  fontSize: 14.5,
                  minHeight: 80,
                }}
              >
                {selected.content_text || '（學生未填寫文字作答，請檢視下方上傳之作業附件）'}
              </div>

              {selected.file_name && (
                <div
                  style={{
                    marginTop: 10,
                    padding: '10px 14px',
                    borderRadius: 8,
                    background: 'var(--navy-soft, #eef3fa)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <div className="flex-gap" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)' }}>
                    <FileText size={16} />
                    <span>學生上傳附件：{selected.file_name}</span>
                  </div>
                  <div className="flex-gap">
                    <a
                      href={withAuthQuery(`/api/assignments/${selected.id}/preview`)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <ExternalLink size={14} /> 線上開啟預覽
                    </a>
                    <a
                      href={withAuthQuery(`/api/assignments/${selected.id}/download`)}
                      className="btn btn-primary btn-sm"
                    >
                      <Download size={14} /> 下載檔案
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Teacher Grading & Feedback Form */}
            <div
              style={{
                padding: 18,
                background: 'var(--bg-inset)',
                borderRadius: 10,
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex-between" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                <h3 style={{ fontSize: 16, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <MessageSquare size={16} /> 教師評分與回饋
                </h3>
                {selected.grader_name && (
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    上次批改：{selected.grader_name}
                  </span>
                )}
              </div>

              <div className="form-field" style={{ marginBottom: 12, maxWidth: 200 }}>
                <label className="form-label" htmlFor="teacher-score">
                  作業評分 (0–100 分)
                </label>
                <input
                  id="teacher-score"
                  type="number"
                  min={0}
                  max={100}
                  className="input mono"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                />
              </div>

              <div className="form-field" style={{ marginBottom: 10 }}>
                <label className="form-label" htmlFor="teacher-feedback">
                  📝 教師回饋（將直接顯示於學生的作業紀錄與成績頁）
                </label>
                <textarea
                  id="teacher-feedback"
                  className="textarea"
                  style={{ minHeight: 110 }}
                  placeholder="請輸入給學生的具體回饋、牧養鼓勵或修改建議…"
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                />
              </div>

              {/* Quick Feedback Chips */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)', alignSelf: 'center' }}>快捷評語：</span>
                {QUICK_FEEDBACKS.map((tpl, i) => (
                  <button
                    key={i}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: 11.5, padding: '4px 9px' }}
                    onClick={() => setFeedback(tpl)}
                  >
                    範本 {i + 1}
                  </button>
                ))}
              </div>

              <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => handleGrade('NEEDS_REVISION')}
                  style={{ color: 'var(--crimson)', borderColor: '#f3c6c6' }}
                >
                  <RotateCcw size={15} />
                  退回修改並送出回饋
                </button>
                <div className="flex-gap">
                  <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setSelected(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-emerald"
                    disabled={saving}
                    onClick={() => handleGrade('APPROVED')}
                  >
                    <Send size={15} />
                    {saving ? '儲存中…' : '核准通過並送出教師回饋'}
                  </button>
                </div>
              </div>

              {selected.watch_requirement_met && (
                <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--emerald)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Award size={14} />
                  <span>該學生影片／實體出席已達 {selected.required_watch_percent}% 門檻，點選「核准通過」後系統將立即自動核發本課學分。</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
