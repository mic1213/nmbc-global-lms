import React, { useEffect, useState } from 'react';
import {
  Users,
  BookOpen,
  FileCheck2,
  Globe,
  BarChart3,
  Plus,
  Download,
  Award,
  CheckCircle2,
  X,
  Link2,
  Edit3,
  Eye,
  Trash2,
  Server,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, withAuthQuery } from '../utils/api.js';
import {
  GLOBAL_REGIONS,
  formatDateTimeInTz,
  formatDuration,
  getCountryMeta,
  getCountryName,
} from '../utils/timezone.js';

export default function AdminDashboard({ user, onPreviewCourse }) {
  const { lang, t, pickField } = useI18n();
  const [activeTab, setActiveTab] = useState('overview');

  const [overview, setOverview] = useState(null);
  const [students, setStudents] = useState([]);
  const [levels, setLevels] = useState([]);
  const [courses, setCourses] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [toast, setToast] = useState('');

  // Modals state
  const [studentModal, setStudentModal] = useState(null); // null | { mode: 'create' | 'edit', data }
  const [transcriptModal, setTranscriptModal] = useState(null);
  const [levelModal, setLevelModal] = useState(false);
  const [courseModal, setCourseModal] = useState(false);
  const [lessonModal, setLessonModal] = useState(null); // course object
  const [courseDetailMap, setCourseDetailMap] = useState({});
  const [gradingTarget, setGradingTarget] = useState(null);
  const [transcodingId, setTranscodingId] = useState(null);
  const [bindDriveModal, setBindDriveModal] = useState(null); // { courseId, lesson, driveUrl }

  // Forms
  const [newLevel, setNewLevel] = useState({ code: '', name_zh_tw: '', name_zh_cn: '', name_en: '', required_credits: 12, description: '' });
  const [newCourse, setNewCourse] = useState({
    code: '',
    title_zh_tw: '',
    title_zh_cn: '',
    title_en: '',
    description_zh_tw: '',
    instructor_name: '',
    credits: 2.0,
    target_level_id: '',
    required_watch_percent: 80,
    assignment_required: true,
    assignment_title: '',
    assignment_prompt: '',
    assignment_due_at: '2026-12-31T15:59:00.000Z',
    cover_image: '/covers/cover-1.svg',
  });
  const [newLesson, setNewLesson] = useState({
    title_zh_tw: '',
    title_en: '',
    video_source_type: 'gdrive_embed',
    gdrive_url: '',
    gdrive_file_id: '',
    video_url: '',
    duration_seconds: 600,
    reading_content: '',
  });
  const [driveParseResult, setDriveParseResult] = useState(null);
  const [gradeForm, setGradeForm] = useState({ score: 90, feedback: '' });
  const [saJsonInput, setSaJsonInput] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5500);
  };

  const refreshOverview = async () => {
    const res = await apiFetch('/api/admin/overview');
    setOverview(res);
  };

  const refreshStudentsAndLevels = async () => {
    const [sRes, lRes] = await Promise.all([apiFetch('/api/admin/students'), apiFetch('/api/admin/levels')]);
    setStudents(sRes.students || []);
    setLevels(lRes.levels || []);
  };

  const refreshCourses = async () => {
    const res = await apiFetch('/api/courses');
    setCourses(res.courses || []);
  };

  const refreshSubmissions = async (filter = statusFilter) => {
    const q = filter ? `?status=${encodeURIComponent(filter)}` : '';
    const res = await apiFetch(`/api/assignments/admin/list${q}`);
    setSubmissions(res.submissions || []);
  };

  useEffect(() => {
    refreshOverview();
    refreshStudentsAndLevels();
    refreshCourses();
    refreshSubmissions('');
  }, []);

  const loadCourseLessons = async (courseId) => {
    const res = await apiFetch(`/api/courses/${courseId}`);
    setCourseDetailMap((prev) => ({ ...prev, [courseId]: res.lessons || [] }));
  };

  const openStudentTranscript = async (studentId) => {
    const res = await apiFetch(`/api/admin/students/${studentId}/transcript`);
    setTranscriptModal(res);
  };

  // Student create / update
  const handleSaveStudent = async (e) => {
    e.preventDefault();
    const { mode, data } = studentModal;
    try {
      if (mode === 'create') {
        await apiFetch('/api/admin/students', { method: 'POST', body: data });
        showToast(`已成功建立學生學籍：${data.full_name}`);
      } else {
        await apiFetch(`/api/admin/students/${data.id}`, { method: 'PATCH', body: data });
        showToast(`已更新學生學籍與學級資料：${data.full_name}`);
      }
      setStudentModal(null);
      refreshStudentsAndLevels();
      refreshOverview();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveLevel = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/levels', { method: 'POST', body: newLevel });
      setLevelModal(false);
      setNewLevel({ code: '', name_zh_tw: '', name_zh_cn: '', name_en: '', required_credits: 12, description: '' });
      refreshStudentsAndLevels();
      refreshOverview();
      showToast('已新增學級制度');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveCourse = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/courses', { method: 'POST', body: newCourse });
      setCourseModal(false);
      refreshCourses();
      showToast(`已建立新課程：${newCourse.code}`);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleParseDrive = async () => {
    if (!newLesson.gdrive_url.trim()) return;
    try {
      const res = await apiFetch('/api/courses/parse-gdrive', {
        method: 'POST',
        body: { urlOrId: newLesson.gdrive_url },
      });
      setDriveParseResult(res);
      setNewLesson((prev) => ({
        ...prev,
        gdrive_file_id: res.fileId,
        duration_seconds: res.meta?.durationSeconds || prev.duration_seconds,
      }));
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveLesson = async (e) => {
    e.preventDefault();
    if (!lessonModal) return;
    try {
      await apiFetch(`/api/courses/${lessonModal.id}/lessons`, {
        method: 'POST',
        body: newLesson,
      });
      await loadCourseLessons(lessonModal.id);
      refreshCourses();
      setLessonModal(null);
      setDriveParseResult(null);
      setNewLesson({
        title_zh_tw: '',
        title_en: '',
        video_source_type: 'gdrive_embed',
        gdrive_url: '',
        gdrive_file_id: '',
        video_url: '',
        duration_seconds: 600,
        reading_content: '',
      });
      showToast('已新增課程單元與影片來源');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteLesson = async (courseId, lessonId) => {
    if (!confirm('確定刪除此課程單元？')) return;
    await apiFetch(`/api/courses/${courseId}/lessons/${lessonId}`, { method: 'DELETE' });
    loadCourseLessons(courseId);
    refreshCourses();
  };

  const handleTranscodeHls = async (courseId, lessonId) => {
    setTranscodingId(lessonId);
    try {
      const res = await apiFetch(`/api/videos/lesson/${lessonId}/transcode-hls`, { method: 'POST' });
      await loadCourseLessons(courseId);
      showToast(`✅ 轉碼加密完成！已產生 ${res.hls.segmentCount} 段 AES-128 加密 HLS 分片（防下載＋中國可看）`);
    } catch (err) {
      alert(err.message);
    } finally {
      setTranscodingId(null);
    }
  };

  const handleBindDriveSubmit = async (e) => {
    e.preventDefault();
    if (!bindDriveModal) return;
    try {
      await apiFetch(`/api/courses/${bindDriveModal.courseId}/lessons/${bindDriveModal.lesson.id}`, {
        method: 'PATCH',
        body: {
          video_source_type: 'gdrive_api',
          gdrive_url: bindDriveModal.driveUrl,
        },
      });
      await loadCourseLessons(bindDriveModal.courseId);
      showToast('已更新 Google Drive 檔案連結！現在可點擊「轉碼加密 HLS」產生防下載加密分片。');
      setBindDriveModal(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleGradeSubmit = async (decision) => {
    if (!gradingTarget) return;
    try {
      const res = await apiFetch(`/api/assignments/${gradingTarget.id}/grade`, {
        method: 'POST',
        body: {
          status: decision,
          score: gradeForm.score,
          feedback: gradeForm.feedback,
        },
      });
      setGradingTarget(null);
      refreshSubmissions();
      refreshOverview();
      refreshStudentsAndLevels();
      if (res.creditResult?.justAwarded) {
        showToast(
          `批改通過！該生影片觀看已達 ${res.creditResult.courseWatchPercent}%，系統已自動核發 ${res.creditResult.creditsEarned} 學分！`
        );
      } else if (decision === 'APPROVED') {
        showToast(
          `作業已評定通過（影片觀看目前 ${res.creditResult?.courseWatchPercent || 0}%，待觀看達標後將自動核發學分）。`
        );
      } else {
        showToast('已退回作業並通知學生修改補交。');
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveDriveSa = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings/gdrive', {
        method: 'POST',
        body: { serviceAccountJson: saJsonInput },
      });
      setSaJsonInput('');
      refreshOverview();
      showToast('Google Drive API Service Account 設定已更新！');
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="container main-content">
      <div className="section-header">
        <div>
          <h1 className="section-title">{t('adminPortal')}</h1>
          <p className="section-subtitle">
            全球學員學籍管理、學級異動、Google Drive 課程影片串接與作業學分自動審核中心
          </p>
        </div>
        <div className="flex-gap">
          <a href={withAuthQuery('/api/admin/students/export-csv')} className="btn btn-secondary btn-sm">
            <Download size={15} />
            {t('exportCsvBtn')}
          </a>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              setStudentModal({
                mode: 'create',
                data: {
                  student_code: '',
                  full_name: '',
                  email: '',
                  password: 'student123',
                  academic_level_id: levels[0]?.id || 1,
                  country_code: 'TW',
                  timezone: 'Asia/Taipei',
                  preferred_lang: 'zh-TW',
                  status: 'active',
                  notes: '',
                },
              })
            }
          >
            <Plus size={15} />
            {t('addStudentBtn')}
          </button>
        </div>
      </div>

      {toast && (
        <div className="alert-emerald" style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{toast}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Admin Tab Bar */}
      <div className="tab-bar">
        {[
          { id: 'overview', label: t('tabOverview'), icon: BarChart3 },
          { id: 'students', label: t('tabStudents'), icon: Users },
          { id: 'courses', label: t('tabCourses'), icon: BookOpen },
          {
            id: 'grading',
            label: `${t('tabGrading')}${overview?.kpis?.pendingAssignments ? ` (${overview.kpis.pendingAssignments})` : ''}`,
            icon: FileCheck2,
          },
          { id: 'guide', label: t('tabGlobalGuide'), icon: Globe },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && overview && (
        <div>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiActiveStudents')}</div>
              <div className="kpi-value">{overview.kpis.activeStudents}</div>
              <div className="kpi-sub">總註冊學籍：{overview.kpis.totalStudents} 位</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiStudyHours')}</div>
              <div className="kpi-value">{overview.kpis.totalStudyHours}h</div>
              <div className="kpi-sub">
                影片 {overview.kpis.totalWatchHours}h · 閱讀 {overview.kpis.totalReadingHours}h
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiPendingGrading')}</div>
              <div className="kpi-value" style={{ color: overview.kpis.pendingAssignments > 0 ? 'var(--gold)' : 'var(--emerald)' }}>
                {overview.kpis.pendingAssignments}
              </div>
              <div className="kpi-sub">點擊「作業批改中心」立即審核</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiCreditsAwarded')}</div>
              <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
                {overview.kpis.totalCreditsAwarded}
              </div>
              <div className="kpi-sub">共核發 {overview.kpis.awardedCourseCount} 門完課學分</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, marginBottom: 24 }}>
            {/* Global Region Breakdown */}
            <div className="card card-pad">
              <h3 style={{ fontSize: 16, marginBottom: 14 }}>{t('globalDistribution')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {overview.byCountry.map((item) => {
                  const meta = getCountryMeta(item.country_code);
                  const pct = Math.round((item.count / Math.max(1, overview.kpis.totalStudents)) * 100);
                  return (
                    <div key={item.country_code}>
                      <div className="flex-between" style={{ fontSize: 13.5, marginBottom: 4 }}>
                        <span>
                          {meta.flag} {getCountryName(item.country_code, lang)}
                        </span>
                        <span className="mono" style={{ fontWeight: 600 }}>
                          {item.count} ({pct}%)
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Academic Level Breakdown */}
            <div className="card card-pad">
              <h3 style={{ fontSize: 16, marginBottom: 14 }}>{t('levelDistribution')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {overview.byLevel.map((lv) => {
                  const pct = Math.round((lv.student_count / Math.max(1, overview.kpis.totalStudents)) * 100);
                  return (
                    <div key={lv.id}>
                      <div className="flex-between" style={{ fontSize: 13.5, marginBottom: 4 }}>
                        <span>
                          <strong className="mono">{lv.code}</strong> · {pickField(lv, 'name')}
                        </span>
                        <span className="mono" style={{ fontWeight: 600 }}>
                          {lv.student_count} 位
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill gold" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Recent Automatic Credit Awards */}
          <div className="card card-pad">
            <h3 style={{ fontSize: 16, marginBottom: 14 }}>{t('recentCreditAwards')}</h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>學號 / 學生</th>
                    <th>地區</th>
                    <th>課程</th>
                    <th>影片觀看覆蓋率</th>
                    <th>核發學分</th>
                    <th>核發時間</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentCredits.map((c) => {
                    const meta = getCountryMeta(c.country_code);
                    return (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.student_name}</strong>{' '}
                          <span className="mono text-muted" style={{ fontSize: 12 }}>
                            {c.student_code}
                          </span>
                        </td>
                        <td>
                          {meta.flag} {getCountryName(c.country_code, lang)}
                        </td>
                        <td>
                          <span className="mono">{c.course_code}</span> · {c.title_zh_tw}
                        </td>
                        <td className="mono">{c.watch_percent_snapshot}%</td>
                        <td>
                          <span className="badge badge-emerald mono">
                            <Award size={12} /> +{c.credits_earned}
                          </span>
                        </td>
                        <td className="mono text-muted" style={{ fontSize: 12.5 }}>
                          {formatDateTimeInTz(c.awarded_at, user?.timezone, lang)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STUDENTS & ACADEMIC LEVELS */}
      {activeTab === 'students' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Academic Levels Strip */}
          <div className="card card-pad">
            <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: 16 }}>學級制度管理（Academic Levels）</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLevelModal(true)}>
                <Plus size={14} />
                {t('addLevelBtn')}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {levels.map((lv) => (
                <div
                  key={lv.id}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-inset)',
                    minWidth: 170,
                  }}
                >
                  <div className="flex-between" style={{ marginBottom: 3 }}>
                    <span className="badge badge-navy mono">{lv.code}</span>
                    <span className="mono text-muted" style={{ fontSize: 12 }}>
                      {lv.required_credits} 學分
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{pickField(lv, 'name')}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Student Registry Table */}
          <div className="card">
            <div className="card-pad" style={{ paddingBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <h3 style={{ fontSize: 16 }}>全球學生學籍與修業進度總表 ({students.length})</h3>
              <span className="text-muted" style={{ fontSize: 13 }}>
                帳號皆由教務處統一建置與維護學級異動
              </span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>學號 / 姓名</th>
                    <th>學級</th>
                    <th>地區與時區</th>
                    <th>累計時數（影/讀）</th>
                    <th>學分進度</th>
                    <th>作業</th>
                    <th>狀態</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((st) => {
                    const meta = getCountryMeta(st.country_code);
                    return (
                      <tr key={st.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{st.full_name}</div>
                          <div className="mono text-muted" style={{ fontSize: 12 }}>
                            {st.student_code} · {st.email}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-navy">
                            {st.level_code} · {pickField(st, 'level_name')}
                          </span>
                        </td>
                        <td>
                          <div>
                            {meta.flag} {getCountryName(st.country_code, lang)}
                          </div>
                          <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                            {st.timezone}
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12.5 }}>
                          <div>{formatDuration((st.total_watch_seconds || 0) + (st.total_reading_seconds || 0))}</div>
                          <div className="text-muted">
                            影 {formatDuration(st.total_watch_seconds)} / 讀 {formatDuration(st.total_reading_seconds)}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-gold mono">
                            {st.earned_credits} / {st.level_required_credits || 12}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: 12.5 }}>
                          通過 {st.approved_assignments}
                          {st.pending_assignments > 0 && (
                            <span style={{ color: 'var(--gold)', marginLeft: 6 }}>待審 {st.pending_assignments}</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge ${st.status === 'active' ? 'badge-emerald' : 'badge-neutral'}`}>
                            {t(`status_${st.status}`)}
                          </span>
                        </td>
                        <td>
                          <div className="flex-gap">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openStudentTranscript(st.id)}
                              title="檢視完整修業紀錄"
                            >
                              <Eye size={14} />
                              修業表
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() =>
                                setStudentModal({
                                  mode: 'edit',
                                  data: {
                                    ...st,
                                    new_password: '',
                                    level_change_reason: '',
                                  },
                                })
                              }
                              title="編輯學籍與異動學級"
                            >
                              <Edit3 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: COURSES & GOOGLE DRIVE VIDEOS */}
      {activeTab === 'courses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="flex-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ fontSize: 17 }}>課程與 Google Drive 影片管理</h3>
              <p className="text-secondary" style={{ fontSize: 13.5 }}>
                每個單元可直接貼上 Google Drive 分享連結，選擇「Drive API 串流（防快轉精準追蹤）」或「Drive 嵌入（零設定）」或「外部 CDN/MP4」
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCourseModal(true)}>
              <Plus size={15} />
              {t('addCourseBtn')}
            </button>
          </div>

          {courses.map((course) => {
            const lessons = courseDetailMap[course.id];
            return (
              <div key={course.id} className="card card-pad">
                <div className="flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div className="flex-gap" style={{ marginBottom: 6 }}>
                      <span className="badge badge-navy mono">{course.code}</span>
                      <span className="badge badge-gold">{course.credits} 學分</span>
                      <span className="badge badge-neutral">觀看門檻 ≥ {course.required_watch_percent}%</span>
                      {course.assignment_required && <span className="badge badge-emerald">需作業通過</span>}
                    </div>
                    <h4 style={{ fontFamily: 'var(--font-serif)', fontSize: 19, color: 'var(--navy)' }}>
                      {pickField(course, 'title')}
                    </h4>
                    <div className="text-muted" style={{ fontSize: 13, marginTop: 3 }}>
                      授課教師：{course.instructor_name} · 共 {course.lesson_count} 個單元
                    </div>
                  </div>

                  <div className="flex-gap">
                    {onPreviewCourse && (
                      <button
                        type="button"
                        className="btn btn-emerald btn-sm"
                        onClick={() => onPreviewCourse(course.id)}
                      >
                        <Eye size={14} />
                        試看播放影片
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => loadCourseLessons(course.id)}
                    >
                      {lessons ? '重新整理單元' : '展開課程單元'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setLessonModal(course);
                        setDriveParseResult(null);
                      }}
                    >
                      <Link2 size={14} />
                      {t('addLessonBtn')}
                    </button>
                  </div>
                </div>

                {lessons && (
                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {lessons.map((l, idx) => (
                      <div
                        key={l.id}
                        style={{
                          padding: '10px 14px',
                          background: 'var(--bg-inset)',
                          borderRadius: 8,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10,
                        }}
                      >
                        <div>
                          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 600, fontSize: 14 }}>
                              {idx + 1}. {pickField(l, 'title')}
                            </span>
                            {l.hls?.ready ? (
                              <span className="badge badge-emerald mono" style={{ fontSize: 11.5 }}>
                                🔒 AES-128 HLS 已加密 ({l.hls.segmentCount} 段)
                              </span>
                            ) : (
                              <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>
                                尚未轉碼 HLS
                              </span>
                            )}
                          </div>
                          <div className="mono text-muted" style={{ fontSize: 12, marginTop: 3 }}>
                            模式: <strong>{l.video_source_type}</strong> · 片長: {formatDuration(l.duration_seconds)}
                            {l.gdrive_file_id ? ` · Drive ID: ${l.gdrive_file_id}` : ''}
                            {l.video_url ? ` · URL: ${l.video_url}` : ''}
                          </div>
                        </div>
                        <div className="flex-gap">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              setBindDriveModal({
                                courseId: course.id,
                                lesson: l,
                                driveUrl: l.gdrive_file_id || '',
                              })
                            }
                          >
                            <Link2 size={13} />
                            綁定 Drive
                          </button>
                          <button
                            type="button"
                            className="btn btn-emerald btn-sm"
                            disabled={transcodingId === l.id}
                            onClick={() => handleTranscodeHls(course.id, l.id)}
                          >
                            <ShieldCheck size={13} />
                            {transcodingId === l.id ? '轉碼加密中…' : l.hls?.ready ? '重新轉碼 HLS' : '轉碼加密 HLS'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteLesson(course.id, l.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: ASSIGNMENT GRADING CENTER */}
      {activeTab === 'grading' && (
        <div className="card">
          <div className="card-pad flex-between" style={{ flexWrap: 'wrap', gap: 12, borderBottom: '1px solid var(--border-hairline)' }}>
            <div>
              <h3 style={{ fontSize: 17 }}>作業批改與自動學分審核佇列</h3>
              <p className="text-secondary" style={{ fontSize: 13 }}>
                批改評定「通過」時，系統會即時檢核該生影片觀看比例；若已達門檻，將立即自動核發學分！
              </p>
            </div>
            <div className="flex-gap">
              {[
                { val: '', label: t('allStatuses') },
                { val: 'SUBMITTED', label: t('status_SUBMITTED') },
                { val: 'APPROVED', label: t('status_APPROVED') },
                { val: 'NEEDS_REVISION', label: t('status_NEEDS_REVISION') },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  className={`btn btn-sm ${statusFilter === opt.val ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setStatusFilter(opt.val);
                    refreshSubmissions(opt.val);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>學生 / 地區</th>
                  <th>課程</th>
                  <th>影片觀看檢核</th>
                  <th>繳交內容與附件</th>
                  <th>狀態 / 分數</th>
                  <th>批改操作</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((sub) => {
                  const meta = getCountryMeta(sub.country_code);
                  return (
                    <tr key={sub.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{sub.student_name}</div>
                        <div className="mono text-muted" style={{ fontSize: 12 }}>
                          {sub.student_code} · {meta.flag} {sub.level_code}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{sub.course_code}</div>
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          {sub.course_title_zh_tw} ({sub.course_credits} 學分)
                        </div>
                      </td>
                      <td>
                        <div className="flex-gap">
                          <span className={`badge mono ${sub.watch_requirement_met ? 'badge-emerald' : 'badge-gold'}`}>
                            {sub.student_watch_percent}% / {sub.required_watch_percent}%
                          </span>
                        </div>
                        <div className="text-muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                          {sub.credit_awarded
                            ? '✓ 已核發學分'
                            : sub.watch_requirement_met
                            ? '通過即自動發學分'
                            : '尚待補齊影片時數'}
                        </div>
                      </td>
                      <td style={{ maxWidth: 300 }}>
                        <div style={{ fontSize: 13, color: 'var(--ink-primary)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {sub.content_text || '（僅上傳附件）'}
                        </div>
                        {sub.file_name && (
                          <a
                            href={withAuthQuery(`/api/assignments/${sub.id}/download`)}
                            className="badge badge-navy"
                            style={{ marginTop: 6 }}
                          >
                            <Download size={11} /> {sub.file_name}
                          </a>
                        )}
                      </td>
                      <td>
                        <div>
                          <span
                            className={`badge ${
                              sub.status === 'APPROVED'
                                ? 'badge-emerald'
                                : sub.status === 'NEEDS_REVISION'
                                ? 'badge-crimson'
                                : 'badge-gold'
                            }`}
                          >
                            {t(`status_${sub.status}`)}
                          </span>
                        </div>
                        {sub.score !== null && sub.score !== undefined && (
                          <div className="mono" style={{ fontSize: 12.5, marginTop: 4, fontWeight: 600 }}>
                            {sub.score} / 100
                          </div>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setGradingTarget(sub);
                            setGradeForm({ score: sub.score ?? 90, feedback: sub.feedback || '' });
                          }}
                        >
                          {sub.status === 'SUBMITTED' ? '進入批改' : '檢視 / 重評'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: GOOGLE DRIVE CONFIG & CHINA/GLOBAL DEPLOYMENT ARCHITECTURE */}
      {activeTab === 'guide' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Google Drive API Integration Card */}
          <div className="card card-pad">
            <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
              <div className="flex-gap">
                <Server size={20} color="var(--navy)" />
                <h3 style={{ fontSize: 18 }}>Google Drive API 影片串流設定</h3>
              </div>
              <span className={`badge ${overview?.driveStatus?.configured ? 'badge-emerald' : 'badge-gold'}`}>
                {overview?.driveStatus?.configured
                  ? `Drive API 已連線 (${overview.driveStatus.source})`
                  : '目前僅啟用 Embed 模式（尚未設定 Service Account）'}
              </span>
            </div>

            <p className="text-secondary" style={{ fontSize: 14, marginBottom: 16 }}>
              本平台同時支援兩種 Google Drive 播放策略：
              <strong> (1) Google Drive 嵌入模式（gdrive_embed）</strong>免任何金鑰即可播放並以專注學習計時紀錄時數；
              <strong> (2) Google Drive API 後端代理串流（gdrive_api）</strong>透過以下 Service Account 由伺服器代理 HTTP Range 串流至 HTML5 播放器，實現<strong>防快轉與精準區間覆蓋追蹤</strong>。
            </p>

            <form onSubmit={handleSaveDriveSa} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label className="form-label">貼上 Google Cloud Service Account JSON（將該 Service Account Email 加入您的課程 Drive 資料夾「檢視者」即可）</label>
                <textarea
                  className="textarea mono"
                  style={{ fontSize: 12.5, minHeight: 110 }}
                  placeholder='{"type":"service_account","client_email":"lms-reader@...iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\n..."}'
                  value={saJsonInput}
                  onChange={(e) => setSaJsonInput(e.target.value)}
                />
              </div>
              <div className="flex-gap">
                <button type="submit" className="btn btn-primary btn-sm">
                  <ShieldCheck size={15} /> 儲存並啟用 Drive API 串流
                </button>
              </div>
            </form>
          </div>

          {/* Global & China Architecture Blueprint */}
          <div className="card card-pad">
            <div className="flex-gap" style={{ marginBottom: 14 }}>
              <Globe size={20} color="var(--navy)" />
              <h3 style={{ fontSize: 18 }}>全球與未來中國大陸學生連線・遷移與部署架構藍圖</h3>
            </div>

            <div className="notice-box" style={{ marginBottom: 18, display: 'flex', gap: 10 }}>
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>為什麼未來招收中國大陸學生時不能直接播放 Google Drive？</strong>
                <div style={{ marginTop: 4 }}>
                  中國大陸網路環境無法直接連線 <code>drive.google.com</code> 與 <code>googleapis.com</code>；且當大量全球學員同時觀看時，Google Drive 會觸發單檔流量配額限制（Quota Exceeded）。完整詳細手冊已存於專案內的 <code>docs/GLOBAL_CHINA_ARCHITECTURE.md</code>。
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
              <div style={{ padding: 16, borderRadius: 10, border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)' }}>
                <span className="badge badge-navy" style={{ marginBottom: 8 }}>階段一（現階段）</span>
                <h4 style={{ fontSize: 15.5, marginBottom: 6 }}>Google Drive + 後端代理串流</h4>
                <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  將主機部署於新加坡／香港／東京（如香港 CN2 GIA 節點），海外學員透過 Drive API 代理串流享受防快轉與精準秒數紀錄；所有前端字體與資源皆已內建化（零 Google Fonts 依賴），中國境內開啟網頁不卡頓。
                </p>
              </div>

              <div style={{ padding: 16, borderRadius: 10, border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)' }}>
                <span className="badge badge-gold" style={{ marginBottom: 8 }}>階段二（中國學員上線）</span>
                <h4 style={{ fontSize: 15.5, marginBottom: 6 }}>雙軌影音分發（Geo-DNS 智慧分流）</h4>
                <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  以 Google Drive 作為老師上傳的「片源倉庫」，透過自動同步腳本（rclone / Worker）將影片轉碼為 HLS (.m3u8) 同步至：
                  <strong>海外 → Cloudflare R2 / Bunny Stream</strong>；
                  <strong>中國大陸 → 阿里雲 VOD / 騰訊雲點播</strong>（若未辦 ICP 備案，優先採用阿里雲香港節點 + 全球加速 GA）。
                </p>
              </div>

              <div style={{ padding: 16, borderRadius: 10, border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)' }}>
                <span className="badge badge-emerald" style={{ marginBottom: 8 }}>本系統已內建的全球化準備</span>
                <h4 style={{ fontSize: 15.5, marginBottom: 6 }}>無縫切換片源與零封鎖依賴</h4>
                <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  1. 零 Google Fonts / Google OAuth 強制依賴。<br />
                  2. 影片層已抽象為 <code>gdrive_api</code> / <code>gdrive_embed</code> / <code>direct_url</code>，未來切換阿里雲／R2 僅需替換課程影片 URL。<br />
                  3. 資料庫層結構標準化，可平滑從 SQLite 升級至 PostgreSQL（Supabase / AWS RDS / 阿里雲 RDS）。
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Create / Edit Student */}
      {studentModal && (
        <div className="modal-backdrop" onClick={() => setStudentModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{studentModal.mode === 'create' ? '建立學生學籍與帳號' : `編輯學籍：${studentModal.data.full_name}`}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStudentModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="form-grid">
              <div className="form-field">
                <label className="form-label">學號（留空自動產生）</label>
                <input
                  className="input mono"
                  disabled={studentModal.mode === 'edit'}
                  value={studentModal.data.student_code || ''}
                  placeholder="STD-2026-008"
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, student_code: e.target.value } })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">學生姓名 *</label>
                <input
                  className="input"
                  required
                  value={studentModal.data.full_name || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, full_name: e.target.value } })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">登入 Email *</label>
                <input
                  className="input"
                  type="email"
                  required
                  disabled={studentModal.mode === 'edit'}
                  value={studentModal.data.email || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, email: e.target.value } })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">{studentModal.mode === 'create' ? '初始密碼 *' : '重設密碼（不修改請留空）'}</label>
                <input
                  className="input"
                  type="text"
                  required={studentModal.mode === 'create'}
                  value={studentModal.mode === 'create' ? studentModal.data.password : studentModal.data.new_password}
                  onChange={(e) =>
                    setStudentModal({
                      ...studentModal,
                      data:
                        studentModal.mode === 'create'
                          ? { ...studentModal.data, password: e.target.value }
                          : { ...studentModal.data, new_password: e.target.value },
                    })
                  }
                />
              </div>
              <div className="form-field">
                <label className="form-label">指派學級（Academic Level）*</label>
                <select
                  className="select"
                  value={studentModal.data.academic_level_id || 1}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, academic_level_id: Number(e.target.value) } })}
                >
                  {levels.map((lv) => (
                    <option key={lv.id} value={lv.id}>
                      {lv.code} · {lv.name_zh_tw} ({lv.required_credits} 學分)
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">修業狀態</label>
                <select
                  className="select"
                  value={studentModal.data.status || 'active'}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, status: e.target.value } })}
                >
                  <option value="active">在學中 (Active)</option>
                  <option value="on_leave">休學中 (On Leave)</option>
                  <option value="graduated">已畢業 (Graduated)</option>
                  <option value="suspended">已停用 (Suspended)</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">{t('regionLabel')}</label>
                <select
                  className="select"
                  value={studentModal.data.country_code || 'TW'}
                  onChange={(e) => {
                    const region = GLOBAL_REGIONS.find((r) => r.code === e.target.value);
                    setStudentModal({
                      ...studentModal,
                      data: {
                        ...studentModal.data,
                        country_code: e.target.value,
                        timezone: region ? region.defaultTz : studentModal.data.timezone,
                      },
                    });
                  }}
                >
                  {GLOBAL_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.flag} {r.name_zh_tw} ({r.name_en})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">{t('timezoneLabel')} (IANA)</label>
                <input
                  className="input mono"
                  value={studentModal.data.timezone || 'Asia/Taipei'}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, timezone: e.target.value } })}
                />
              </div>
              {studentModal.mode === 'edit' && (
                <div className="form-field full">
                  <label className="form-label">學級異動備註（變更學級時會寫入歷史紀錄）</label>
                  <input
                    className="input"
                    placeholder="例如：完成本級所需學分，審核晉升下一學級"
                    value={studentModal.data.level_change_reason || ''}
                    onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, level_change_reason: e.target.value } })}
                  />
                </div>
              )}
              <div className="form-field full">
                <label className="form-label">教務備註</label>
                <input
                  className="input"
                  value={studentModal.data.notes || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, notes: e.target.value } })}
                />
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setStudentModal(null)}>
                  {t('cancelBtn')}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t('saveBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Student Full Transcript */}
      {transcriptModal && (
        <div className="modal-backdrop" onClick={() => setTranscriptModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>
                  {transcriptModal.student.full_name} ({transcriptModal.student.student_code})
                </h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {transcriptModal.student.level_code} · {transcriptModal.student.level_name_zh_tw} ·{' '}
                  {transcriptModal.student.timezone}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTranscriptModal(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>課程</th>
                    <th>影片觀看 %</th>
                    <th>學習總時數</th>
                    <th>作業狀態</th>
                    <th>學分</th>
                  </tr>
                </thead>
                <tbody>
                  {transcriptModal.records.map((r) => (
                    <tr key={r.courseId}>
                      <td>
                        <strong>{r.code}</strong> · {r.title_zh_tw}
                      </td>
                      <td className="mono">{r.courseWatchPercent}%</td>
                      <td className="mono">{formatDuration(r.totalStudySeconds)}</td>
                      <td>
                        <span className={`badge ${r.assignmentStatus === 'APPROVED' ? 'badge-emerald' : 'badge-neutral'}`}>
                          {t(`status_${r.assignmentStatus}`)}
                        </span>
                      </td>
                      <td>
                        {r.creditAwarded ? (
                          <span className="badge badge-emerald mono">+{r.creditsEarned}</span>
                        ) : (
                          <span className="mono text-muted">0 / {r.credits}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {transcriptModal.levelHistory?.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h4 style={{ fontSize: 14, marginBottom: 8 }}>學級異動歷程</h4>
                {transcriptModal.levelHistory.map((h) => (
                  <div key={h.id} style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid var(--border-hairline)' }}>
                    <strong>{h.from_level_name || '初始'}</strong> → <strong>{h.to_level_name}</strong> ({h.reason}) ·{' '}
                    <span className="mono text-muted">{formatDateTimeInTz(h.changed_at, user?.timezone, lang)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Add Academic Level */}
      {levelModal && (
        <div className="modal-backdrop" onClick={() => setLevelModal(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>新增學級（Academic Level）</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLevelModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveLevel} className="form-grid">
              <div className="form-field">
                <label className="form-label">學級代碼 *</label>
                <input className="input mono" required placeholder="L6" value={newLevel.code} onChange={(e) => setNewLevel({ ...newLevel, code: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">所需學分門檻 *</label>
                <input className="input" type="number" required value={newLevel.required_credits} onChange={(e) => setNewLevel({ ...newLevel, required_credits: Number(e.target.value) })} />
              </div>
              <div className="form-field">
                <label className="form-label">繁體中文名稱 *</label>
                <input className="input" required placeholder="博士班研究級" value={newLevel.name_zh_tw} onChange={(e) => setNewLevel({ ...newLevel, name_zh_tw: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">English Name</label>
                <input className="input" placeholder="Doctoral Level" value={newLevel.name_en} onChange={(e) => setNewLevel({ ...newLevel, name_en: e.target.value })} />
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setLevelModal(false)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Create Course */}
      {courseModal && (
        <div className="modal-backdrop" onClick={() => setCourseModal(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>建立新課程</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCourseModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveCourse} className="form-grid">
              <div className="form-field">
                <label className="form-label">課程代碼 *</label>
                <input className="input mono" required placeholder="HIS-210" value={newCourse.code} onChange={(e) => setNewCourse({ ...newCourse, code: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">授課教師 *</label>
                <input className="input" required value={newCourse.instructor_name} onChange={(e) => setNewCourse({ ...newCourse, instructor_name: e.target.value })} />
              </div>
              <div className="form-field full">
                <label className="form-label">課程名稱（繁體中文）*</label>
                <input className="input" required value={newCourse.title_zh_tw} onChange={(e) => setNewCourse({ ...newCourse, title_zh_tw: e.target.value })} />
              </div>
              <div className="form-field full">
                <label className="form-label">Course Title (English)</label>
                <input className="input" value={newCourse.title_en} onChange={(e) => setNewCourse({ ...newCourse, title_en: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">學分數</label>
                <input className="input" type="number" step="0.5" value={newCourse.credits} onChange={(e) => setNewCourse({ ...newCourse, credits: Number(e.target.value) })} />
              </div>
              <div className="form-field">
                <label className="form-label">影片達標門檻 (%)</label>
                <input className="input" type="number" min="10" max="100" value={newCourse.required_watch_percent} onChange={(e) => setNewCourse({ ...newCourse, required_watch_percent: Number(e.target.value) })} />
              </div>
              <div className="form-field full">
                <label className="form-label">課程簡介</label>
                <textarea className="textarea" value={newCourse.description_zh_tw} onChange={(e) => setNewCourse({ ...newCourse, description_zh_tw: e.target.value })} />
              </div>
              <div className="form-field full">
                <label className="form-label">課程作業題目與要求</label>
                <textarea className="textarea" value={newCourse.assignment_prompt} onChange={(e) => setNewCourse({ ...newCourse, assignment_prompt: e.target.value })} />
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setCourseModal(false)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Add Lesson & Google Drive Link */}
      {lessonModal && (
        <div className="modal-backdrop" onClick={() => setLessonModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>新增單元・串接 Google Drive 影片 ({lessonModal.code})</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLessonModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveLesson} className="form-grid">
              <div className="form-field full">
                <label className="form-label">單元名稱（繁體中文）*</label>
                <input className="input" required value={newLesson.title_zh_tw} onChange={(e) => setNewLesson({ ...newLesson, title_zh_tw: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">影片串流來源模式</label>
                <select
                  className="select"
                  value={newLesson.video_source_type}
                  onChange={(e) => setNewLesson({ ...newLesson, video_source_type: e.target.value })}
                >
                  <option value="gdrive_embed">Google Drive 嵌入播放（免金鑰・專注計時）</option>
                  <option value="gdrive_api">Google Drive API 代理串流（防快轉精準追蹤）</option>
                  <option value="direct_url">外部 MP4 / 阿里雲 OSS / Cloudflare R2 網址</option>
                  <option value="demo_local">內建示範教學影片（測試用）</option>
                  <option value="none">純文字閱讀教材（無影片）</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">預估片長（秒）</label>
                <input className="input mono" type="number" value={newLesson.duration_seconds} onChange={(e) => setNewLesson({ ...newLesson, duration_seconds: Number(e.target.value) })} />
              </div>

              {(newLesson.video_source_type === 'gdrive_embed' || newLesson.video_source_type === 'gdrive_api') && (
                <div className="form-field full">
                  <label className="form-label">貼上 Google Drive 分享連結或 File ID</label>
                  <div className="flex-gap">
                    <input
                      className="input mono"
                      placeholder="https://drive.google.com/file/d/1AbC.../view?usp=sharing"
                      value={newLesson.gdrive_url}
                      onChange={(e) => setNewLesson({ ...newLesson, gdrive_url: e.target.value })}
                    />
                    <button type="button" className="btn btn-secondary" onClick={handleParseDrive}>
                      {t('parseDriveBtn')}
                    </button>
                  </div>
                  {driveParseResult && (
                    <div className="alert-emerald" style={{ marginTop: 8, fontSize: 13 }}>
                      已解析 File ID: <strong className="mono">{driveParseResult.fileId}</strong>
                      {driveParseResult.meta?.name ? ` · 檔名：${driveParseResult.meta.name}` : ''}
                    </div>
                  )}
                </div>
              )}

              {newLesson.video_source_type === 'direct_url' && (
                <div className="form-field full">
                  <label className="form-label">直連 MP4 / CDN 影片網址（未來中國區阿里雲／全球 R2 可直接填寫）</label>
                  <input
                    className="input mono"
                    placeholder="https://cdn.example.com/courses/glb101-lec1.mp4"
                    value={newLesson.video_url}
                    onChange={(e) => setNewLesson({ ...newLesson, video_url: e.target.value })}
                  />
                </div>
              )}

              <div className="form-field full">
                <label className="form-label">課程精讀教材（支援 Markdown，將自動紀錄學生閱讀時數）</label>
                <textarea
                  className="textarea"
                  placeholder="### 單元重點摘要..."
                  value={newLesson.reading_content}
                  onChange={(e) => setNewLesson({ ...newLesson, reading_content: e.target.value })}
                />
              </div>

              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setLessonModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Grade Assignment */}
      {gradingTarget && (
        <div className="modal-backdrop" onClick={() => setGradingTarget(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>作業批改：{gradingTarget.student_name}</h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {gradingTarget.course_code} · {gradingTarget.course_title_zh_tw} (v{gradingTarget.version})
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGradingTarget(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="notice-box" style={{ marginBottom: 14 }}>
              該生本課程影片觀看覆蓋率：<strong>{gradingTarget.student_watch_percent}%</strong>（達標門檻 {gradingTarget.required_watch_percent}%）。
              {gradingTarget.watch_requirement_met
                ? ' 影片已達標！按下「評定通過」後系統將立即自動核發學分。'
                : ' 影片尚未達標；評定通過後，待學生補齊觀看時數即會自動核發學分。'}
            </div>

            <div
              style={{
                padding: 14,
                background: 'var(--bg-inset)',
                borderRadius: 8,
                border: '1px solid var(--border-hairline)',
                marginBottom: 16,
                whiteSpace: 'pre-wrap',
                maxHeight: 220,
                overflowY: 'auto',
              }}
            >
              {gradingTarget.content_text || '（無文字作答）'}
            </div>

            {gradingTarget.file_name && (
              <div style={{ marginBottom: 16 }}>
                <a href={withAuthQuery(`/api/assignments/${gradingTarget.id}/download`)} className="btn btn-secondary btn-sm">
                  <Download size={14} /> 下載學生附件：{gradingTarget.file_name}
                </a>
              </div>
            )}

            <div className="form-grid" style={{ marginBottom: 18 }}>
              <div className="form-field">
                <label className="form-label">評分 (0 - 100)</label>
                <input
                  className="input mono"
                  type="number"
                  min="0"
                  max="100"
                  value={gradeForm.score}
                  onChange={(e) => setGradeForm({ ...gradeForm, score: Number(e.target.value) })}
                />
              </div>
              <div className="form-field full">
                <label className="form-label">教師評語與建議</label>
                <textarea
                  className="textarea"
                  value={gradeForm.feedback}
                  onChange={(e) => setGradeForm({ ...gradeForm, feedback: e.target.value })}
                  placeholder="輸入具體回饋評語，學生將立即在課程頁看到…"
                />
              </div>
            </div>

            <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-danger" onClick={() => handleGradeSubmit('NEEDS_REVISION')}>
                {t('reviseBtn')}
              </button>
              <button type="button" className="btn btn-emerald" onClick={() => handleGradeSubmit('APPROVED')}>
                <CheckCircle2 size={16} />
                {t('approveBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: Bind Private Google Drive File to Existing Lesson */}
      {bindDriveModal && (
        <div className="modal-backdrop" onClick={() => setBindDriveModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>綁定私人 Google Drive 影片：{bindDriveModal.lesson.title_zh_tw}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBindDriveModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleBindDriveSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="notice-box">
                貼上 Google Drive 檔案分享連結或 File ID（影片可保持「完全受限制／私人」，只需共用給本系統 Service Account）。綁定後按下「轉碼加密 HLS」即可自動轉成防下載加密分片！
              </div>
              <div className="form-field">
                <label className="form-label">Google Drive 連結或 File ID *</label>
                <input
                  className="input mono"
                  required
                  placeholder="https://drive.google.com/file/d/1AbC.../view"
                  value={bindDriveModal.driveUrl}
                  onChange={(e) => setBindDriveModal({ ...bindDriveModal, driveUrl: e.target.value })}
                />
              </div>
              <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setBindDriveModal(null)}>
                  {t('cancelBtn')}
                </button>
                <button type="submit" className="btn btn-primary">
                  儲存 Drive 連結
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
