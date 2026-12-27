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

function AppShell() {
  const { setLang } = useI18n();
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('dashboard');
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');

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

  const defaultViewForRole = (role) => {
    if (role === 'admin') return 'admin';
    if (role === 'teacher') return 'teacher';
    return 'dashboard';
  };

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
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
        setView(defaultViewForRole(res.user.role));
        if (res.user.role === 'admin' || res.user.role === 'teacher') {
          if (!isStaffPath(window.location.pathname)) {
            navigatePath('/staff-cms', { replace: true });
          }
        } else if (window.location.pathname === '/login' || isStaffPath(window.location.pathname)) {
          navigatePath('/', { replace: true });
        }
      })
      .catch(() => {
        setStoredToken('');
      })
      .finally(() => setBooting(false));
  }, []);

  // Normalize unauthenticated entry URL: / -> /login, /staff-cms stays /staff-cms
  useEffect(() => {
    if (booting || user) return;
    if (isStaffPath(pathname)) {
      document.title = '教務與教師入口 | NMBC 職場聖經學院';
    } else {
      document.title = '學員登入 | NMBC 職場聖經學院';
      if (pathname !== '/login') {
        navigatePath('/login', { replace: true });
      }
    }
  }, [booting, user, pathname]);

  const handleLoginSuccess = (loggedInUser) => {
    setSessionNotice('');
    setUser(loggedInUser);
    setView(defaultViewForRole(loggedInUser.role));
    if (loggedInUser.role === 'admin' || loggedInUser.role === 'teacher') {
      document.title = '教務與教師後台 | NMBC 職場聖經學院';
      navigatePath('/staff-cms', { replace: true });
    } else {
      document.title = '線上學習平台 | NMBC 職場聖經學院';
      navigatePath('/', { replace: true });
    }
  };

  const handleLogout = () => {
    const wasStaff = user?.role === 'admin' || user?.role === 'teacher';
    setStoredToken('');
    setUser(null);
    setSelectedCourseId(null);
    setView('dashboard');
    navigatePath(wasStaff ? '/staff-cms' : '/login', { replace: true });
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
        onNavigate={(next) => {
          setView(next);
          if (next !== 'course') setSelectedCourseId(null);
        }}
        onLogout={handleLogout}
        onUserUpdate={(u) => setUser((prev) => ({ ...prev, ...u }))}
      />

      {view === 'course' && selectedCourseId ? (
        <CourseRoom
          courseId={selectedCourseId}
          user={user}
          onBack={() => {
            setSelectedCourseId(null);
            setView(defaultViewForRole(user.role));
          }}
        />
      ) : user.role === 'teacher' || (user.role === 'admin' && view === 'teacher') ? (
        <TeacherDashboard user={user} />
      ) : user.role === 'admin' ? (
        <AdminDashboard
          user={user}
          onPreviewCourse={(cid) => {
            setSelectedCourseId(cid);
            setView('course');
          }}
        />
      ) : view === 'hall' ? (
        <CourseHall
          user={user}
          onOpenCourse={(cid) => {
            setSelectedCourseId(cid);
            setView('course');
          }}
        />
      ) : (
        <StudentDashboard
          user={user}
          viewMode={view === 'transcript' ? 'transcript' : 'dashboard'}
          onOpenCourse={(cid) => {
            setSelectedCourseId(cid);
            setView('course');
          }}
          onOpenHall={() => setView('hall')}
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
