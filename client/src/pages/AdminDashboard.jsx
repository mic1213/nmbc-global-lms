import MediaInventory, { displaySize, HlsActionButton } from '../components/MediaInventory.jsx';
import CourseSyncPanel from '../components/CourseSyncPanel.jsx';
import {adminWrite} from '../components/AccountEditor.jsx';
import React, { useEffect, useMemo, useState } from 'react';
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
  UserCheck,
  GraduationCap,
  Lock,
  Mail,
  Upload,
  Image as ImageIcon,
  RotateCcw,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, getStoredToken, openAttachment } from '../utils/api.js';
import {
  GLOBAL_REGIONS,
  formatDateTimeInTz,
  formatDuration,
  getCountryMeta,
  getCountryName,
} from '../utils/timezone.js';
import LoginSettingsPanel from '../components/LoginSettingsPanel.jsx';
import EmailSettingsPanel from '../components/EmailSettingsPanel.jsx';
import CourseMaterialsPanel from '../components/CourseMaterialsPanel.jsx';

const TRACK_LABELS = { AUD: '旁聽生', BACH: '學士生', MAST: '碩士生', DOC: '博士生' };

function suspendedLast(a, b) {
  return Number(a.status === 'suspended') - Number(b.status === 'suspended');
}

function MediaSpace({ busyId, onSwitch, revision }) {
  const busy = busyId !== null;
  const [disk, setDisk] = useState(null);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    let current = true;
    setDisk(null);
    apiFetch('/api/admin/media-space')
      .then(d => { if (current) setDisk(d); })
      .catch(() => { if (current) setDisk(false); });
    return () => { current = false; };
  }, [busy, refresh]);
  const gib = bytes => (bytes / 1024 ** 3).toFixed(1);
  return <section className="disk-report" aria-live="polite">
    <header><b>影音磁碟空間</b>
      <button type="button" onClick={() => reload(n => n + 1)}>更新容量</button>
    </header>
    {disk ? <>
      <span>可用 {gib(disk.available)} GiB ／ 總容量 {gib(disk.total)} GiB</span>
      <progress aria-label="可用空間比例" max={disk.total} value={disk.available} />
      {disk.available <= 12 * 1024 ** 3 && <strong>空間偏低，請先暫停轉碼並通知維運人員。</strong>}
      <div>建議至少保留 12 GiB。轉碼需暫存原片，完成後加密影片仍占用主機空間。附件增加時請提高預留量。</div>
    </> : disk === false ? '無法讀取容量，請重試。' : '讀取中…'}
    <MediaInventory busyId={busyId} onSwitch={onSwitch} refresh={refresh + revision} />
  </section>;
}

export default function AdminDashboard({ user, onPreviewCourse, activeTab: controlledTab, onChangeTab }) {
  const { lang, t, pickField } = useI18n();
  const [internalTab, setInternalTab] = useState('overview');
  const activeTab = controlledTab || internalTab;
  const setActiveTab = (next) => {
    setInternalTab(next);
    if (onChangeTab) onChangeTab(next);
  };

  const [overview, setOverview] = useState(null);
  const [students, setStudents] = useState([]);
  const [levels, setLevels] = useState([]);
  const [courses, setCourses] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [enrollFilter, setEnrollFilter] = useState('');
  const [toast, setToast] = useState('');

  // Modals state
  const [studentModal, setStudentModal] = useState(null);
  const [transcriptModal, setTranscriptModal] = useState(null);
  const [editLevelModal, setEditLevelModal] = useState(null); // edit graduation conditions!
  const [courseModal, setCourseModal] = useState(false);
  const [accessModal, setAccessModal] = useState(null); // edit who can take a course!
  const [lessonModal, setLessonModal] = useState(null);
  const [courseDetailMap, setCourseDetailMap] = useState({});
  const [gradingTarget, setGradingTarget] = useState(null);
  const [deleteSubModal, setDeleteSubModal] = useState(null); // warning confirmation modal for deleting submission
  const [deletingSub, setDeletingSub] = useState(false);
  const [syncingSubId, setSyncingSubId] = useState(null);
  const [assignFolderInput, setAssignFolderInput] = useState('');
  const [savingAssignFolder, setSavingAssignFolder] = useState(false);
  const [assignFolderTest, setAssignFolderTest] = useState(null);
  const [mediaRevision, setMediaRevision] = useState(0);
  const [transcodingId, setTranscodingId] = useState(null);
  const [materialsModal, setMaterialsModal] = useState(null); // { course, materials }
  const [editCourseModal, setEditCourseModal] = useState(null);
  const [uploadingCourseCover, setUploadingCourseCover] = useState(false);
  const [courseHallEnabled, setCourseHallEnabled] = useState(true);
  const [exportScope, setExportScope] = useState('all');
  const [bindDriveModal, setBindDriveModal] = useState(null);
  const [studentRosterModal, setStudentRosterModal] = useState(null); // { student, custom_required_credits, credit_adjustment, credit_adjustment_note, items }
  const [savingAttendance,setSavingAttendance] = useState(false);
  const [attendanceModal, setAttendanceModal] = useState(null); // { course, lessons, rows }

  // Direct assign form
  const [assignForm, setAssignForm] = useState({ courseId: '', mode: 'student', userId: '', levelId: '' });

  // New Course & Lesson Forms
  const [newCourse, setNewCourse] = useState({
    code: '',
    title_zh_tw: '',
    title_en: '',
    description_zh_tw: '',
    instructor_name: 'NMBC 職場聖經學院 講師團',
    category: '聖經研究',
    credits: 3.0,
    allowed_level_codes: ['AUD', 'BACH', 'MAST', 'DOC'],
    allow_self_apply: true,
    required_watch_percent: 80,
    assignment_required: true,
    assignment_prompt: '',
    assignment_due_at: '2027-02-28T15:59:00.000Z',
    cover_image: '/covers/cover-1.svg',
    initial_student_ids: [],
  });
  const [newCourseCoverFile, setNewCourseCoverFile] = useState(null);
  const [newCourseCoverPreview, setNewCourseCoverPreview] = useState('');
  const [newCourseStuSearch, setNewCourseStuSearch] = useState('');
  const [newCourseStuTrack, setNewCourseStuTrack] = useState('ALL');

  // Filter & Sort states for /staff-cms/students, /courses, /grading
  const [stuSearch, setStuSearch] = useState('');
  const [stuTrackFilter, setStuTrackFilter] = useState('ALL');
  const [stuCountryFilter, setStuCountryFilter] = useState('ALL');
  const [stuGradFilter, setStuGradFilter] = useState('ALL'); // ALL | ELIGIBLE | IN_PROGRESS | AUDIT
  const [stuSortBy, setStuSortBy] = useState('student_code');
  const [stuSortDir, setStuSortDir] = useState('asc');

  const [courseSearch, setCourseSearch] = useState('');
  const [courseCatFilter, setCourseCatFilter] = useState('ALL');
  const [courseHallFilter, setCourseHallFilter] = useState('ALL'); // ALL | OPEN | CLOSED
  const [courseTrackFilter, setCourseTrackFilter] = useState('ALL');
  const [courseVideoFilter, setCourseVideoFilter] = useState('ALL'); // ALL | HAS_VIDEO | NO_VIDEO
  const [courseSortBy, setCourseSortBy] = useState('default');
  const [courseSortDir, setCourseSortDir] = useState('asc');

  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeCourseFilter, setGradeCourseFilter] = useState('ALL');
  const [gradeTrackFilter, setGradeTrackFilter] = useState('ALL');
  const [gradeWatchFilter, setGradeWatchFilter] = useState('ALL'); // ALL | MET | UNMET
  const [gradeSortBy, setGradeSortBy] = useState('submitted_at');
  const [gradeSortDir, setGradeSortDir] = useState('desc');

  const [newLesson, setNewLesson] = useState({
    title_zh_tw: '',
    title_en: '',
    video_source_type: 'gdrive_api',
    gdrive_url: '',
    gdrive_file_id: '',
    video_url: '',
    duration_seconds: 600,
    reading_content: '',
  });
  const [driveParseResult, setDriveParseResult] = useState(null);
  const [gradeForm, setGradeForm] = useState({ score: 90, feedback: '' });
  const [saJsonInput, setSaJsonInput] = useState('');

  const toggleSort = (curBy, curDir, setBy, setDir, field) => {
    if (curBy === field) {
      setDir(curDir === 'asc' ? 'desc' : 'asc');
    } else {
      setBy(field);
      setDir('asc');
    }
  };
  const sortIndicator = (curBy, curDir, field) => (curBy === field ? (curDir === 'asc' ? ' ↑' : ' ↓') : ' ↕');

  const studentCountries = useMemo(() => {
    const set = new Set();
    students.forEach((s) => { if (s.country_code) set.add(s.country_code); });
    return [...set].sort();
  }, [students]);

  const exportStudents = useMemo(() => [...students].sort(suspendedLast), [students]);
  const filteredStudents = useMemo(() => {
    const q = stuSearch.trim().toLowerCase();
    const list = students.filter((st) => {
      if (stuTrackFilter !== 'ALL' && st.level_code !== stuTrackFilter) return false;
      if (stuCountryFilter !== 'ALL' && st.country_code !== stuCountryFilter) return false;
      const g = st.graduation || {};
      if (stuGradFilter === 'ELIGIBLE' && !(g.allowCreditAward !== false && g.eligible)) return false;
      if (stuGradFilter === 'IN_PROGRESS' && !(g.allowCreditAward !== false && !g.eligible)) return false;
      if (stuGradFilter === 'AUDIT' && g.allowCreditAward !== false) return false;
      if (q) {
        const hay = `${st.full_name || ''} ${st.student_code || ''} ${st.email || ''} ${st.timezone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = stuSortDir === 'asc' ? 1 : -1;
    const trackRank = { AUD: 1, BACH: 2, MAST: 3, DOC: 4 };
    return list.sort((a, b) => {
      const statusOrder = suspendedLast(a, b);
      if (statusOrder) return statusOrder;
      let cmp = 0;
      switch (stuSortBy) {
        case 'full_name':
          cmp = String(a.full_name || '').localeCompare(String(b.full_name || ''), 'zh-Hant');
          break;
        case 'level_code':
          cmp = (trackRank[a.level_code] || 9) - (trackRank[b.level_code] || 9);
          break;
        case 'country_code':
          cmp = String(a.country_code || '').localeCompare(String(b.country_code || ''));
          break;
        case 'enrolled_courses':
          cmp = Number(a.enrolled_courses || 0) - Number(b.enrolled_courses || 0);
          break;
        case 'earned_credits':
          cmp = Number(a.graduation?.earnedCredits || 0) - Number(b.graduation?.earnedCredits || 0);
          break;
        case 'study_seconds':
          cmp =
            (Number(a.total_watch_seconds || 0) + Number(a.total_reading_seconds || 0)) -
            (Number(b.total_watch_seconds || 0) + Number(b.total_reading_seconds || 0));
          break;
        case 'student_code':
        default:
          cmp = String(a.student_code || '').localeCompare(String(b.student_code || ''), undefined, { numeric: true });
          break;
      }
      return cmp * dir;
    });
  }, [students, stuSearch, stuTrackFilter, stuCountryFilter, stuGradFilter, stuSortBy, stuSortDir]);

  const courseCategories = useMemo(() => {
    const set = new Set();
    courses.forEach((c) => { if (c.category) set.add(c.category); });
    return [...set];
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    const list = courses.filter((c) => {
      const inHall = c.is_published !== false;
      if (courseCatFilter !== 'ALL' && (c.category || '') !== courseCatFilter) return false;
      if (courseHallFilter === 'OPEN' && !inHall) return false;
      if (courseHallFilter === 'CLOSED' && inHall) return false;
      if (courseTrackFilter !== 'ALL' && !(c.allowed_level_codes || []).includes(courseTrackFilter)) return false;
      const hasVid = Number(c.video_lesson_count || 0) > 0;
      if (courseVideoFilter === 'HAS_VIDEO' && !hasVid) return false;
      if (courseVideoFilter === 'NO_VIDEO' && hasVid) return false;
      if (q) {
        const hay = `${c.code || ''} ${c.title_zh_tw || ''} ${c.title_zh_cn || ''} ${c.title_en || ''} ${c.instructor_name || ''} ${c.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (courseSortBy === 'default') {
      return courseSortDir === 'asc' ? list : [...list].reverse();
    }
    const dir = courseSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (courseSortBy) {
        case 'code':
          cmp = String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
          break;
        case 'title':
          cmp = String(pickField(a, 'title') || '').localeCompare(String(pickField(b, 'title') || ''), 'zh-Hant');
          break;
        case 'credits':
          cmp = Number(a.credits || 0) - Number(b.credits || 0);
          break;
        case 'category':
          cmp = String(a.category || '').localeCompare(String(b.category || ''), 'zh-Hant');
          break;
        case 'instructor':
          cmp = String(a.instructor_name || '').localeCompare(String(b.instructor_name || ''), 'zh-Hant');
          break;
        case 'enrolled_count':
          cmp = Number(a.enrolled_count || 0) - Number(b.enrolled_count || 0);
          break;
        case 'lesson_count':
          cmp = Number(a.lesson_count || 0) - Number(b.lesson_count || 0);
          break;
        default:
          cmp = Number(a.id || 0) - Number(b.id || 0);
          break;
      }
      return cmp * dir;
    });
  }, [courses, courseSearch, courseCatFilter, courseHallFilter, courseTrackFilter, courseVideoFilter, courseSortBy, courseSortDir, lang]);

  const gradeCourseOptions = useMemo(() => {
    const map = new Map();
    submissions.forEach((s) => {
      if (s.course_id && !map.has(s.course_id)) {
        map.set(s.course_id, { id: s.course_id, code: s.course_code, title: s.course_title_zh_tw });
      }
    });
    return [...map.values()].sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true }));
  }, [submissions]);

  const filteredSubmissions = useMemo(() => {
    const q = gradeSearch.trim().toLowerCase();
    const list = submissions.filter((sub) => {
      if (gradeCourseFilter !== 'ALL' && String(sub.course_id) !== String(gradeCourseFilter)) return false;
      if (gradeTrackFilter !== 'ALL' && sub.level_code !== gradeTrackFilter) return false;
      if (gradeWatchFilter === 'MET' && !sub.watch_requirement_met) return false;
      if (gradeWatchFilter === 'UNMET' && sub.watch_requirement_met) return false;
      if (q) {
        const hay = `${sub.student_name || ''} ${sub.student_code || ''} ${sub.course_code || ''} ${sub.course_title_zh_tw || ''} ${sub.content_text || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = gradeSortDir === 'asc' ? 1 : -1;
    const statusRank = { SUBMITTED: 1, NEEDS_REVISION: 2, APPROVED: 3 };
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (gradeSortBy) {
        case 'student_name':
          cmp = String(a.student_name || '').localeCompare(String(b.student_name || ''), 'zh-Hant');
          break;
        case 'course_code':
          cmp = String(a.course_code || '').localeCompare(String(b.course_code || ''), undefined, { numeric: true });
          break;
        case 'watch_percent':
          cmp = Number(a.student_watch_percent || 0) - Number(b.student_watch_percent || 0);
          break;
        case 'status':
          cmp = (statusRank[a.status] || 9) - (statusRank[b.status] || 9);
          break;
        case 'submitted_at':
        default:
          cmp = String(a.submitted_at || '').localeCompare(String(b.submitted_at || ''));
          break;
      }
      return cmp * dir;
    });
  }, [submissions, gradeSearch, gradeCourseFilter, gradeTrackFilter, gradeWatchFilter, gradeSortBy, gradeSortDir]);

  const newCourseFilteredStudents = useMemo(() => {
    const q = newCourseStuSearch.trim().toLowerCase();
    return students.filter((st) => {
      if (newCourseStuTrack !== 'ALL' && st.level_code !== newCourseStuTrack) return false;
      if (q) {
        const hay = `${st.full_name || ''} ${st.student_code || ''} ${st.email || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, newCourseStuSearch, newCourseStuTrack]);

  const toggleInitialStudent = (studentId) => {
    setNewCourse((prev) => {
      const ids = prev.initial_student_ids || [];
      return {
        ...prev,
        initial_student_ids: ids.includes(studentId) ? ids.filter((id) => id !== studentId) : [...ids, studentId],
      };
    });
  };

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5500);
  };

  const handleExportStudiesCsv = async (scope) => {
    try {
      if (scope !== 'all' && !/^[1-9]\d*$/.test(String(scope))) throw new Error('請先選擇學員');
      const qs = scope !== 'all' ? `?studentId=${encodeURIComponent(scope)}` : '';
      const token = getStoredToken();
      const res = await fetch(`/api/admin/students/export-csv${qs}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const scopeLabel = scope === 'all'
        ? '全體學員'
        : (students.find((s) => String(s.id) === String(scope))?.student_code || scope);
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `NMBC_修課快照_${scopeLabel}_${dateStr}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      showToast('✅ 已匯出修課紀錄 CSV！');
    } catch (err) {
      showToast(`❌ 匯出失敗：${err.message}`);
    }
  };

  const refreshAll = async () => {
    const [ov, st, lv, cr, sub, enr] = await Promise.all([
      apiFetch('/api/admin/overview'),
      apiFetch('/api/admin/students'),
      apiFetch('/api/admin/levels'),
      apiFetch('/api/courses'),
      apiFetch(`/api/assignments/admin/list${statusFilter ? `?status=${statusFilter}` : ''}`),
      apiFetch(`/api/admin/enrollments${enrollFilter ? `?status=${enrollFilter}` : ''}`),
    ]);
    setOverview(ov);
    setStudents(st.students || []);
    setLevels(lv.levels || []);
    setCourses(cr.courses || []);
    setCourseHallEnabled(cr.courseHallEnabled !== false);
    setSubmissions(sub.submissions || []);
    setEnrollments(enr.enrollments || []);
    if (!assignForm.courseId && cr.courses?.length) {
      setAssignForm((prev) => ({
        ...prev,
        courseId: String(cr.courses[0].id),
        userId: st.students?.[0]?.id ? String(st.students[0].id) : '',
        levelId: lv.levels?.[0]?.id ? String(lv.levels[0].id) : '',
      }));
    }
  };

  const handleToggleGlobalCourseHall = async () => {
    const next = !courseHallEnabled;
    try {
      await adminWrite('更改課程大廳開放設定', '/api/admin/login-settings', {
        method: 'PUT',
        body: { courseHallEnabled: next },
      });
      setCourseHallEnabled(next);
      showToast(next ? '✅ 已開放「課程大廳（/course-hall）」！學員現在可瀏覽並申請選課。' : '🚫 已關閉「課程大廳（/course-hall）」！（已核准修課學員仍可於「我的課程」正常上課）');
    } catch (err) {
      if (!err.cancelled) alert(err.message);
    }
  };

  const handleToggleCourseInHall = async (course) => {
    const next = !course.is_published;
    try {
      await apiFetch(`/api/courses/${course.id}`, {
        method: 'PATCH',
        body: { is_published: next },
      });
      await refreshAll();
      showToast(next ? `✅ 已將「${course.code} · ${course.title_zh_tw}」於課程大廳開放顯示！` : `🚫 已將「${course.code} · ${course.title_zh_tw}」從課程大廳關閉隱藏。`);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveCourseEdit = async (e) => {
    e.preventDefault();
    if (!editCourseModal) return;
    try {
      await apiFetch(`/api/courses/${editCourseModal.id}`, {
        method: 'PATCH',
        body: {
          code: editCourseModal.code,
          title_zh_tw: editCourseModal.title_zh_tw,
          title_zh_cn: editCourseModal.title_zh_cn || editCourseModal.title_zh_tw,
          title_en: editCourseModal.title_en || editCourseModal.title_zh_tw,
          description_zh_tw: editCourseModal.description_zh_tw ?? '',
          description_zh_cn: editCourseModal.description_zh_cn || editCourseModal.description_zh_tw || '',
          description_en: editCourseModal.description_en || editCourseModal.description_zh_tw || '',
          credits: Number(editCourseModal.credits),
          category: editCourseModal.category,
          instructor_name: editCourseModal.instructor_name,
          cover_image: editCourseModal.cover_image,
          is_published: Boolean(editCourseModal.is_published),
        },
      });
      setEditCourseModal(null);
      await refreshAll();
      showToast('✅ 已儲存課程資訊（含課程說明與封面圖片）！');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleUploadCourseCover = async (courseId, file) => {
    if (!courseId || !file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('圖片檔案大小不可超過 5MB。');
      return;
    }
    setUploadingCourseCover(true);
    try {
      const fd = new FormData();
      fd.append('cover', file);
      const res = await apiFetch(`/api/courses/${courseId}/cover`, {
        method: 'POST',
        body: fd,
      });
      setEditCourseModal((prev) =>
        prev && prev.id === courseId ? { ...prev, cover_image: res.cover_image } : prev
      );
      await refreshAll();
      showToast('✅ 已更新課程大廳封面圖片！');
    } catch (err) {
      alert(err.message || '上傳課程圖片失敗');
    } finally {
      setUploadingCourseCover(false);
    }
  };

  const handleResetCourseCover = async (courseId) => {
    if (!courseId) return;
    setUploadingCourseCover(true);
    try {
      const res = await apiFetch(`/api/courses/${courseId}/cover`, { method: 'DELETE' });
      setEditCourseModal((prev) =>
        prev && prev.id === courseId ? { ...prev, cover_image: res.cover_image } : prev
      );
      await refreshAll();
      showToast('✅ 已恢復預設課程封面圖片。');
    } catch (err) {
      alert(err.message || '恢復預設封面失敗');
    } finally {
      setUploadingCourseCover(false);
    }
  };

  useEffect(() => {
    refreshAll();
  }, []);

  const refreshSubmissions = async (filter = statusFilter) => {
    const res = await apiFetch(`/api/assignments/admin/list${filter ? `?status=${filter}` : ''}`);
    setSubmissions(res.submissions || []);
  };

  const refreshEnrollments = async (filter = enrollFilter) => {
    const res = await apiFetch(`/api/admin/enrollments${filter ? `?status=${filter}` : ''}`);
    setEnrollments(res.enrollments || []);
  };

  const loadCourseLessons = async (courseId) => {
    const res = await apiFetch(`/api/courses/${courseId}`);
    setCourseDetailMap((prev) => ({ ...prev, [courseId]: res.lessons || [] }));
  };

  const openStudentTranscript = async (studentId) => {
    const res = await apiFetch(`/api/admin/students/${studentId}/transcript`);
    setTranscriptModal(res);
  };

  const openStudentRoster = async (studentId) => {
    const res = await apiFetch(`/api/admin/students/${studentId}/enrollments`);
    setStudentRosterModal({
      student: res.student,
      custom_required_credits: res.student.custom_required_credits ?? '',
      credit_adjustment: res.student.credit_adjustment ?? 0,
      credit_adjustment_note: res.student.credit_adjustment_note || '',
      items: res.items || [],
    });
  };

  const handleSaveStudentRoster = async (e) => {
    e.preventDefault();
    if (!studentRosterModal) return;
    try {
      const res = await adminWrite('更新學分與修課紀錄 · '+studentRosterModal.student.full_name, `/api/admin/students/${studentRosterModal.student.id}/enrollments`, {
        method: 'PUT',
        body: {
          custom_required_credits: studentRosterModal.custom_required_credits,
          credit_adjustment: studentRosterModal.credit_adjustment,
          credit_adjustment_note: studentRosterModal.credit_adjustment_note,
          bachelor_completed_course_ids: studentRosterModal.items
            .filter((it) => it.bachelor_completed)
            .map((it) => it.courseId),
          courses: studentRosterModal.items.map((it) => ({
            courseId: it.courseId,
            enrolled: Boolean(it.enrolled) && !it.bachelor_completed,
            bachelor_completed: Boolean(it.bachelor_completed),
            custom_credits: it.custom_credits,
            study_mode: it.study_mode,
          })),
        },
      });
      setStudentRosterModal(null);
      await refreshAll();
      const extra =
        res.excludedOverlapCount > 0 ? `（並自動排除 ${res.excludedOverlapCount} 門學士已修重複課程）` : '';
      showToast(`✅ 已儲存「${studentRosterModal.student.full_name}」的個別學分數與選課列表！${extra}`);
    } catch (err) {
      if (!err.cancelled) alert(err.message);
    }
  };

  const openAttendanceMatrix = async (courseId) => {
    const res = await apiFetch(`/api/admin/courses/${courseId}/attendance`);
    setAttendanceModal(res);
  };

  const saveAttendance = async (userId, lessonId, mode, courseId, allLessons = false) => {
    if (savingAttendance || !mode) return;
    if (allLessons && !window.confirm('確定將這位學員本課所有堂次改為「'+({live:'直播',online:'線上',in_person:'實體'}[mode])+'」並重新計算學分？')) return;
    setSavingAttendance(true);
    try {
      const res = await apiFetch('/api/admin/attendance/in-person', {
        method: 'POST',
        body: { userId, lessonId, courseId, mode, allLessons },
      });
      await openAttendanceMatrix(courseId);
      await refreshAll();
      if (res.courseProgress?.justAwarded) {
        showToast(`🎉 已更新點名！該生修課與作業條件皆已達成，系統自動核發 ${res.courseProgress.creditsEarned} 學分！`);
      }
    } catch (err) {
      alert(err.message);
    } finally { setSavingAttendance(false); }
  };

  // Save Graduation Rules for 旁聽生 / 學士生 / 碩士生 / 博士生（滿足學分即可）
  const handleSaveLevelGrad = async (e) => {
    e.preventDefault();
    if (!editLevelModal) return;
    try {
      await apiFetch(`/api/admin/levels/${editLevelModal.id}`, {
        method: 'PATCH',
        body: {
          ...editLevelModal,
          min_completed_courses: 0,
          min_study_hours: 0,
        },
      });
      setEditLevelModal(null);
      await refreshAll();
      showToast(`已更新「${editLevelModal.name_zh_tw}」的畢業學分條件！學生端已即時同步。`);
    } catch (err) {
      alert(err.message);
    }
  };

  // Save Course Access Controls (who can take / apply)
  const handleSaveAccess = async (e) => {
    e.preventDefault();
    if (!accessModal) return;
    try {
      await apiFetch(`/api/courses/${accessModal.id}`, {
        method: 'PATCH',
        body: {
          allowed_level_codes: accessModal.allowed_level_codes,
          allow_self_apply: accessModal.allow_self_apply,
          category: accessModal.category,
        },
      });
      setAccessModal(null);
      await refreshAll();
      showToast(`已更新「${accessModal.code}」的修課對象與選課申請權限！`);
    } catch (err) {
      alert(err.message);
    }
  };

  // Direct Admin Enrollment Assignment (individual or whole degree track!)
  const handleAssignEnrollment = async (e) => {
    e.preventDefault();
    try {
      const payload =
        assignForm.mode === 'student'
          ? { courseId: Number(assignForm.courseId), userId: Number(assignForm.userId) }
          : { courseId: Number(assignForm.courseId), levelId: Number(assignForm.levelId) };
      const res = await apiFetch('/api/admin/enrollments/assign', { method: 'POST', body: payload });
      await refreshAll();
      const skipMsg =
        res.skippedBachelorCount > 0
          ? `（已自動排除 ${res.skippedBachelorCount} 位學士階段已修過本課之碩士生：${(res.skippedNames || []).join('、')}）`
          : '';
      showToast(`✅ 已成功指派 ${res.assignedCount} 位學員開通修課權限！${skipMsg}`);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReviewEnrollment = async (enrollId, nextStatus) => {
    let review_note = '';
    if (nextStatus === 'REJECTED') {
      review_note = prompt('請輸入婉拒選課原因（學生將於課程大廳看到此回覆）：', '本學期修課額滿或尚須先修基礎課程') || '';
    } else if (nextStatus === 'REVOKED') {
      if (!confirm('確定撤銷該生此課程的修課權限？（撤銷後學生將無法進入教室看影片）')) return;
      review_note = '教務處調整停權／退選';
    } else {
      review_note = '教務處核准修課';
    }
    try {
      await apiFetch(`/api/admin/enrollments/${enrollId}`, {
        method: 'PATCH',
        body: { status: nextStatus, review_note },
      });
      await refreshAll();
      showToast(
        nextStatus === 'ENROLLED'
          ? '✅ 已核准選課！該學員現在已可進入教室觀看加密影片與繳交作業。'
          : nextStatus === 'REJECTED'
          ? '已婉拒此選課申請並通知學生。'
          : '已撤銷該學員的修課權限。'
      );
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveStudent = async (e) => {
    e.preventDefault();
    const { mode, data } = studentModal;
    try {
      if (mode === 'create') {
        await adminWrite('建立學員 · '+data.full_name, '/api/admin/students', { method: 'POST', body: data });
        showToast(`已成功建立學生學籍：${data.full_name}`);
      } else {
        await adminWrite('修改學籍 · '+data.full_name, `/api/admin/students/${data.id}`, { method: 'PATCH', body: data });
        showToast(`已更新學生學籍資料：${data.full_name}`);
      }
      setStudentModal(null);
      await refreshAll();
    } catch (err) {
      if (!err.cancelled) alert(err.message);
    }
  };

  const handleSaveCourse = async (e) => {
    e.preventDefault();
    try {
      const createdCode = newCourse.code;
      const res = await apiFetch('/api/courses', { method: 'POST', body: newCourse });
      if (newCourseCoverFile && res?.course?.id) {
        try {
          const fd = new FormData();
          fd.append('cover', newCourseCoverFile);
          await apiFetch(`/api/courses/${res.course.id}/cover`, { method: 'POST', body: fd });
        } catch (coverErr) {
          alert(`課程已建立，但封面圖片上傳失敗：${coverErr.message}`);
        }
      }
      setCourseModal(false);
      setNewCourse({
        code: '',
        title_zh_tw: '',
        title_en: '',
        description_zh_tw: '',
        instructor_name: 'NMBC 職場聖經學院 講師團',
        category: '聖經研究',
        credits: 3.0,
        allowed_level_codes: ['AUD', 'BACH', 'MAST', 'DOC'],
        allow_self_apply: true,
        required_watch_percent: 80,
        assignment_required: true,
        assignment_prompt: '',
        assignment_due_at: '2027-02-28T15:59:00.000Z',
        cover_image: '/covers/cover-1.svg',
        initial_student_ids: [],
      });
      if (newCourseCoverPreview) URL.revokeObjectURL(newCourseCoverPreview);
      setNewCourseCoverFile(null);
      setNewCourseCoverPreview('');
      setNewCourseStuSearch('');
      setNewCourseStuTrack('ALL');
      await refreshAll();
      const cnt = Number(res.enrolledCount || 0);
      showToast(
        cnt > 0
          ? `✅ 已建立新課程：${createdCode}，並同步為 ${cnt} 位學員開通修課權限！`
          : `✅ 已建立新課程：${createdCode}`
      );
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
      await apiFetch(`/api/courses/${lessonModal.id}/lessons`, { method: 'POST', body: newLesson });
      await loadCourseLessons(lessonModal.id);
      await refreshAll();
      setLessonModal(null);
      setDriveParseResult(null);
      showToast('已新增課程單元與影片來源');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteLesson = async (courseId, lessonId) => {
    if (!confirm('確定刪除此課程單元？')) return;
    await apiFetch(`/api/courses/${courseId}/lessons/${lessonId}`, { method: 'DELETE' });
    loadCourseLessons(courseId);
    refreshAll();
  };

  const handleTranscodeHls = async (courseId, lessonId, release, title, bytes) => {
    if (release && !confirm(`「${title}」將切回原片，移除本機加密 HLS（約 ${displaySize(bytes)}）。原片、學習進度與權限保留，已開啟的播放器可能需重新整理。確定釋放？`)) return;
    setTranscodingId(lessonId);
    try {
      const base = '/api/videos/lesson/' + lessonId;
      const result = release ? await apiFetch(base + '/hls', { method: 'DELETE' })
        : await apiFetch(base + '/transcode-hls', { method: 'POST' });
      showToast(release ? '已切回原片，移除 ' + displaySize(result.removedBytes) + ' HLS 快取'
        : '轉碼加密完成，HLS 占用 ' + displaySize(result.hls.totalBytes));
    } catch (err) {
      alert(err.message);
    } finally {
      setTranscodingId(null);
      if (courseDetailMap[courseId]) loadCourseLessons(courseId).catch(() => alert('請重新整理單元清單。'));
    }
  };

  const handleBindDriveSubmit = async (e) => {
    e.preventDefault();
    if (!bindDriveModal) return;
    try {
      await apiFetch(`/api/courses/${bindDriveModal.courseId}/lessons/${bindDriveModal.lesson.id}`, {
        method: 'PATCH',
        body: { video_source_type: 'gdrive_api', gdrive_url: bindDriveModal.driveUrl },
      });
      await loadCourseLessons(bindDriveModal.courseId);
      showToast('已更新 Google Drive 檔案連結！');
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
        body: { status: decision, score: null, feedback: gradeForm.feedback },
      });
      setGradingTarget(null);
      await refreshAll();
      if (res.creditResult?.justAwarded) {
        showToast(`🎉 批改通過！該生影片亦達標，系統已自動核發 ${res.creditResult.creditsEarned} 學分！`);
      } else if (decision === 'APPROVED') {
        showToast('作業已評定通過。');
      } else {
        showToast('已退回作業，通知學生補交。');
      }
    } catch (err) {
      alert(err.message);
    }
  };

  useEffect(() => {
    if (overview?.driveStatus?.assignmentsFolderId && !assignFolderInput) {
      setAssignFolderInput(overview.driveStatus.assignmentsFolderId);
    }
  }, [overview?.driveStatus?.assignmentsFolderId]);

  const handleSaveDriveSa = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings/gdrive', {
        method: 'POST',
        body: { serviceAccountJson: saJsonInput },
      });
      setSaJsonInput('');
      await refreshAll();
      showToast('Google Drive API Service Account 設定已更新！');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveAssignmentsFolder = async (e) => {
    e.preventDefault();
    setSavingAssignFolder(true);
    setAssignFolderTest(null);
    try {
      const res = await apiFetch('/api/admin/settings/gdrive-assignments-folder', {
        method: 'POST',
        body: { folderUrlOrId: assignFolderInput },
      });
      setAssignFolderInput(res.folderId || '');
      setAssignFolderTest(res.testResult || null);
      await refreshAll();
      if (!res.folderId) {
        showToast('已停用作業自動上傳至 Google 雲端硬碟。');
      } else if (res.testResult?.canWrite) {
        showToast(`✅ 已綁定作業雲端資料夾「${res.testResult.name}」，上傳權限驗證通過！`);
      } else {
        showToast('⚠️ 已儲存資料夾 ID，但服務帳號尚未取得寫入權限（請查看下方提示）。');
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingAssignFolder(false);
    }
  };

  const handleConfirmDeleteSubmission = async () => {
    if (!deleteSubModal) return;
    setDeletingSub(true);
    try {
      await apiFetch(`/api/assignments/${deleteSubModal.id}`, { method: 'DELETE' });
      const label = `${deleteSubModal.student_name} (${deleteSubModal.course_code})`;
      setDeleteSubModal(null);
      await refreshAll();
      showToast(`🗑️ 已永久刪除作業紀錄：${label}，並重新檢核該生學分狀態。`);
    } catch (err) {
      alert(err.message);
    } finally {
      setDeletingSub(false);
    }
  };

  const handleSyncSubToDrive = async (subId) => {
    setSyncingSubId(subId);
    try {
      await apiFetch(`/api/assignments/${subId}/sync-drive`, { method: 'POST' });
      await refreshSubmissions(statusFilter);
      showToast('☁️ 作業已成功上傳至 Google 共用雲端硬碟！');
    } catch (err) {
      alert(err.message);
      await refreshSubmissions(statusFilter);
    } finally {
      setSyncingSubId(null);
    }
  };

  const toggleAllowedCode = (codes, code) =>
    codes.includes(code) ? codes.filter((c) => c !== code) : [...codes, code];

  return (
    <div className="container main-content">
      <div className="section-header">
        <div>
          <h1 className="section-title">{t('adminPortal')}</h1>
          <p className="section-subtitle">
            旁聽生／學士生／碩士生／博士生學籍與畢業學分控管、修課權限與選課審核、Google Drive 加密 HLS 課程管理
          </p>
        </div>
        <div className="flex-gap">
          <button type="button" onClick={() => handleExportStudiesCsv('all')} className="btn btn-secondary btn-sm">
            <Download size={15} />
            {t('exportCsvBtn')}
          </button>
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
                  password: '',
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
          { id: 'students', label: '學籍與畢業條件', icon: GraduationCap },
          {
            id: 'enrollments',
            label: `選課審核與名單${overview?.kpis?.pendingEnrollments ? ` (${overview.kpis.pendingEnrollments})` : ''}`,
            icon: UserCheck,
          },
          { id: 'courses', label: '課程權限與 Drive 影片', icon: BookOpen },
          {
            id: 'grading',
            label: `${t('tabGrading')}${overview?.kpis?.pendingAssignments ? ` (${overview.kpis.pendingAssignments})` : ''}`,
            icon: FileCheck2,
          },
          { id: 'login_settings', label: '登入與帳號設定', icon: Lock },
          { id: 'email_settings', label: '官方郵件通知', icon: Mail },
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

      {/* TAB: LOGIN & ACCOUNT SETTINGS */}
      {activeTab === 'login_settings' && <LoginSettingsPanel user={user} levels={levels} onRefresh={refreshAll} />}

      {/* TAB: OFFICIAL GOOGLE WORKSPACE EMAIL NOTIFICATIONS */}
      {activeTab === 'email_settings' && <EmailSettingsPanel user={user} />}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && overview && (
        <div>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiActiveStudents')}</div>
              <div className="kpi-value">{overview.kpis.activeStudents}</div>
              <div className="kpi-sub">旁聽／學士／碩士／博士共 {overview.kpis.totalStudents} 位</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">待審核選課申請</div>
              <div className="kpi-value" style={{ color: overview.kpis.pendingEnrollments > 0 ? 'var(--gold)' : 'var(--emerald)' }}>
                {overview.kpis.pendingEnrollments}
              </div>
              <div className="kpi-sub">點「選課審核與名單」核准開課</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiPendingGrading')}</div>
              <div className="kpi-value" style={{ color: overview.kpis.pendingAssignments > 0 ? 'var(--gold)' : 'var(--emerald)' }}>
                {overview.kpis.pendingAssignments}
              </div>
              <div className="kpi-sub">點「作業批改中心」自動核發學分</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('kpiCreditsAwarded')}</div>
              <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
                {overview.kpis.totalCreditsAwarded}
              </div>
              <div className="kpi-sub">累計學習 {overview.kpis.totalStudyHours} 小時</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
            <div className="card card-pad">
              <h3 style={{ fontSize: 16, marginBottom: 14 }}>各學籍人數與畢業門檻</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {overview.byLevel.map((lv) => {
                  const pct = Math.round((lv.student_count / Math.max(1, overview.kpis.totalStudents)) * 100);
                  return (
                    <div key={lv.id}>
                      <div className="flex-between" style={{ fontSize: 13.5, marginBottom: 4 }}>
                        <span>
                          <strong className="mono">{lv.code}</strong> · {pickField(lv, 'name')}（{lv.allow_credit_award ? `畢業門檻 ${lv.required_credits} 學分` : '旁聽不計學分'}）
                        </span>
                        <span className="mono" style={{ fontWeight: 600 }}>{lv.student_count} 位</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill gold" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card card-pad">
              <h3 style={{ fontSize: 16, marginBottom: 14 }}>{t('globalDistribution')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {overview.byCountry.map((item) => {
                  const meta = getCountryMeta(item.country_code);
                  const pct = Math.round((item.count / Math.max(1, overview.kpis.totalStudents)) * 100);
                  return (
                    <div key={item.country_code}>
                      <div className="flex-between" style={{ fontSize: 13.5, marginBottom: 4 }}>
                        <span>{meta.flag} {getCountryName(item.country_code, lang)}</span>
                        <span className="mono" style={{ fontWeight: 600 }}>{item.count} ({pct}%)</span>
                      </div>
                      <div className="progress-track"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STUDENT TRACKS, GRADUATION CONDITIONS & REGISTRY */}
      {activeTab === 'students' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Editable Graduation Conditions Panel for 旁聽生 / 學士生 / 碩士生 / 博士生 */}
          <div className="card card-pad">
            <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: 17 }}>學籍與畢業條件控管（旁聽生 / 學士生 / 碩士生 / 博士生）</h3>
                <p className="text-secondary" style={{ fontSize: 13 }}>
                  畢業條件管控採「滿足畢業學分即可」；後台可隨時調整各學籍的畢業學分門檻（預設：學士 40／碩士 60／博士 80）與畢業規定說明
                </p>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
              {levels.map((lv) => (
                <div
                  key={lv.id}
                  style={{
                    padding: 16,
                    borderRadius: 10,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-inset)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div className="flex-between">
                    <span className="badge badge-navy mono">{lv.code} · {lv.name_zh_tw}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setEditLevelModal({ ...lv })}
                    >
                      <Edit3 size={13} /> 調整學分
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                    <span className="badge badge-gold mono">
                      {lv.allow_credit_award ? `畢業學分：${lv.required_credits} 學分（滿足即可）` : '旁聽不計學分'}
                    </span>
                    <span className={`badge ${lv.allow_credit_award ? 'badge-emerald' : 'badge-neutral'}`}>
                      {lv.allow_credit_award ? '核發正式學分' : '旁聽修習'}
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {lv.graduation_note || lv.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Student Registry Table */}
          <div className="card">
            <div className="card-pad flex-between" style={{ paddingBottom: 12, flexWrap: 'wrap', gap: 10 }}>
              <h3 style={{ fontSize: 16 }}>
                全球學生學籍與畢業進度總表（顯示 {filteredStudents.length} / {students.length} 位）
              </h3>
              <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 160, padding: '6px 10px', fontSize: 13 }}
                  value={exportScope}
                  onChange={(e) => setExportScope(e.target.value)}
                >
                  <option value="all">匯出範圍：全體學員</option>
                  {exportStudents.map((st) => (
                    <option key={st.id} value={String(st.id)}>
                      {st.student_code} · {st.full_name}{st.status === 'suspended' ? '（已停權）' : ''}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExportStudiesCsv(exportScope)}>
                  📥 匯出修課紀錄 CSV
                </button>
              </div>
            </div>

            {/* Filter & Sort Toolbar for /staff-cms/students */}
            <div
              style={{
                padding: '12px 20px',
                borderTop: '1px solid var(--border-hairline)',
                borderBottom: '1px solid var(--border-hairline)',
                background: 'var(--bg-inset)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <input
                className="input"
                style={{ maxWidth: 220, padding: '6px 10px', fontSize: 13 }}
                placeholder="🔍 搜尋姓名／學號／Email…"
                value={stuSearch}
                onChange={(e) => setStuSearch(e.target.value)}
              />
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={stuTrackFilter}
                onChange={(e) => setStuTrackFilter(e.target.value)}
              >
                <option value="ALL">學籍：全部</option>
                {levels.map((lv) => (
                  <option key={lv.code} value={lv.code}>{lv.name_zh_tw} ({lv.code})</option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={stuCountryFilter}
                onChange={(e) => setStuCountryFilter(e.target.value)}
              >
                <option value="ALL">地區：全部</option>
                {studentCountries.map((cc) => {
                  const m = getCountryMeta(cc);
                  return <option key={cc} value={cc}>{m.flag} {getCountryName(cc, lang)}</option>;
                })}
              </select>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={stuGradFilter}
                onChange={(e) => setStuGradFilter(e.target.value)}
              >
                <option value="ALL">畢業狀態：全部</option>
                <option value="ELIGIBLE">✓ 已達畢業學分</option>
                <option value="IN_PROGRESS">⏳ 學分累積中</option>
                <option value="AUDIT">旁聽不計學分</option>
              </select>
              <div className="flex-gap" style={{ marginLeft: 'auto', flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                  value={stuSortBy}
                  onChange={(e) => setStuSortBy(e.target.value)}
                >
                  <option value="student_code">排序：學號</option>
                  <option value="full_name">排序：姓名</option>
                  <option value="level_code">排序：學籍身分</option>
                  <option value="country_code">排序：國家地區</option>
                  <option value="enrolled_courses">排序：已修課程數</option>
                  <option value="earned_credits">排序：已取得學分</option>
                  <option value="study_seconds">排序：累計學習時數</option>
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setStuSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                >
                  {stuSortDir === 'asc' ? '↑ 升冪' : '↓ 降冪'}
                </button>
                {(stuSearch || stuTrackFilter !== 'ALL' || stuCountryFilter !== 'ALL' || stuGradFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setStuSearch('');
                      setStuTrackFilter('ALL');
                      setStuCountryFilter('ALL');
                      setStuGradFilter('ALL');
                    }}
                  >
                    ✕ 清除篩選
                  </button>
                )}
              </div>
            </div>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'student_code')}>
                      學號 / 姓名{sortIndicator(stuSortBy, stuSortDir, 'student_code')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'level_code')}>
                      學籍身分{sortIndicator(stuSortBy, stuSortDir, 'level_code')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'country_code')}>
                      地區與時區{sortIndicator(stuSortBy, stuSortDir, 'country_code')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'enrolled_courses')}>
                      已修課程{sortIndicator(stuSortBy, stuSortDir, 'enrolled_courses')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'earned_credits')}>
                      畢業學分進度{sortIndicator(stuSortBy, stuSortDir, 'earned_credits')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(stuSortBy, stuSortDir, setStuSortBy, setStuSortDir, 'study_seconds')}>
                      累計時數{sortIndicator(stuSortBy, stuSortDir, 'study_seconds')}
                    </th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                        查無符合目前篩選條件的學員資料。
                      </td>
                    </tr>
                  ) : filteredStudents.map((st) => {
                    const meta = getCountryMeta(st.country_code);
                    const g = st.graduation || {};
                    const suspended = st.status === 'suspended';
                    return (
                      <tr key={st.id} className={suspended ? 'registry-suspended' : undefined}>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {st.full_name}
                            {suspended && <span className="badge registry-status">已停權</span>}
                          </div>
                          <div className="mono text-muted" style={{ fontSize: 12 }}>{st.student_code} · {st.email}</div>
                        </td>
                        <td>
                          <span className={`badge ${st.level_code === 'DOC' ? 'badge-emerald' : st.level_code === 'MAST' ? 'badge-gold' : st.level_code === 'AUD' ? 'badge-neutral' : 'badge-navy'}`}>
                            {st.level_name_zh_tw}
                          </span>
                          {st.level_code === 'MAST' && Number(st.bachelor_completed_count || 0) > 0 && (
                            <div style={{ marginTop: 4 }}>
                              <span className="badge badge-neutral mono" style={{ fontSize: 11 }}>
                                🎓 學士已修 {st.bachelor_completed_count} 門（排除）
                              </span>
                            </div>
                          )}
                        </td>
                        <td>
                          <div>{meta.flag} {getCountryName(st.country_code, lang)}</div>
                          <div className="mono text-muted" style={{ fontSize: 11.5 }}>{st.timezone}</div>
                        </td>
                        <td className="mono">{st.enrolled_courses || 0} 門</td>
                        <td>
                          {g.allowCreditAward === false ? (
                            <span className="badge badge-neutral">旁聽不計學分（累計 {g.totalStudyHours}h）</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <span className={`badge mono ${g.eligible ? 'badge-emerald' : 'badge-gold'}`}>
                                {g.earnedCredits} / {g.requiredCredits} 學分
                                {g.customRequiredCredits !== null && g.customRequiredCredits !== undefined ? ' (個別)' : ''}
                                {g.eligible ? ' ✓' : ''}
                              </span>
                              {Number(g.creditAdjustment) !== 0 && (
                                <span className="mono text-muted" style={{ fontSize: 11 }}>
                                  含抵免/調整 {g.creditAdjustment > 0 ? `+${g.creditAdjustment}` : g.creditAdjustment}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 12.5 }}>
                          {formatDuration((st.total_watch_seconds || 0) + (st.total_reading_seconds || 0))}
                        </td>
                        <td>
                          <div className="flex-gap">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => openStudentRoster(st.id)}>
                              📋 選課與學分
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openStudentTranscript(st.id)}>
                              <Eye size={14} /> 修業表
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setStudentModal({ mode: 'edit', data: { ...st, level_change_reason: '' } })}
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

      {/* TAB 3 (NEW): ENROLLMENT APPROVAL & ACCESS ASSIGNMENT */}
      {activeTab === 'enrollments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Direct Assign Bar */}
          <form className="card card-pad" onSubmit={handleAssignEnrollment}>
            <h3 style={{ fontSize: 16, marginBottom: 12 }}>➕ 後台直接指派修課權限（支援單一學生或整批學籍配課）</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, alignItems: 'end' }}>
              <div className="form-field">
                <label className="form-label">選擇課程</label>
                <select className="select" value={assignForm.courseId} onChange={(e) => setAssignForm({ ...assignForm, courseId: e.target.value })}>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.code} · {c.title_zh_tw}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">指派方式</label>
                <select className="select" value={assignForm.mode} onChange={(e) => setAssignForm({ ...assignForm, mode: e.target.value })}>
                  <option value="student">指定個別學生</option>
                  <option value="level">整批指派給特定學籍</option>
                </select>
              </div>
              {assignForm.mode === 'student' ? (
                <div className="form-field">
                  <label className="form-label">選擇學生</label>
                  <select className="select" value={assignForm.userId} onChange={(e) => setAssignForm({ ...assignForm, userId: e.target.value })}>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>{s.full_name} ({s.student_code} · {s.level_name_zh_tw})</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="form-field">
                  <label className="form-label">選擇整批學籍</label>
                  <select className="select" value={assignForm.levelId} onChange={(e) => setAssignForm({ ...assignForm, levelId: e.target.value })}>
                    {levels.map((lv) => (
                      <option key={lv.id} value={lv.id}>全體 {lv.name_zh_tw} ({lv.code})</option>
                    ))}
                  </select>
                </div>
              )}
              <button type="submit" className="btn btn-primary">
                <UserCheck size={15} /> 立即核准開通修課
              </button>
            </div>
          </form>

          {/* Enrollment Applications & Roster Table */}
          <div className="card">
            <div className="card-pad flex-between" style={{ borderBottom: '1px solid var(--border-hairline)', flexWrap: 'wrap', gap: 10 }}>
              <h3 style={{ fontSize: 16 }}>選課申請審核與課程修讀名單 ({enrollments.length})</h3>
              <div className="flex-gap">
                {[
                  { val: '', label: '全部' },
                  { val: 'PENDING', label: '待審核申請' },
                  { val: 'ENROLLED', label: '已核准修課' },
                  { val: 'REJECTED', label: '已婉拒' },
                  { val: 'REVOKED', label: '已撤銷' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    className={`btn btn-sm ${enrollFilter === opt.val ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => {
                      setEnrollFilter(opt.val);
                      refreshEnrollments(opt.val);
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
                    <th>學生 / 學籍</th>
                    <th>申請／修讀課程</th>
                    <th>來源與申請動機</th>
                    <th>狀態</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {enrollments.map((en) => (
                    <tr key={en.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{en.student_name}</div>
                        <div className="mono text-muted" style={{ fontSize: 12 }}>
                          {en.student_code} · <strong>{en.level_name_zh_tw}</strong>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{en.course_code}</div>
                        <div className="text-muted" style={{ fontSize: 12 }}>{en.course_title_zh_tw}</div>
                      </td>
                      <td style={{ maxWidth: 280, fontSize: 13 }}>
                        <span className="badge badge-neutral" style={{ marginBottom: 4 }}>
                          {en.source === 'student_apply' ? '學生課程大廳申請' : '後台直接指派'}
                        </span>
                        {en.apply_reason && <div style={{ color: 'var(--ink-primary)' }}>{en.apply_reason}</div>}
                        {en.review_note && <div className="text-muted" style={{ fontSize: 12 }}>教務備註：{en.review_note}</div>}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            en.status === 'ENROLLED'
                              ? 'badge-emerald'
                              : en.status === 'PENDING'
                              ? 'badge-gold'
                              : 'badge-crimson'
                          }`}
                        >
                          {en.status === 'ENROLLED'
                            ? '已核准修課'
                            : en.status === 'PENDING'
                            ? '待審核申請'
                            : en.status === 'REJECTED'
                            ? '已婉拒'
                            : '已撤銷停權'}
                        </span>
                      </td>
                      <td>
                        <div className="flex-gap">
                          {en.status !== 'ENROLLED' && (
                            <button
                              type="button"
                              className="btn btn-emerald btn-sm"
                              onClick={() => handleReviewEnrollment(en.id, 'ENROLLED')}
                            >
                              核准修課
                            </button>
                          )}
                          {en.status === 'PENDING' && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleReviewEnrollment(en.id, 'REJECTED')}
                            >
                              婉拒
                            </button>
                          )}
                          {en.status === 'ENROLLED' && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleReviewEnrollment(en.id, 'REVOKED')}
                            >
                              撤銷修課權限
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: COURSES, ACCESS CONTROL & GOOGLE DRIVE HLS */}
      {activeTab === 'courses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ fontSize: 17 }}>課程權限控管與 Google Drive 加密影片</h3>
              <p className="text-secondary" style={{ fontSize: 13.5 }}>
                可直接編輯課程名稱、編號、學分、分類與老師名稱，一鍵開關課程大廳顯示，並管理加密 HLS 影片與講義
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCourseModal(true)}>
              <Plus size={15} /> {t('addCourseBtn')}
            </button>
          </div>

          <CourseSyncPanel onRefresh={async () => {
            setMediaRevision(n => n + 1);
            await Promise.all([refreshAll(), ...Object.keys(courseDetailMap).map(loadCourseLessons)]);
          }} />
          <MediaSpace busyId={transcodingId} onSwitch={handleTranscodeHls} revision={mediaRevision} />
          {/* Global Course Hall Master Switch */}
          <div
            className="card card-pad"
            style={{
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              background: courseHallEnabled ? '#f3fbf7' : '#fff5f5',
              borderColor: courseHallEnabled ? '#bbf7d0' : '#fecaca',
            }}
          >
            <div>
              <div className="flex-gap" style={{ marginBottom: 4, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15, color: 'var(--navy)' }}>🧭 課程大廳（/course-hall）總開關</strong>
                <span className={`badge ${courseHallEnabled ? 'badge-emerald' : 'badge-crimson'}`}>
                  {courseHallEnabled ? '🟢 目前開放中（學員可瀏覽與申請選課）' : '🔴 目前已關閉（學員無法進入大廳選課）'}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                共 <strong>{courses.length} 門課程</strong>（合計 <strong>{courses.reduce((s, c) => s + Number(c.credits || 0), 0)} 學分</strong>）｜大廳開放{' '}
                <strong>{courses.filter((c) => c.is_published !== false).length} 門</strong> · 隱藏{' '}
                <strong>{courses.filter((c) => c.is_published === false).length} 門</strong>
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${courseHallEnabled ? 'btn-danger' : 'btn-emerald'}`}
              style={{ fontWeight: 700 }}
              onClick={handleToggleGlobalCourseHall}
            >
              {courseHallEnabled ? '🚫 關閉課程大廳' : '✅ 開放課程大廳'}
            </button>
          </div>

          {/* Filter & Sort Toolbar for /staff-cms/courses */}
          <div className="card card-pad" style={{ padding: '12px 16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                className="input"
                style={{ maxWidth: 230, padding: '6px 10px', fontSize: 13 }}
                placeholder="🔍 搜尋課號／課名／授課老師…"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
              />
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={courseCatFilter}
                onChange={(e) => setCourseCatFilter(e.target.value)}
              >
                <option value="ALL">分類：全部</option>
                {courseCategories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={courseHallFilter}
                onChange={(e) => setCourseHallFilter(e.target.value)}
              >
                <option value="ALL">大廳狀態：全部</option>
                <option value="OPEN">🌐 大廳開放</option>
                <option value="CLOSED">🚫 大廳已關閉</option>
              </select>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={courseTrackFilter}
                onChange={(e) => setCourseTrackFilter(e.target.value)}
              >
                <option value="ALL">開放學籍：全部</option>
                {levels.map((lv) => (
                  <option key={lv.code} value={lv.code}>{lv.name_zh_tw} ({lv.code})</option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={courseVideoFilter}
                onChange={(e) => setCourseVideoFilter(e.target.value)}
              >
                <option value="ALL">影片狀態：全部</option>
                <option value="HAS_VIDEO">🎬 已有課程影片</option>
                <option value="NO_VIDEO">🎞️ 尚無影片（候補）</option>
              </select>
              <div className="flex-gap" style={{ marginLeft: 'auto', flexWrap: 'wrap' }}>
                <span className="text-muted mono" style={{ fontSize: 12.5 }}>
                  顯示 {filteredCourses.length} / {courses.length} 門
                </span>
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                  value={courseSortBy}
                  onChange={(e) => setCourseSortBy(e.target.value)}
                >
                  <option value="default">排序：預設順序</option>
                  <option value="code">排序：課程代碼</option>
                  <option value="title">排序：課程名稱</option>
                  <option value="credits">排序：學分數</option>
                  <option value="category">排序：課程分類</option>
                  <option value="instructor">排序：授課老師</option>
                  <option value="enrolled_count">排序：已修課人數</option>
                  <option value="lesson_count">排序：單元數</option>
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCourseSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                >
                  {courseSortDir === 'asc' ? '↑ 升冪' : '↓ 降冪'}
                </button>
                {(courseSearch || courseCatFilter !== 'ALL' || courseHallFilter !== 'ALL' || courseTrackFilter !== 'ALL' || courseVideoFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setCourseSearch('');
                      setCourseCatFilter('ALL');
                      setCourseHallFilter('ALL');
                      setCourseTrackFilter('ALL');
                      setCourseVideoFilter('ALL');
                    }}
                  >
                    ✕ 清除篩選
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredCourses.length === 0 ? (
            <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 32 }}>
              查無符合目前篩選條件的課程。
            </div>
          ) : filteredCourses.map((course) => {
            const lessons = courseDetailMap[course.id];
            const inHall = course.is_published !== false;
            return (
              <div
                key={course.id}
                className="card card-pad"
                style={inHall ? {} : { opacity: 0.86, borderStyle: 'dashed' }}
              >
                <div className="flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flex: '1 1 320px', minWidth: 0 }}>
                    <img
                      src={course.cover_image || '/covers/cover-1.svg'}
                      alt={pickField(course, 'title')}
                      style={{
                        width: 96,
                        height: 58,
                        objectFit: 'cover',
                        borderRadius: 8,
                        border: '1px solid var(--border-hairline)',
                        flexShrink: 0,
                        background: '#0d1624',
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="flex-gap" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
                        <span className="badge badge-navy mono">{course.code}</span>
                        <span className="badge badge-gold">{course.credits} 學分</span>
                        {course.category && <span className="badge badge-neutral">{course.category}</span>}
                        <span className={`badge ${inHall ? 'badge-emerald' : 'badge-crimson'}`}>
                          {inHall ? '🌐 大廳開放' : '🚫 大廳已關閉'}
                        </span>
                        {(course.allowed_level_codes || []).map((c) => (
                          <span key={c} className="badge badge-neutral">{TRACK_LABELS[c] || c}</span>
                        ))}
                        <span className={`badge ${course.allow_self_apply ? 'badge-emerald' : 'badge-crimson'}`}>
                          {course.allow_self_apply ? '開放大廳申請選課' : '僅限後台指派'}
                        </span>
                      </div>
                      <h4 style={{ fontFamily: 'var(--font-serif)', fontSize: 19, color: 'var(--navy)' }}>
                        {pickField(course, 'title')}
                      </h4>
                      <div className="text-muted" style={{ fontSize: 13, marginTop: 3 }}>
                        授課老師：<strong>{course.instructor_name}</strong> · {course.lesson_count} 單元 · 已修課 {course.enrolled_count || 0} 人
                        {course.pending_count > 0 ? ` · 待審核 ${course.pending_count} 人` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        setEditCourseModal({
                          id: course.id,
                          code: course.code || '',
                          title_zh_tw: course.title_zh_tw || '',
                          title_zh_cn: course.title_zh_cn || '',
                          title_en: course.title_en || '',
                          description_zh_tw: course.description_zh_tw || '',
                          description_zh_cn: course.description_zh_cn || '',
                          description_en: course.description_en || '',
                          credits: course.credits ?? 3,
                          category: course.category || '聖經研究',
                          instructor_name: course.instructor_name || '',
                          cover_image: course.cover_image || '/covers/cover-1.svg',
                          is_published: inHall,
                        })
                      }
                    >
                      ✏️ 編輯課程資訊
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${inHall ? 'btn-danger' : 'btn-emerald'}`}
                      onClick={() => handleToggleCourseInHall(course)}
                    >
                      {inHall ? '🚫 關閉大廳' : '✅ 開放大廳'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openAttendanceMatrix(course.id)}
                    >
                      🏫 面授點名表
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setAccessModal({
                          id: course.id,
                          code: course.code,
                          title_zh_tw: course.title_zh_tw,
                          allowed_level_codes: course.allowed_level_codes || ['AUD', 'BACH', 'MAST', 'DOC'],
                          allow_self_apply: Boolean(course.allow_self_apply),
                          category: course.category || '聖經研究',
                        })
                      }
                    >
                      <Lock size={14} /> 控制修課對象
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        const res = await apiFetch(`/api/courses/${course.id}/materials`);
                        setMaterialsModal({ course, materials: res.materials || [] });
                      }}
                    >
                      📚 講義與補充資料 ({course.material_count || 0})
                    </button>
                    {onPreviewCourse && (
                      <button type="button" className="btn btn-emerald btn-sm" onClick={() => onPreviewCourse(course.id)}>
                        <Eye size={14} /> 試看播放影片
                      </button>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadCourseLessons(course.id)}>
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
                      <Link2 size={14} /> {t('addLessonBtn')}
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
                            <span style={{ fontWeight: 600, fontSize: 14 }}>{idx + 1}. {pickField(l, 'title')}</span>
                            {l.hls?.ready ? (
                              <span className="badge badge-emerald mono" style={{ fontSize: 11.5 }}>
                                🔒 AES-128 HLS 已加密 ({l.hls.segmentCount} 段 · {displaySize(l.hls.totalBytes)})
                              </span>
                            ) : (
                              <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>尚未轉碼 HLS</span>
                            )}
                          </div>
                          <div className="mono text-muted" style={{ fontSize: 12, marginTop: 3 }}>
                            模式: <strong>{l.video_source_type}</strong> · 片長: {formatDuration(l.duration_seconds)}
                            {l.gdrive_file_id ? ` · Drive ID: ${l.gdrive_file_id}` : ''}
                          </div>
                        </div>
                        <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setBindDriveModal({ courseId: course.id, lesson: l, driveUrl: l.gdrive_file_id || '' })}
                          >
                            <Link2 size={13} /> 綁定 Drive
                          </button>
                          <HlsActionButton
                            ready={l.hls?.ready}
                            supported={Boolean(l.gdrive_file_id) || l.video_source_type === 'demo_local'}
                            busy={transcodingId === l.id}
                            disabled={transcodingId !== null}
                            onClick={() => handleTranscodeHls(course.id, l.id, l.hls?.ready, pickField(l, 'title'), l.hls?.totalBytes)}
                          />
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteLesson(course.id, l.id)}>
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

      {/* TAB 5: GRADING */}
      {activeTab === 'grading' && (
        <div className="card">
          <div className="card-pad flex-between" style={{ flexWrap: 'wrap', gap: 12, borderBottom: '1px solid var(--border-hairline)' }}>
            <div>
              <h3 style={{ fontSize: 17 }}>
                作業批改與自動學分審核佇列（顯示 {filteredSubmissions.length} / {submissions.length} 份）
              </h3>
              <p className="text-secondary" style={{ fontSize: 13 }}>
                批改評定「通過」時，系統會依該生學籍（旁聽／學士／碩士／博士）自動檢核並核發學分！
              </p>
            </div>
            <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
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

          {/* Filter & Sort Toolbar for /staff-cms/grading */}
          <div
            style={{
              padding: '12px 20px',
              borderBottom: '1px solid var(--border-hairline)',
              background: 'var(--bg-inset)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <input
              className="input"
              style={{ maxWidth: 230, padding: '6px 10px', fontSize: 13 }}
              placeholder="🔍 搜尋學生／學號／課程／作業…"
              value={gradeSearch}
              onChange={(e) => setGradeSearch(e.target.value)}
            />
            <select
              className="select"
              style={{ width: 'auto', maxWidth: 220, padding: '6px 10px', fontSize: 13 }}
              value={gradeCourseFilter}
              onChange={(e) => setGradeCourseFilter(e.target.value)}
            >
              <option value="ALL">課程：全部</option>
              {gradeCourseOptions.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.code} · {c.title}</option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
              value={gradeTrackFilter}
              onChange={(e) => setGradeTrackFilter(e.target.value)}
            >
              <option value="ALL">學籍：全部</option>
              {levels.map((lv) => (
                <option key={lv.code} value={lv.code}>{lv.name_zh_tw} ({lv.code})</option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
              value={gradeWatchFilter}
              onChange={(e) => setGradeWatchFilter(e.target.value)}
            >
              <option value="ALL">觀看進度：全部</option>
              <option value="MET">✓ 已達觀看門檻</option>
              <option value="UNMET">⏳ 尚未達觀看門檻</option>
            </select>
            <div className="flex-gap" style={{ marginLeft: 'auto', flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}
                value={gradeSortBy}
                onChange={(e) => setGradeSortBy(e.target.value)}
              >
                <option value="submitted_at">排序：繳交時間</option>
                <option value="student_name">排序：學生姓名</option>
                <option value="course_code">排序：課程代碼</option>
                <option value="watch_percent">排序：影片觀看 %</option>
                <option value="status">排序：批改狀態</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setGradeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              >
                {gradeSortDir === 'asc' ? '↑ 升冪' : '↓ 降冪'}
              </button>
              {(gradeSearch || gradeCourseFilter !== 'ALL' || gradeTrackFilter !== 'ALL' || gradeWatchFilter !== 'ALL') && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setGradeSearch('');
                    setGradeCourseFilter('ALL');
                    setGradeTrackFilter('ALL');
                    setGradeWatchFilter('ALL');
                  }}
                >
                  ✕ 清除篩選
                </button>
              )}
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(gradeSortBy, gradeSortDir, setGradeSortBy, setGradeSortDir, 'student_name')}>
                    學生 / 學籍{sortIndicator(gradeSortBy, gradeSortDir, 'student_name')}
                  </th>
                  <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(gradeSortBy, gradeSortDir, setGradeSortBy, setGradeSortDir, 'course_code')}>
                    課程{sortIndicator(gradeSortBy, gradeSortDir, 'course_code')}
                  </th>
                  <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(gradeSortBy, gradeSortDir, setGradeSortBy, setGradeSortDir, 'watch_percent')}>
                    影片觀看檢核{sortIndicator(gradeSortBy, gradeSortDir, 'watch_percent')}
                  </th>
                  <th>繳交內容</th>
                  <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(gradeSortBy, gradeSortDir, setGradeSortBy, setGradeSortDir, 'submitted_at')}>
                    繳交時間{sortIndicator(gradeSortBy, gradeSortDir, 'submitted_at')}
                  </th>
                  <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(gradeSortBy, gradeSortDir, setGradeSortBy, setGradeSortDir, 'status')}>
                    批改狀態{sortIndicator(gradeSortBy, gradeSortDir, 'status')}
                  </th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                      查無符合目前篩選條件的作業紀錄。
                    </td>
                  </tr>
                ) : filteredSubmissions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{sub.student_name}</div>
                      <div className="mono text-muted" style={{ fontSize: 12 }}>{sub.student_code} · {sub.level_name_zh_tw}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{sub.course_code}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>{sub.course_title_zh_tw}</div>
                    </td>
                    <td>
                      <span className={`badge mono ${sub.watch_requirement_met ? 'badge-emerald' : 'badge-gold'}`}>
                        {sub.student_watch_percent}% / {sub.required_watch_percent}%
                      </span>
                    </td>
                    <td style={{ maxWidth: 260, fontSize: 13 }}>
                      <div>{sub.content_text || '（附件繳交）'}</div>
                      <div className="flex-gap" style={{ marginTop: 4, flexWrap: 'wrap' }}>
                        {sub.file_name && (
                          <button type="button" onClick={() => openAttachment(sub, 'download')}
                            className="badge badge-neutral"
                            style={{ textDecoration: 'none', fontSize: 11.5 }}
                            title="下載學生附件"
                          >
                            📎 {sub.file_name}
                          </button>
                        )}
                        {sub.gdrive_web_url ? (
                          <a
                            href={sub.gdrive_web_url}
                            target="_blank"
                            rel="noreferrer"
                            className="badge badge-emerald"
                            style={{ textDecoration: 'none', fontSize: 11.5 }}
                            title="已自動備份至 Google 共用雲端硬碟"
                          >
                            ☁️ 雲端檢視
                          </a>
                        ) : overview?.driveStatus?.assignmentsFolderId ? (
                          <button
                            type="button"
                            className={`badge ${sub.gdrive_sync_status === 'FAILED' ? 'badge-crimson' : 'badge-neutral'}`}
                            style={{ border: 'none', cursor: 'pointer', fontSize: 11.5 }}
                            disabled={syncingSubId === sub.id}
                            title={sub.gdrive_sync_error || '點擊手動上傳此筆作業至 Google 共用雲端硬碟'}
                            onClick={() => handleSyncSubToDrive(sub.id)}
                          >
                            {syncingSubId === sub.id
                              ? '☁️ 上傳中…'
                              : sub.gdrive_sync_status === 'FAILED'
                              ? '⚠️ 雲端上傳失敗・重試'
                              : '☁️ 上傳雲端'}
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td className="mono text-muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {sub.submitted_at ? formatDateTimeInTz(sub.submitted_at, user?.timezone || 'Asia/Taipei', lang) : '—'}
                    </td>
                    <td>
                      <span className={`badge ${sub.status === 'APPROVED' ? 'badge-emerald' : sub.status === 'NEEDS_REVISION' ? 'badge-crimson' : 'badge-gold'}`}>
                        {t(`status_${sub.status}`)}
                      </span>
                    </td>
                    <td>
                      <div className="flex-gap" style={{ flexWrap: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setGradingTarget(sub);
                            setGradeForm({ score: null, feedback: sub.feedback || '' });
                          }}
                        >
                          {sub.status === 'SUBMITTED' ? '進入批改' : '重評'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          title="刪除此筆作業（需二次確認）"
                          onClick={() => setDeleteSubModal(sub)}
                        >
                          <Trash2 size={13} /> 刪除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: DRIVE & GLOBAL/CHINA GUIDE */}
      {activeTab === 'guide' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card card-pad">
            <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
              <div className="flex-gap">
                <Server size={20} color="var(--navy)" />
                <h3 style={{ fontSize: 18 }}>Google Drive API 私人檔案與免費 AES-128 HLS 設定</h3>
              </div>
              <span className={`badge ${overview?.driveStatus?.configured ? 'badge-emerald' : 'badge-gold'}`}>
                {overview?.driveStatus?.configured ? `Drive API 已連線` : '可貼上 Service Account JSON 啟用'}
              </span>
            </div>
            <form onSubmit={handleSaveDriveSa} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <textarea
                className="textarea mono"
                style={{ fontSize: 12.5 }}
                placeholder='{"type":"service_account","client_email":"...","private_key":"..."}'
                value={saJsonInput}
                onChange={(e) => setSaJsonInput(e.target.value)}
              />
              <div>
                <button type="submit" className="btn btn-primary btn-sm"><ShieldCheck size={15} /> 儲存 Service Account</button>
              </div>
            </form>
          </div>

          {/* Student Assignment Cloud Backup to Google Shared Drive */}
          <div className="card card-pad">
            <div className="flex-between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div className="flex-gap">
                <FileCheck2 size={20} color="var(--navy)" />
                <h3 style={{ fontSize: 18 }}>☁️ 學員作業自動上傳至 Google 共用雲端硬碟</h3>
              </div>
              <span className={`badge ${overview?.driveStatus?.assignmentsFolderId ? 'badge-emerald' : 'badge-neutral'}`}>
                {overview?.driveStatus?.assignmentsFolderId ? '✅ 已啟用雲端備份' : '尚未設定資料夾'}
              </span>
            </div>
            <p className="text-secondary" style={{ fontSize: 13.5, marginBottom: 12, lineHeight: 1.65 }}>
              設定後，學員每次繳交作業（附件檔或純文字心得）都會自動依 <code>/{'{學號}'} {'{姓名}'}/{'{課程編號}'}{'{課程名稱}'}/</code> 結構建立子資料夾，同步上傳備份至您的 <strong>Google 共用雲端硬碟</strong>（使用機構 100 TB 空間，完全免費且不佔 VPS 硬碟空間）。
              {overview?.driveStatus?.serviceAccountEmail && (
                <>
                  <br />
                  請先將服務帳號 <code className="mono">{overview.driveStatus.serviceAccountEmail}</code> 在該共用雲端硬碟的權限設為 <strong>「內容管理員」或「協作者」</strong>。
                </>
              )}
            </p>
            <form onSubmit={handleSaveAssignmentsFolder} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                <input
                  className="input mono"
                  style={{ flex: '1 1 320px', fontSize: 13 }}
                  placeholder="貼上 Google 共用雲端硬碟作業資料夾連結（https://drive.google.com/drive/folders/...）或留空停用"
                  value={assignFolderInput}
                  onChange={(e) => setAssignFolderInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingAssignFolder}>
                  {savingAssignFolder ? '驗證中…' : '💾 儲存並驗證上傳權限'}
                </button>
              </div>
              {assignFolderTest && (
                <div
                  className={assignFolderTest.canWrite ? 'alert-emerald' : 'alert-crimson'}
                  style={
                    assignFolderTest.canWrite
                      ? undefined
                      : { background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '10px 14px', borderRadius: 8, fontSize: 13 }
                  }
                >
                  {assignFolderTest.canWrite ? (
                    <>✅ 驗證成功！資料夾「<strong>{assignFolderTest.name}</strong>」具備寫入權限，學員繳交作業後將自動同步上傳。</>
                  ) : (
                    <>⚠️ {assignFolderTest.error || `可讀取資料夾「${assignFolderTest.name || ''}」，但目前服務帳號僅有檢視權限（無法寫入），請到共用雲端硬碟將權限改為「內容管理員」或「協作者」後重新驗證。`}</>
                  )}
                </div>
              )}
            </form>
          </div>

          <div className="card card-pad">
            <div className="flex-gap" style={{ marginBottom: 10 }}>
              <AlertTriangle size={18} color="var(--gold)" />
              <h3 style={{ fontSize: 17 }}>全球與中國大陸免翻牆部署要點</h3>
            </div>
            <p className="text-secondary" style={{ fontSize: 14 }}>
              透過本系統內建的 <code>FFmpeg AES-128 HLS</code> 加密快取，將主機部署於香港 CN2 GIA 節點即可同時服務台灣、北美、杜拜、英國、日本與中國大陸學員，詳細步驟見專案內 <code>docs/GLOBAL_CHINA_ARCHITECTURE.md</code>。
            </p>
          </div>
        </div>
      )}

      {/* MODAL: Edit Graduation Conditions for 旁聽生 / 學士生 / 碩士生 / 博士生 */}
      {editLevelModal && (
        <div className="modal-backdrop" onClick={() => setEditLevelModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>編輯畢業條件：{editLevelModal.name_zh_tw} ({editLevelModal.code})</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditLevelModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveLevelGrad} className="form-grid">
              <div className="form-field full">
                <label className="form-label">畢業所需學分數 *（滿足此學分數即達畢業條件，可隨時調整）</label>
                <input
                  className="input mono"
                  type="number"
                  step="0.5"
                  min="0"
                  value={editLevelModal.required_credits}
                  onChange={(e) => setEditLevelModal({ ...editLevelModal, required_credits: Number(e.target.value) })}
                />
              </div>
              <div className="form-field full" style={{ justifyContent: 'center', gap: 10 }}>
                <label className="flex-gap" style={{ cursor: 'pointer', fontSize: 13.5 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(editLevelModal.allow_credit_award)}
                    onChange={(e) => setEditLevelModal({ ...editLevelModal, allow_credit_award: e.target.checked })}
                  />
                  <span>修畢課程核發正式學分（旁聽生可關閉）</span>
                </label>
                <label className="flex-gap" style={{ cursor: 'pointer', fontSize: 13.5 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(editLevelModal.require_assignment_pass)}
                    onChange={(e) => setEditLevelModal({ ...editLevelModal, require_assignment_pass: e.target.checked })}
                  />
                  <span>規定須通過課程作業批改</span>
                </label>
              </div>
              <div className="form-field full">
                <label className="form-label">畢業／結業條件補充說明（將顯示於學生首頁與成績單）</label>
                <textarea
                  className="textarea"
                  value={editLevelModal.graduation_note || ''}
                  onChange={(e) => setEditLevelModal({ ...editLevelModal, graduation_note: e.target.value })}
                />
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditLevelModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">儲存畢業條件</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Course Access Control */}
      {accessModal && (
        <div className="modal-backdrop" onClick={() => setAccessModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>控制修課對象：{accessModal.code} · {accessModal.title_zh_tw}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAccessModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveAccess} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-field">
                <label className="form-label">允許於課程大廳申請修讀的學籍（未勾選者將顯示鎖定）</label>
                <div className="flex-gap" style={{ marginTop: 6 }}>
                  {levels.map((lv) => (
                    <label
                      key={lv.code}
                      style={{
                        padding: '8px 14px',
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        background: accessModal.allowed_level_codes.includes(lv.code) ? 'var(--navy-soft)' : '#fff',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={accessModal.allowed_level_codes.includes(lv.code)}
                        onChange={() =>
                          setAccessModal({
                            ...accessModal,
                            allowed_level_codes: toggleAllowedCode(accessModal.allowed_level_codes, lv.code),
                          })
                        }
                      />
                      <strong>{lv.name_zh_tw}</strong> ({lv.code})
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex-gap" style={{ cursor: 'pointer', fontSize: 14 }}>
                <input
                  type="checkbox"
                  checked={accessModal.allow_self_apply}
                  onChange={(e) => setAccessModal({ ...accessModal, allow_self_apply: e.target.checked })}
                />
                <span>開放學生於「課程大廳」自行申請選課（關閉則僅限後台直接指派）</span>
              </label>

              <div className="form-field">
                <label className="form-label">課程大廳分類標籤</label>
                <input
                  className="input"
                  value={accessModal.category}
                  onChange={(e) => setAccessModal({ ...accessModal, category: e.target.value })}
                />
              </div>

              <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAccessModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">儲存修課權限設定</button>
              </div>
            </form>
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
                <input className="input mono" disabled={studentModal.mode === 'edit'} value={studentModal.data.student_code || ''} onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, student_code: e.target.value } })} />
              </div>
              <div className="form-field">
                <label className="form-label">學生姓名 *</label>
                <input className="input" required value={studentModal.data.full_name || ''} onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, full_name: e.target.value } })} />
              </div>
              <div className="form-field">
                <label className="form-label">登入 Email *</label>
                <input className="input" type="email" required disabled={studentModal.mode === 'edit'} value={studentModal.data.email || ''} onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, email: e.target.value } })} />
              </div>
              {studentModal.mode==='create' && <div className="form-field">
                <label className="form-label">初始密碼 *</label>
                <input className="input" type="password" autoComplete="new-password" required
                  value={studentModal.data.password}
                  onChange={e=>setStudentModal({...studentModal,data:{...studentModal.data,password:e.target.value}})}/>
              </div>}
              <div className="form-field">
                <label className="form-label">學籍身分（旁聽生／學士生／碩士生／博士生）*</label>
                <select
                  className="select"
                  value={studentModal.data.academic_level_id || levels[0]?.id}
                  onChange={(e) => setStudentModal({ ...studentModal, data: { ...studentModal.data, academic_level_id: Number(e.target.value) } })}
                >
                  {levels.map((lv) => (
                    <option key={lv.id} value={lv.id}>
                      {lv.name_zh_tw} ({lv.code} · 畢業 {lv.required_credits} 學分)
                    </option>
                  ))}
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
                      data: { ...studentModal.data, country_code: e.target.value, timezone: region ? region.defaultTz : studentModal.data.timezone },
                    });
                  }}
                >
                  {GLOBAL_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>{r.flag} {r.name_zh_tw}</option>
                  ))}
                </select>
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setStudentModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Student Transcript */}
      {transcriptModal && (
        <div className="modal-backdrop" onClick={() => setTranscriptModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{transcriptModal.student.full_name} ({transcriptModal.student.student_code})</h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {transcriptModal.student.level_name_zh_tw} · 畢業學分 {transcriptModal.graduation?.earnedCredits}/{transcriptModal.graduation?.requiredCredits}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTranscriptModal(null)}><X size={18} /></button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>課程</th><th>修課權限</th><th>觀看 %</th><th>作業</th><th>學分</th></tr></thead>
                <tbody>
                  {transcriptModal.records.map((r) => (
                    <tr key={r.courseId}>
                      <td><strong>{r.code}</strong> · {r.title_zh_tw}</td>
                      <td><span className={`badge ${r.enrollmentStatus === 'ENROLLED' ? 'badge-emerald' : 'badge-neutral'}`}>{r.enrollmentStatus}</span></td>
                      <td className="mono">{r.courseWatchPercent}%</td>
                      <td>{t(`status_${r.assignmentStatus}`)}</td>
                      <td className="mono">{r.creditAwarded ? `+${r.creditsEarned}` : `0 / ${r.credits}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Create Course */}
      {courseModal && (
        <div className="modal-backdrop" onClick={() => setCourseModal(false)}>
          <div className="modal-panel" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>建立新課程</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCourseModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveCourse} className="form-grid">
              <div className="form-field">
                <label className="form-label">課程代碼 *</label>
                <input className="input mono" required placeholder="COR-201" value={newCourse.code} onChange={(e) => setNewCourse({ ...newCourse, code: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">課程分類</label>
                <input className="input" value={newCourse.category} onChange={(e) => setNewCourse({ ...newCourse, category: e.target.value })} />
              </div>
              <div className="form-field full">
                <label className="form-label">課程名稱 *</label>
                <input className="input" required value={newCourse.title_zh_tw} onChange={(e) => setNewCourse({ ...newCourse, title_zh_tw: e.target.value })} />
              </div>
              <div className="form-field full">
                <label className="form-label">授課老師</label>
                <input className="input" value={newCourse.instructor_name} onChange={(e) => setNewCourse({ ...newCourse, instructor_name: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">學分數</label>
                <input className="input" type="number" step="0.5" value={newCourse.credits} onChange={(e) => setNewCourse({ ...newCourse, credits: Number(e.target.value) })} />
              </div>
              <div className="form-field">
                <label className="form-label">影片觀看門檻 (%)</label>
                <input className="input" type="number" value={newCourse.required_watch_percent} onChange={(e) => setNewCourse({ ...newCourse, required_watch_percent: Number(e.target.value) })} />
              </div>
              <div className="form-field full">
                <label className="form-label">課程說明（文字提醒與說明事項・選填）</label>
                <textarea
                  className="textarea"
                  rows={3}
                  placeholder="例如：上課須知、課前預習提醒、實體面授或作業注意事項…"
                  value={newCourse.description_zh_tw}
                  onChange={(e) => setNewCourse({ ...newCourse, description_zh_tw: e.target.value })}
                />
              </div>
              <div className="form-field full">
                <label className="form-label">課程大廳封面圖片（選填）</label>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    flexWrap: 'wrap',
                    padding: 10,
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 10,
                  }}
                >
                  <img
                    src={newCourseCoverPreview || newCourse.cover_image || '/covers/cover-1.svg'}
                    alt="課程封面預覽"
                    style={{
                      width: 140,
                      height: 82,
                      objectFit: 'cover',
                      borderRadius: 8,
                      border: '1px solid var(--border-hairline)',
                      background: '#0d1624',
                    }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 180 }}>
                    <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                      <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                        <Upload size={14} />
                        選擇課程圖片
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            if (f.size > 5 * 1024 * 1024) {
                              alert('圖片檔案大小不可超過 5MB。');
                              return;
                            }
                            if (newCourseCoverPreview) URL.revokeObjectURL(newCourseCoverPreview);
                            setNewCourseCoverFile(f);
                            setNewCourseCoverPreview(URL.createObjectURL(f));
                          }}
                        />
                      </label>
                      {newCourseCoverFile && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            if (newCourseCoverPreview) URL.revokeObjectURL(newCourseCoverPreview);
                            setNewCourseCoverFile(null);
                            setNewCourseCoverPreview('');
                          }}
                        >
                          <RotateCcw size={13} /> 清除
                        </button>
                      )}
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      支援 JPG / PNG / WebP / GIF（建議 16:9 橫圖，最大 5MB）
                    </span>
                  </div>
                </div>
              </div>
              <div className="form-field full">
                <label className="form-label">開放修讀學籍</label>
                <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                  {levels.map((lv) => (
                    <label key={lv.code} className="flex-gap" style={{ cursor: 'pointer', fontSize: 13.5 }}>
                      <input
                        type="checkbox"
                        checked={newCourse.allowed_level_codes.includes(lv.code)}
                        onChange={() => setNewCourse({ ...newCourse, allowed_level_codes: toggleAllowedCode(newCourse.allowed_level_codes, lv.code) })}
                      />
                      {lv.name_zh_tw}
                    </label>
                  ))}
                </div>
              </div>
              <div className="form-field full">
                <div className="flex-between" style={{ marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>
                    👥 勾選初始上課學員（建立課程時同步開通修課權限）
                  </label>
                  <span className="badge badge-emerald mono">
                    已勾選 {(newCourse.initial_student_ids || []).length} / {students.length} 位
                  </span>
                </div>
                <div
                  style={{
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 10,
                    background: 'var(--bg-inset)',
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ flex: '1 1 160px', padding: '5px 9px', fontSize: 12.5 }}
                      placeholder="🔍 搜尋姓名／學號…"
                      value={newCourseStuSearch}
                      onChange={(e) => setNewCourseStuSearch(e.target.value)}
                    />
                    <select
                      className="select"
                      style={{ width: 'auto', padding: '5px 8px', fontSize: 12.5 }}
                      value={newCourseStuTrack}
                      onChange={(e) => setNewCourseStuTrack(e.target.value)}
                    >
                      <option value="ALL">全部學籍</option>
                      {levels.map((lv) => (
                        <option key={lv.code} value={lv.code}>{lv.name_zh_tw}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const visibleIds = newCourseFilteredStudents.map((s) => s.id);
                        setNewCourse((prev) => ({
                          ...prev,
                          initial_student_ids: [...new Set([...(prev.initial_student_ids || []), ...visibleIds])],
                        }));
                      }}
                    >
                      全選目前名單
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setNewCourse((prev) => ({ ...prev, initial_student_ids: [] }))}
                    >
                      清空已選
                    </button>
                  </div>
                  <div
                    style={{
                      maxHeight: 190,
                      overflowY: 'auto',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                      gap: 6,
                      paddingRight: 2,
                    }}
                  >
                    {newCourseFilteredStudents.length === 0 ? (
                      <div className="text-muted" style={{ fontSize: 12.5, padding: 10 }}>
                        查無符合條件的學員
                      </div>
                    ) : newCourseFilteredStudents.map((st) => {
                      const checked = (newCourse.initial_student_ids || []).includes(st.id);
                      const meta = getCountryMeta(st.country_code);
                      return (
                        <label
                          key={st.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '6px 9px',
                            borderRadius: 7,
                            border: `1px solid ${checked ? 'var(--navy)' : 'var(--border-hairline)'}`,
                            background: checked ? 'var(--navy-soft)' : '#fff',
                            cursor: 'pointer',
                            fontSize: 12.5,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleInitialStudent(st.id)}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {meta.flag} {st.full_name}
                            </div>
                            <div className="mono text-muted" style={{ fontSize: 11 }}>
                              {st.student_code} · {st.level_name_zh_tw || TRACK_LABELS[st.level_code] || st.level_code}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="form-field full">
                <label className="form-label">課程簡介</label>
                <textarea className="textarea" value={newCourse.description_zh_tw} onChange={(e) => setNewCourse({ ...newCourse, description_zh_tw: e.target.value })} />
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setCourseModal(false)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Add Lesson */}
      {lessonModal && (
        <div className="modal-backdrop" onClick={() => setLessonModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>新增單元・串接 Google Drive ({lessonModal.code})</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLessonModal(null)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveLesson} className="form-grid">
              <div className="form-field full">
                <label className="form-label">單元名稱 *</label>
                <input className="input" required value={newLesson.title_zh_tw} onChange={(e) => setNewLesson({ ...newLesson, title_zh_tw: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label">影片模式</label>
                <select className="select" value={newLesson.video_source_type} onChange={(e) => setNewLesson({ ...newLesson, video_source_type: e.target.value })}>
                  <option value="gdrive_api">Google Drive API（轉加密 HLS）</option>
                  <option value="gdrive_embed">Google Drive 嵌入</option>
                  <option value="demo_local">內建測試片</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">預估片長（秒）</label>
                <input className="input mono" type="number" value={newLesson.duration_seconds} onChange={(e) => setNewLesson({ ...newLesson, duration_seconds: Number(e.target.value) })} />
              </div>
              <div className="form-field full">
                <label className="form-label">Google Drive 連結或 File ID</label>
                <div className="flex-gap">
                  <input className="input mono" value={newLesson.gdrive_url} onChange={(e) => setNewLesson({ ...newLesson, gdrive_url: e.target.value })} />
                  <button type="button" className="btn btn-secondary" onClick={handleParseDrive}>{t('parseDriveBtn')}</button>
                </div>
                {driveParseResult && <div className="alert-emerald" style={{ marginTop: 8 }}>已解析：{driveParseResult.fileId}</div>}
              </div>
              <div className="form-field full flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setLessonModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">{t('saveBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Bind Drive */}
      {bindDriveModal && (
        <div className="modal-backdrop" onClick={() => setBindDriveModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>綁定 Google Drive：{bindDriveModal.lesson.title_zh_tw}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBindDriveModal(null)}><X size={18} /></button>
            </div>
            <form onSubmit={handleBindDriveSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input className="input mono" required placeholder="https://drive.google.com/file/d/..." value={bindDriveModal.driveUrl} onChange={(e) => setBindDriveModal({ ...bindDriveModal, driveUrl: e.target.value })} />
              <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setBindDriveModal(null)}>{t('cancelBtn')}</button>
                <button type="submit" className="btn btn-primary">儲存</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Warning & Confirmation for Deleting an Assignment Submission */}
      {deleteSubModal && (
        <div className="modal-backdrop" onClick={() => !deletingSub && setDeleteSubModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={20} color="#b91c1c" /> 警告：確定刪除此筆作業？
              </h3>
              <button type="button" className="btn btn-ghost btn-sm" disabled={deletingSub} onClick={() => setDeleteSubModal(null)}>
                <X size={18} />
              </button>
            </div>
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                borderRadius: 10,
                padding: '12px 14px',
                fontSize: 13.5,
                lineHeight: 1.65,
                marginBottom: 14,
              }}
            >
              <strong>⚠️ 此動作無法復原！</strong>
              <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                <li>將永久刪除該筆作業繳交紀錄與已上傳附件（若已同步至 Google 雲端亦將移至垃圾桶）。</li>
                <li>若該筆作業原本已批改通過並核發本課程學分，刪除後系統將<strong>重新檢核該生此課學分</strong>。</li>
              </ul>
            </div>
            <div style={{ padding: 12, background: 'var(--bg-inset)', borderRadius: 8, fontSize: 13.5, marginBottom: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div><strong>學員：</strong>{deleteSubModal.student_name} <span className="mono text-muted">({deleteSubModal.student_code})</span></div>
              <div><strong>課程：</strong><span className="mono">{deleteSubModal.course_code}</span> · {deleteSubModal.course_title_zh_tw}</div>
              <div>
                <strong>目前狀態：</strong>
                <span className={`badge ${deleteSubModal.status === 'APPROVED' ? 'badge-emerald' : deleteSubModal.status === 'NEEDS_REVISION' ? 'badge-crimson' : 'badge-gold'}`}>
                  {t(`status_${deleteSubModal.status}`)}
                </span>
              </div>
              {deleteSubModal.file_name && <div><strong>附件檔案：</strong>📎 {deleteSubModal.file_name}</div>}
              {deleteSubModal.content_text && (
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', maxHeight: 72, overflow: 'hidden' }}>
                  <strong>作業摘要：</strong>{deleteSubModal.content_text}
                </div>
              )}
            </div>
            <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" disabled={deletingSub} onClick={() => setDeleteSubModal(null)}>
                取消
              </button>
              <button type="button" className="btn btn-danger" disabled={deletingSub} onClick={handleConfirmDeleteSubmission}>
                <Trash2 size={14} /> {deletingSub ? '刪除中…' : '確認永久刪除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Grade Assignment (Pass / Reject Only) */}
      {gradingTarget && (
        <div className="modal-backdrop" onClick={() => setGradingTarget(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>作業批改（通過 / 退回）：{gradingTarget.student_name} ({gradingTarget.course_code})</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGradingTarget(null)}><X size={18} /></button>
            </div>
            <div style={{ padding: 12, background: 'var(--bg-inset)', borderRadius: 8, marginBottom: 14, whiteSpace: 'pre-wrap' }}>
              {gradingTarget.content_text || '（無文字作答）'}
            </div>
            <div className="form-grid" style={{ marginBottom: 16 }}>
              <div className="form-field full">
                <label className="form-label">教師評語／回饋</label>
                <textarea
                  className="textarea"
                  placeholder="請輸入給學生的鼓勵或修改建議（不需打分數，直接點選「通過」或「退回」即可）"
                  value={gradeForm.feedback}
                  onChange={(e) => setGradeForm({ ...gradeForm, feedback: e.target.value })}
                />
              </div>
            </div>
            <div className="flex-between">
              <button type="button" className="btn btn-danger" onClick={() => handleGradeSubmit('NEEDS_REVISION')}>↩️ 退回補交</button>
              <button type="button" className="btn btn-emerald" onClick={() => handleGradeSubmit('APPROVED')}><CheckCircle2 size={16} /> 批改通過</button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: Individual Student Credits, Master's Bachelor-Course Comparison/Exclusion & Editable Course Roster */}
      {studentRosterModal && (() => {
        const isMaster = studentRosterModal.student.level_code === 'MAST';
        const bachItems = studentRosterModal.items.filter((it) => it.bachelor_completed);
        const enrolledItems = studentRosterModal.items.filter((it) => it.enrolled && !it.bachelor_completed);
        const overlapItems = studentRosterModal.items.filter((it) => it.bachelor_completed && it.enrolled);

        return (
          <div className="modal-backdrop" onClick={() => setStudentRosterModal(null)}>
            <div className="modal-panel" style={{ maxWidth: 900 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <h3>📋 個別學分設定與選課列表調整：{studentRosterModal.student.full_name}</h3>
                  <div className="text-muted" style={{ fontSize: 13 }}>
                    {studentRosterModal.student.student_code} · {studentRosterModal.student.level_name_zh_tw}（學籍預設畢業學分：{studentRosterModal.student.level_required_credits}）
                  </div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStudentRosterModal(null)}>
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveStudentRoster} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {/* Part 1: Personal Credits Override & Transfer/Adjustment Credits */}
                <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)' }}>
                  <h4 style={{ fontSize: 14.5, color: 'var(--navy)', marginBottom: 10 }}>一、個別學生學分數設定</h4>
                  <div className="form-grid">
                    <div className="form-field">
                      <label className="form-label">個人畢業學分門檻（留空依學籍預設 {studentRosterModal.student.level_required_credits}）</label>
                      <input
                        className="input mono"
                        type="number"
                        step="0.5"
                        min="0"
                        placeholder={`預設 ${studentRosterModal.student.level_required_credits}`}
                        value={studentRosterModal.custom_required_credits}
                        onChange={(e) => setStudentRosterModal({ ...studentRosterModal, custom_required_credits: e.target.value })}
                      />
                    </div>
                    <div className="form-field">
                      <label className="form-label">額外抵免／調整學分數（可輸入正負數，如 +6）</label>
                      <input
                        className="input mono"
                        type="number"
                        step="0.5"
                        value={studentRosterModal.credit_adjustment}
                        onChange={(e) => setStudentRosterModal({ ...studentRosterModal, credit_adjustment: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-field full">
                      <label className="form-label">學分抵免／個別調整說明</label>
                      <input
                        className="input"
                        placeholder="例如：先修神學院課程抵免 6 學分、海外裝備認證"
                        value={studentRosterModal.credit_adjustment_note}
                        onChange={(e) => setStudentRosterModal({ ...studentRosterModal, credit_adjustment_note: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Part 1.5: Master's Bachelor-Completed Course Comparison & Exclusion */}
                {isMaster && (
                  <div style={{ padding: 14, borderRadius: 10, background: '#fffaf0', border: '1px solid #f0d7a3' }}>
                    <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
                      <h4 style={{ fontSize: 14.5, color: 'var(--navy)' }}>
                        🎓 碩士生專屬：學士已修過課程比對與排除
                      </h4>
                      <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                        <span className="badge badge-gold mono">學士已修排除：{bachItems.length} 門</span>
                        <span className="badge badge-navy mono">碩士修課中：{enrolledItems.length} 門</span>
                        {overlapItems.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => {
                              const next = studentRosterModal.items.map((it) =>
                                it.bachelor_completed ? { ...it, enrolled: false } : it
                              );
                              setStudentRosterModal({ ...studentRosterModal, items: next });
                            }}
                          >
                            ⚡ 排除 {overlapItems.length} 門重複選課
                          </button>
                        )}
                      </div>
                    </div>
                    <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.6 }}>
                      在下方課表勾選該碩士生於<strong>學士階段已修過的課程</strong>後，系統將自動比對並排除重複修課：該生無法於課程大廳重複加選，教務配課與批量指派亦會自動跳過。
                    </p>
                    {bachItems.length > 0 && (
                      <div className="flex-gap" style={{ flexWrap: 'wrap', marginTop: 10 }}>
                        {bachItems.map((b) => (
                          <span key={b.courseId} className="badge badge-gold" style={{ fontSize: 11.5 }}>
                            ✓ {b.code} {b.title_zh_tw}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Part 2: Full Editable Course List for this Student */}
                <div>
                  <h4 style={{ fontSize: 14.5, color: 'var(--navy)', marginBottom: 8 }}>
                    {isMaster ? '二、選課列表、學士已修排除與單科個別學分' : '二、選課列表調整與單科個別學分'}
                  </h4>
                  <div className="table-wrap" style={{ border: '1px solid var(--border-hairline)', borderRadius: 8 }}>
                    <table className="table">
                      <thead>
                        <tr>
                          <th style={{ width: 64 }}>修課</th>
                          {isMaster && <th style={{ width: 108 }}>學士已修排除</th>}
                          <th>課程</th>
                          <th style={{ width: 130 }}>該生個別學分</th>
                          <th style={{ width: 125 }}>修課模式</th>
                          <th>目前進度 / 實體</th>
                        </tr>
                      </thead>
                      <tbody>
                        {studentRosterModal.items.map((item, idx) => (
                          <tr
                            key={item.courseId}
                            style={item.bachelor_completed ? { background: '#fffcf2', opacity: 0.85 } : undefined}
                          >
                            <td>
                              <input
                                type="checkbox"
                                checked={Boolean(item.enrolled) && !item.bachelor_completed}
                                disabled={Boolean(item.bachelor_completed)}
                                onChange={(e) => {
                                  const next = [...studentRosterModal.items];
                                  next[idx] = { ...next[idx], enrolled: e.target.checked };
                                  setStudentRosterModal({ ...studentRosterModal, items: next });
                                }}
                              />
                            </td>
                            {isMaster && (
                              <td>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(item.bachelor_completed)}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      const next = [...studentRosterModal.items];
                                      next[idx] = {
                                        ...next[idx],
                                        bachelor_completed: checked,
                                        enrolled: checked ? false : next[idx].enrolled,
                                      };
                                      setStudentRosterModal({ ...studentRosterModal, items: next });
                                    }}
                                  />
                                  <span>{item.bachelor_completed ? '已排除' : '標記'}</span>
                                </label>
                              </td>
                            )}
                            <td>
                              <div style={{ fontWeight: 600 }}>
                                {item.code} · {item.title_zh_tw}
                                {item.bachelor_completed && (
                                  <span className="badge badge-gold" style={{ marginLeft: 6, fontSize: 10.5 }}>
                                    🎓 學士已修・排除
                                  </span>
                                )}
                              </div>
                              <div className="text-muted mono" style={{ fontSize: 11.5 }}>預設 {item.default_credits} 學分</div>
                            </td>
                            <td>
                              <input
                                className="input mono"
                                style={{ padding: '5px 8px', fontSize: 13 }}
                                type="number"
                                step="0.5"
                                min="0"
                                disabled={!item.enrolled || Boolean(item.bachelor_completed)}
                                placeholder={`預設 ${item.default_credits}`}
                                value={item.custom_credits}
                                onChange={(e) => {
                                  const next = [...studentRosterModal.items];
                                  next[idx] = { ...next[idx], custom_credits: e.target.value };
                                  setStudentRosterModal({ ...studentRosterModal, items: next });
                                }}
                              />
                            </td>
                            <td>
                              <select
                                className="select"
                                style={{ padding: '5px 8px', fontSize: 12.5 }}
                                disabled={!item.enrolled || Boolean(item.bachelor_completed)}
                                value={item.study_mode}
                                onChange={(e) => {
                                  const next = [...studentRosterModal.items];
                                  next[idx] = { ...next[idx], study_mode: e.target.value };
                                  setStudentRosterModal({ ...studentRosterModal, items: next });
                                }}
                              >
                                <option value="online">線上上課</option>
                                <option value="in_person">實體面授</option>
                                <option value="live">直播</option>
                                <option value="hybrid">線上+實體</option>
                              </select>
                            </td>
                            <td className="mono" style={{ fontSize: 12 }}>
                              {item.bachelor_completed ? (
                                <span className="text-muted">學士已修（不重複修讀）</span>
                              ) : (
                                <>
                                  {item.watch_percent}%
                                  {item.live_lessons > 0 && <span className="badge badge-navy">直播 {item.live_lessons}/{item.total_lessons} 堂</span>}
                                  {item.in_person_lessons > 0 && (
                                    <span className="badge badge-emerald" style={{ marginLeft: 6, fontSize: 11 }}>
                                      🏫 實體 {item.in_person_lessons}/{item.total_lessons} 堂
                                    </span>
                                  )}
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setStudentRosterModal(null)}>
                    {t('cancelBtn')}
                  </button>
                  <button type="submit" className="btn btn-primary">
                    儲存個別學分與選課列表
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: Per-Lesson In-Person Attendance Checkbox Matrix */}
      {attendanceModal && (
        <div className="modal-backdrop" onClick={() => setAttendanceModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 940 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>🏫 面授點名表：{attendanceModal.course.code} · {attendanceModal.course.title_zh_tw}</h3>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  實體與直播均算該堂出席 100%。全堂實體可獲雙倍學分，混合或直播按原學分計。仍須符合修課及作業條件。選擇「線上」會恢復原觀看進度並重算學分。
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAttendanceModal(null)}>
                <X size={18} />
              </button>
            </div>

            {attendanceModal.rows.length === 0 ? (
              <div className="notice-box">目前本課程尚無已核准修課的學生。</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>修課學生</th>
                      {attendanceModal.lessons.map((l, idx) => (
                        <th key={l.id} style={{ textAlign: 'center', minWidth: 115 }}>
                          <div>第 {idx + 1} 堂</div>
                          <div style={{ fontSize: 10.5, fontWeight: 400, textTransform: 'none', maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {l.title_zh_tw}
                          </div>
                        </th>
                      ))}
                      <th style={{ textAlign: 'center' }}>整門課</th>
                      <th>課程總進度 / 學分</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceModal.rows.map((st) => {
                      return (
                        <tr key={st.id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{st.full_name}</div>
                            <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                              {st.student_code} · {st.level_name_zh_tw}
                            </div>
                          </td>
                          {attendanceModal.lessons.map((l) => {
                            const cell = st.byLesson?.[l.id] || {};
                            return (
                              <td key={l.id} style={{ textAlign: 'center' }}>
                                <select className="input" style={{minWidth:105, color:cell.inPersonAttended?'#056048':cell.liveAttended?'#603c98':'var(--ink-primary)'}}
                                  aria-label={st.full_name+' 第 '+l.sort_order+' 堂出席方式'} disabled={savingAttendance}
                                  value={cell.inPersonAttended?'in_person':cell.liveAttended?'live':'online'}
                                  onChange={e=>saveAttendance(st.id,l.id,e.target.value,attendanceModal.course.id)}>
                                  <option value="online">線上</option>
                                  <option value="in_person">實體</option>
                                  <option value="live">直播</option>
                                </select>
                                <small className="mono">{cell.lessonPct || 0}%</small>
                              </td>
                            );
                          })}
                          <td>
                            <select aria-label={st.full_name+' 整門課點名'} className="input" style={{minWidth:112}}
                              value="" disabled={savingAttendance || !attendanceModal.lessons.length}
                              onChange={e=>saveAttendance(st.id,null,e.target.value,attendanceModal.course.id,true)}>
                              <option value="" disabled>批次設定</option>
                              <option value="in_person">全堂實體</option>
                              <option value="live">全堂直播</option>
                              <option value="online">全改線上</option>
                            </select>
                            {st.creditMultiplier===2 && st.creditsPossible>0 && <small>全實體 ×2</small>}
                          </td>
                          <td>
                            <div className="flex-gap">
                              <span className={`badge mono ${st.watchRequirementMet ? 'badge-emerald' : 'badge-gold'}`}>
                                {st.courseWatchPercent}%
                              </span>
                              {st.creditAwarded && (
                                <span className="badge badge-emerald mono">+{st.creditsEarned}學分</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Lecture Handouts & Supplementary Materials */}
      {materialsModal && (
        <div className="modal-backdrop" onClick={() => setMaterialsModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>📚 講義下載與補充資料：{materialsModal.course.code} · {pickField(materialsModal.course, 'title')}</h3>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  學員進入課堂教室後，可於影片與精讀教材下方直接下載講義或開啟補充資料連結。
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMaterialsModal(null)}>
                <X size={18} />
              </button>
            </div>
            <CourseMaterialsPanel
              courseId={materialsModal.course.id}
              materials={materialsModal.materials}
              canManage
              compact
              onChanged={async () => {
                const res = await apiFetch(`/api/courses/${materialsModal.course.id}/materials`);
                setMaterialsModal((prev) => (prev ? { ...prev, materials: res.materials || [] } : null));
                await refreshAll();
              }}
            />
          </div>
        </div>
      )}

      {/* MODAL: Edit Course Info (Name, Code, Credits, Category, Instructor, Hall Visibility) */}
      {editCourseModal && (
        <div className="modal-backdrop" onClick={() => setEditCourseModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>✏️ 編輯課程資訊</h3>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  修改課程名稱、課程編號、學分、課程分類、老師名稱與大廳開放狀態
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditCourseModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveCourseEdit} className="form-grid" style={{ gap: 12 }}>
              <div className="form-field">
                <label className="form-label">課程編號 *</label>
                <input
                  className="input mono"
                  required
                  value={editCourseModal.code}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, code: e.target.value })}
                  placeholder="例如：COR-101"
                />
              </div>
              <div className="form-field">
                <label className="form-label">學分數 *</label>
                <input
                  className="input mono"
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={editCourseModal.credits}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, credits: e.target.value })}
                />
              </div>
              <div className="form-field full">
                <label className="form-label">課程名稱（繁體中文）*</label>
                <input
                  className="input"
                  required
                  value={editCourseModal.title_zh_tw}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, title_zh_tw: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">課程名稱（簡體中文・選填）</label>
                <input
                  className="input"
                  value={editCourseModal.title_zh_cn}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, title_zh_cn: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">課程名稱（英文・選填）</label>
                <input
                  className="input"
                  value={editCourseModal.title_en}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, title_en: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">課程分類 *</label>
                <input
                  className="input"
                  list="nmbc-admin-categories"
                  required
                  value={editCourseModal.category}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, category: e.target.value })}
                  placeholder="例如：聖經研究"
                />
                <datalist id="nmbc-admin-categories">
                  {Array.from(
                    new Set([
                      '聖經研究',
                      '聖靈與恩賜',
                      '門徒建造',
                      '國度治理',
                      '神學研究',
                      '實踐神學',
                      '牧會宣教',
                      '實習實踐',
                      ...courses.map((c) => c.category).filter(Boolean),
                    ])
                  ).map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>
              <div className="form-field">
                <label className="form-label">授課老師名稱 *</label>
                <input
                  className="input"
                  required
                  value={editCourseModal.instructor_name}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, instructor_name: e.target.value })}
                  placeholder="例如：朱植森院長 / 鍾采靈院長"
                />
              </div>
              <div className="form-field full">
                <label className="form-label">課程說明（文字提醒與說明事項・繁體中文）</label>
                <textarea
                  className="textarea"
                  rows={3}
                  placeholder="輸入給學員的課程簡介、上課提醒或注意事項（留空則不顯示）…"
                  value={editCourseModal.description_zh_tw}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, description_zh_tw: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">課程說明（簡體中文・選填）</label>
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="留空將自動沿用繁體中文說明"
                  value={editCourseModal.description_zh_cn}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, description_zh_cn: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">課程說明（英文・選填）</label>
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="Optional English course notes"
                  value={editCourseModal.description_en}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, description_en: e.target.value })}
                />
              </div>
              <div className="form-field full">
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ImageIcon size={14} /> 課程大廳封面圖片
                </label>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    flexWrap: 'wrap',
                    padding: 12,
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 10,
                  }}
                >
                  <img
                    src={editCourseModal.cover_image || '/covers/cover-1.svg'}
                    alt={editCourseModal.title_zh_tw || '課程封面'}
                    style={{
                      width: 160,
                      height: 94,
                      objectFit: 'cover',
                      borderRadius: 8,
                      border: '1px solid var(--border-hairline)',
                      background: '#0d1624',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 200 }}>
                    <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                      <label
                        className={`btn btn-primary btn-sm ${uploadingCourseCover ? 'disabled' : ''}`}
                        style={{ cursor: uploadingCourseCover ? 'wait' : 'pointer' }}
                      >
                        <Upload size={14} />
                        {uploadingCourseCover ? '上傳中…' : '上傳課程圖片'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          disabled={uploadingCourseCover}
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) handleUploadCourseCover(editCourseModal.id, f);
                          }}
                        />
                      </label>
                      {String(editCourseModal.cover_image || '').startsWith('/api/courses/covers/') && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={uploadingCourseCover}
                          onClick={() => handleResetCourseCover(editCourseModal.id)}
                        >
                          <RotateCcw size={13} /> 恢復預設圖片
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                      支援 JPG、PNG、WebP、GIF（建議 16:9 橫式圖片，檔案上限 5MB）。上傳後將即時套用至課程大廳。
                    </div>
                  </div>
                </div>
              </div>
              <label
                className="form-field full flex-gap"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  cursor: 'pointer',
                  padding: '10px 12px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 8,
                  fontSize: 13.5,
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(editCourseModal.is_published)}
                  onChange={(e) => setEditCourseModal({ ...editCourseModal, is_published: e.target.checked })}
                />
                <span>
                  <strong>🌐 於課程大廳（/course-hall）開放顯示此課程</strong>（取消勾選則從課程大廳隱藏）
                </span>
              </label>
              <div
                className="form-field full flex-gap"
                style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 }}
              >
                <button type="button" className="btn btn-secondary" onClick={() => setEditCourseModal(null)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  💾 儲存課程資訊
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
