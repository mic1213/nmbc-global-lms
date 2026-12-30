import React, { Suspense, lazy, useEffect, useState } from 'react';
import { I18nProvider, useI18n } from './i18n/translations.js';
import { apiFetch, getStoredToken, setStoredToken } from './utils/api.js';
import { applyLayoutMode, getSavedLayoutMode } from './utils/layoutMode.js';
import Navbar from './components/Navbar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import LearningHome from './pages/LearningHome.jsx';
import StudentDashboard from './pages/StudentDashboard.jsx';
import CourseHall from './pages/CourseHall.jsx';

const CourseRoom = lazy(() => import('./pages/CourseRoom.jsx'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'));
const TeacherDashboard = lazy(() => import('./pages/TeacherDashboard.jsx'));

const ADMIN_TAB_SLUGS = {
  overview: 'overview',
  students: 'students',
  enrollments: 'enrollments',
  courses: 'courses',
  grading: 'grading',
  login_settings: 'login-settings',
  email_settings: 'email-settings',
  guide: 'drive-settings',
};

const SLUG_TO_ADMIN_TAB = {
  overview: 'overview',
  students: 'students',
  enrollments: 'enrollments',
  courses: 'courses',
  grading: 'grading',
  'login-settings': 'login_settings',
  'email-settings': 'email_settings',
  'drive-settings': 'guide',
};

const ADMIN_TAB_TITLES = {
  overview: '教務總覽',
  students: '學籍與畢業條件',
  enrollments: '選課審核與名單',
  courses: '課程權限與 Drive 影片',
  grading: '作業批改',
  login_settings: '登入與帳號設定',
  email_settings: '官方郵件通知',
  guide: 'Google Drive 串接設定',
};

function isStaffPath(p) {
  return p === '/staff-cms' || p.startsWith('/staff-cms/');
}

function parseStudentPath(p) {
  if (p === '/') {
    return { view: 'home', courseId: null, canonical: '/' };
  }
  if (p === '/course-hall' || p === '/course-hall/') {
    return { view: 'hall', courseId: null, canonical: '/course-hall' };
  }
  if (p === '/info' || p === '/info/') {
    return { view: 'transcript', courseId: null, canonical: '/info' };
  }
  const courseMatch = p.match(/^\/myclass\/(\d+)\/?$/);
  if (courseMatch) {
    const cid = Number(courseMatch[1]);
    return { view: 'course', courseId: cid, canonical: `/myclass/${cid}` };
  }
  if (p === '/myclass' || p === '/myclass/') {
    return { view: 'dashboard', courseId: null, canonical: '/myclass' };
  }
  return null;
}

function parseStaffPath(p, role) {
  if (role === 'teacher') {
    return { view: 'teacher', adminTab: 'overview', courseId: null, canonical: '/staff-cms/teacher' };
  }
  const previewMatch = p.match(/^\/staff-cms\/(?:course|courses)\/(\d+)\/?$/);
  if (previewMatch) {
    const cid = Number(previewMatch[1]);
    return { view: 'course', adminTab: 'courses', courseId: cid, canonical: `/staff-cms/courses/${cid}` };
  }
  if (p === '/staff-cms/teacher' || p === '/staff-cms/teacher/') {
    return { view: 'teacher', adminTab: 'overview', courseId: null, canonical: '/staff-cms/teacher' };
  }
  const sub = p.startsWith('/staff-cms/') ? p.slice('/staff-cms/'.length).replace(/\/+$/, '') : '';
  const tab = SLUG_TO_ADMIN_TAB[sub] || 'overview';
  const slug = ADMIN_TAB_SLUGS[tab] || 'overview';
  return { view: 'admin', adminTab: tab, courseId: null, canonical: `/staff-cms/${slug}` };
}

function pathForView(nextView, role, adminTab = 'overview') {
  if (role === 'teacher') return '/staff-cms/teacher';
  if (role === 'admin') {
    if (nextView === 'teacher') return '/staff-cms/teacher';
    const slug = ADMIN_TAB_SLUGS[adminTab] || 'overview';
    return `/staff-cms/${slug}`;
  }
  if (nextView === 'home') return '/';
  if (nextView === 'hall') return '/course-hall';
  if (nextView === 'transcript') return '/info';
  return '/myclass';
}

function AppShell() {
  const { lang, setLang, t } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('home');
  const [adminTab, setAdminTab] = useState('overview');
  const [entryLesson, setEntryLesson] = useState(null);
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [postLoginStudentPath, setPostLoginStudentPath] = useState(() => {
    const p = window.location.pathname || '/';
    if (p === '/course-hall' || p === '/info' || p === '/myclass' || /^\/myclass\/\d+\/?$/.test(p)) {
      return p;
    }
    return '/';
  });
  const [postLoginStaffPath, setPostLoginStaffPath] = useState(() => {
    const p = window.location.pathname || '/';
    return p.startsWith('/staff-cms/') ? p : '';
  });

  useEffect(() => {
    applyLayoutMode(getSavedLayoutMode());
  }, []);

  const navigatePath = (nextPath, { replace = false } = {}) => {
    if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
    setPathname(nextPath);
  };

  const syncViewFromPath = (targetPath, activeUser) => {
    if (!activeUser) return;
    if (activeUser.role === 'admin' || activeUser.role === 'teacher') {
      const parsed = parseStaffPath(targetPath, activeUser.role);
      setView(parsed.view);
      setAdminTab(parsed.adminTab);
      setSelectedCourseId(parsed.courseId);
      if (targetPath !== parsed.canonical) {
        navigatePath(parsed.canonical, { replace: true });
      }
      return;
    }
    const parsed = parseStudentPath(targetPath);
    if (parsed) {
      setView(parsed.view);
      setSelectedCourseId(parsed.courseId);
      if (targetPath !== parsed.canonical) {
        navigatePath(parsed.canonical, { replace: true });
      }
    } else {
      setView('home');
      setSelectedCourseId(null);
      navigatePath('/', { replace: true });
    }
  };

  useEffect(() => {
    const onPopState = () => {
      const next = window.location.pathname || '/';
      setPathname(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onSessionReplaced = (e) => {
      const wasStaff = isStaffPath(window.location.pathname);
      setUser(null);
      setSelectedCourseId(null);
      setView('home');
      setSessionNotice(e.detail || '您的帳號已在另一台裝置登入，本裝置已自動登出。');
      navigatePath(wasStaff ? '/staff-cms' : '/login', { replace: true });
    };
    window.addEventListener('lms:session-replaced', onSessionReplaced);
    return () => window.removeEventListener('lms:session-replaced', onSessionReplaced);
  }, []);

  const currentPortal = isStaffPath(pathname) ? 'staff' : 'student';

  useEffect(() => {
    let cancelled = false;
    const token = getStoredToken(currentPortal);
    if (!token) {
      setUser(null);
      setBooting(false);
      return;
    }
    setBooting(true);
    apiFetch('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        const u = res.user;
        const isStaffUser = u?.role === 'admin' || u?.role === 'teacher';
        if ((currentPortal === 'staff' && !isStaffUser) || (currentPortal === 'student' && isStaffUser)) {
          setStoredToken('', currentPortal);
          setUser(null);
          return;
        }
        setUser(u);
        if (u?.preferred_lang) setLang(u.preferred_lang);
        syncViewFromPath(window.location.pathname || '/', u);
      })
      .catch(() => {
        if (cancelled) return;
        setStoredToken('', currentPortal);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentPortal]);

  // Keep view & page title synchronized with pathname and language
  useEffect(() => {
    if (booting) return;
    const brandName = t('brand');
    if (!user) {
      if (isStaffPath(pathname)) {
        if (pathname.startsWith('/staff-cms/')) {
          setPostLoginStaffPath(pathname);
          navigatePath('/staff-cms', { replace: true });
        }
        document.title = `${lbl('教務與教師入口', '教务与教师入口', 'Faculty & Staff Sign In')} | ${brandName}`;
      } else {
        if (pathname === '/course-hall' || pathname === '/info' || pathname === '/myclass' || /^\/myclass\/\d+\/?$/.test(pathname)) {
          setPostLoginStudentPath(pathname);
        }
        document.title = `${lbl('學員登入', '学员登录', 'Student Sign In')} | ${brandName}`;
        if (pathname !== '/login') {
          navigatePath('/login', { replace: true });
        }
      }
      return;
    }

    syncViewFromPath(pathname, user);
    if (user.role === 'teacher' || (user.role === 'admin' && pathname === '/staff-cms/teacher')) {
      document.title = `${lbl('教師批改系統', '教师批改系统', 'Teacher Grading')} | ${brandName}`;
    } else if (user.role === 'admin') {
      const parsed = parseStaffPath(pathname, 'admin');
      const label = parsed.view === 'course' ? lbl('試看課程教室', '试看课程教室', 'Course Preview') : (ADMIN_TAB_TITLES[parsed.adminTab] || t('adminPortal'));
      document.title = `${label} | ${brandName}`;
    } else if (pathname === '/course-hall') {
      document.title = `${lbl('課程大廳', '课程大厅', 'Course Hall')} | ${brandName}`;
    } else if (pathname === '/info') {
      document.title = `${t('transcript')} | ${brandName}`;
    } else if (pathname === '/') {
      document.title = `${lbl('學習首頁', '学习首页', 'Learning Home')} | ${brandName}`;
    } else {
      document.title = `${t('myCourses')} | ${brandName}`;
    }
  }, [booting, user, pathname, lang]);

  const handleLoginSuccess = (loggedInUser) => {
    setSessionNotice('');
    setUser(loggedInUser);
    if (loggedInUser.role === 'admin' || loggedInUser.role === 'teacher') {
      const fallback = loggedInUser.role === 'teacher' ? '/staff-cms/teacher' : '/staff-cms/overview';
      const dest = postLoginStaffPath || fallback;
      const parsed = parseStaffPath(dest, loggedInUser.role);
      setView(parsed.view);
      setAdminTab(parsed.adminTab);
      setSelectedCourseId(parsed.courseId);
      navigatePath(parsed.canonical, { replace: true });
    } else {
      const dest = postLoginStudentPath || '/';
      syncViewFromPath(dest, loggedInUser);
      navigatePath(dest, { replace: true });
    }
  };

  const handleLogout = () => {
    const wasStaff = user?.role === 'admin' || user?.role === 'teacher';
    apiFetch('/api/auth/logout', {method: 'POST', keepalive: true}).catch(() => {});
    setStoredToken('', wasStaff ? 'staff' : 'student');
    setUser(null);
    setSelectedCourseId(null);
    setView('home');
    setAdminTab('overview');
    setPostLoginStudentPath('/');
    setPostLoginStaffPath('');
    navigatePath(wasStaff ? '/staff-cms' : '/login', { replace: true });
  };

  const handleNavigateView = (nextView) => {
    setView(nextView);
    if (nextView !== 'course') setSelectedCourseId(null);
    navigatePath(pathForView(nextView, user?.role, adminTab));
    window.scrollTo(0, 0);
  };

  const handleChangeAdminTab = (nextTab) => {
    setAdminTab(nextTab);
    setView('admin');
    setSelectedCourseId(null);
    const slug = ADMIN_TAB_SLUGS[nextTab] || 'overview';
    navigatePath(`/staff-cms/${slug}`);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    if (view !== 'course') setEntryLesson(null);
  }, [view]);

  const handleOpenCourse = (cid, lessonId) => {
    setEntryLesson(lessonId ? { cid, lessonId } : null);
    setSelectedCourseId(cid);
    setView('course');
    if (user?.role === 'admin') {
      navigatePath(`/staff-cms/courses/${cid}`);
    } else {
      navigatePath(`/myclass/${cid}`);
    }
    window.scrollTo(0, 0);
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-muted)' }}>
        NMBC 職場聖經學院 LMS 載入中…
      </div>
    );
  }

  if (!user) {
    const portalMode = isStaffPath(pathname) ? 'staff' : 'student';
    return (
      <LoginPage
        portalMode={portalMode}
        onLoginSuccess={handleLoginSuccess}
        sessionNotice={sessionNotice}
        onNavigatePath={navigatePath}
      />
    );
  }

  return (
    <div className="app-shell">
      <Navbar
        user={user}
        currentView={view}
        onNavigate={handleNavigateView}
        onLogout={handleLogout}
        onUserUpdate={(u) => setUser((prev) => ({ ...prev, ...u }))}
      />

      <Suspense
        fallback={
          <div className="container main-content" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
            {lbl('載入頁面中…', '加载页面中…', 'Loading…')}
          </div>
        }
      >
        {view === 'course' && selectedCourseId ? (
          <CourseRoom
            courseId={selectedCourseId}
            entryLessonId={entryLesson?.cid === selectedCourseId ? entryLesson.lessonId : null}
            user={user}
            onBack={() => {
              setSelectedCourseId(null);
              handleNavigateView(user.role === 'admin' ? 'admin' : user.role === 'teacher' ? 'teacher' : 'dashboard');
            }}
          />
        ) : user.role === 'teacher' || (user.role === 'admin' && view === 'teacher') ? (
          <TeacherDashboard user={user} />
        ) : user.role === 'admin' ? (
          <AdminDashboard
            user={user}
            activeTab={adminTab}
            onChangeTab={handleChangeAdminTab}
            onPreviewCourse={handleOpenCourse}
          />
        ) : view === 'home' ? (
          <LearningHome
            user={user}
            onOpenCourse={handleOpenCourse}
            onNavigateView={handleNavigateView}
          />
        ) : view === 'hall' ? (
          <CourseHall
            user={user}
            onOpenCourse={handleOpenCourse}
          />
        ) : (
          <StudentDashboard
            user={user}
            viewMode={view === 'transcript' ? 'transcript' : 'dashboard'}
            onOpenCourse={handleOpenCourse}
            onOpenHall={() => handleNavigateView('hall')}
            onUserUpdate={(u) => setUser((prev) => ({ ...prev, ...u }))}
          />
        )}
      </Suspense>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppShell />
    </I18nProvider>
  );
}
