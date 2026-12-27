import React, { useEffect, useState } from 'react';
import { I18nProvider, useI18n } from './i18n/translations.js';
import { apiFetch, getStoredToken, setStoredToken } from './utils/api.js';
import Navbar from './components/Navbar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import StudentDashboard from './pages/StudentDashboard.jsx';
import CourseHall from './pages/CourseHall.jsx';
import CourseRoom from './pages/CourseRoom.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import TeacherDashboard from './pages/TeacherDashboard.jsx';

function isStaffPath(p) {
  return p === '/staff-cms' || p.startsWith('/staff-cms/');
}

function parseStudentPath(p) {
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
  const previewMatch = p.match(/^\/staff-cms\/course\/(\d+)\/?$/);
  if (role === 'admin' && previewMatch) {
    const cid = Number(previewMatch[1]);
    return { view: 'course', courseId: cid, canonical: `/staff-cms/course/${cid}` };
  }
  if (p === '/staff-cms/teacher' || p === '/staff-cms/teacher/') {
    return { view: 'teacher', courseId: null, canonical: '/staff-cms/teacher' };
  }
  return {
    view: role === 'teacher' ? 'teacher' : 'admin',
    courseId: null,
    canonical: '/staff-cms',
  };
}

function pathForView(nextView, role) {
  if (role === 'admin' || role === 'teacher') {
    return nextView === 'teacher' && role === 'admin' ? '/staff-cms/teacher' : '/staff-cms';
  }
  if (nextView === 'hall') return '/course-hall';
  if (nextView === 'transcript') return '/info';
  return '/myclass';
}

function AppShell() {
  const { setLang } = useI18n();
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('dashboard');
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [postLoginStudentPath, setPostLoginStudentPath] = useState(() => {
    const parsed = parseStudentPath(window.location.pathname || '/');
    return parsed ? parsed.canonical : '/myclass';
  });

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
      setView('dashboard');
      setSelectedCourseId(null);
      navigatePath('/myclass', { replace: true });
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
      setView('dashboard');
      setSessionNotice(e.detail || '您的帳號已在另一台裝置登入，本裝置已自動登出。');
      navigatePath(wasStaff ? '/staff-cms' : '/login', { replace: true });
    };
    window.addEventListener('lms:session-replaced', onSessionReplaced);
    return () => window.removeEventListener('lms:session-replaced', onSessionReplaced);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiFetch('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        if (res.user?.preferred_lang) setLang(res.user.preferred_lang);
        syncViewFromPath(window.location.pathname || '/', res.user);
      })
      .catch(() => {
        setStoredToken('');
      })
      .finally(() => setBooting(false));
  }, []);

  // Keep view & page title synchronized with pathname
  useEffect(() => {
    if (booting) return;
    if (!user) {
      if (isStaffPath(pathname)) {
        document.title = '教務與教師入口 | NMBC 職場聖經學院';
      } else {
        const intended = parseStudentPath(pathname);
        if (intended) setPostLoginStudentPath(intended.canonical);
        document.title = '學員登入 | NMBC 職場聖經學院';
        if (pathname !== '/login') {
          navigatePath('/login', { replace: true });
        }
      }
      return;
    }

    syncViewFromPath(pathname, user);
    if (user.role === 'admin' || user.role === 'teacher') {
      document.title = '教務與教師後台 | NMBC 職場聖經學院';
    } else if (pathname === '/course-hall') {
      document.title = '課程大廳 | NMBC 職場聖經學院';
    } else if (pathname === '/info') {
      document.title = '修業成績單 | NMBC 職場聖經學院';
    } else {
      document.title = '我的課程 | NMBC 職場聖經學院';
    }
  }, [booting, user, pathname]);

  const handleLoginSuccess = (loggedInUser) => {
    setSessionNotice('');
    setUser(loggedInUser);
    if (loggedInUser.role === 'admin' || loggedInUser.role === 'teacher') {
      const dest = '/staff-cms';
      setView(loggedInUser.role === 'teacher' ? 'teacher' : 'admin');
      setSelectedCourseId(null);
      navigatePath(dest, { replace: true });
    } else {
      const dest = postLoginStudentPath || '/myclass';
      syncViewFromPath(dest, loggedInUser);
      navigatePath(dest, { replace: true });
    }
  };

  const handleLogout = () => {
    const wasStaff = user?.role === 'admin' || user?.role === 'teacher';
    setStoredToken('');
    setUser(null);
    setSelectedCourseId(null);
    setView('dashboard');
    setPostLoginStudentPath('/myclass');
    navigatePath(wasStaff ? '/staff-cms' : '/login', { replace: true });
  };

  const handleNavigateView = (nextView) => {
    setView(nextView);
    if (nextView !== 'course') setSelectedCourseId(null);
    navigatePath(pathForView(nextView, user?.role));
  };

  const handleOpenCourse = (cid) => {
    setSelectedCourseId(cid);
    setView('course');
    if (user?.role === 'admin') {
      navigatePath(`/staff-cms/course/${cid}`);
    } else {
      navigatePath(`/myclass/${cid}`);
    }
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

      {view === 'course' && selectedCourseId ? (
        <CourseRoom
          courseId={selectedCourseId}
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
          onPreviewCourse={handleOpenCourse}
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
        />
      )}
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
