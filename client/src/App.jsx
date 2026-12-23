import React, { useEffect, useState } from 'react';
import { I18nProvider, useI18n } from './i18n/translations.js';
import { apiFetch, getStoredToken, setStoredToken } from './utils/api.js';
import Navbar from './components/Navbar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import StudentDashboard from './pages/StudentDashboard.jsx';
import CourseHall from './pages/CourseHall.jsx';
import CourseRoom from './pages/CourseRoom.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';

function AppShell() {
  const { setLang } = useI18n();
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('dashboard');
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    const onSessionReplaced = (e) => {
      setUser(null);
      setSelectedCourseId(null);
      setView('dashboard');
      setSessionNotice(e.detail || '您的帳號已在另一台裝置登入，本裝置已自動登出。');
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
        setView(res.user.role === 'admin' ? 'admin' : 'dashboard');
      })
      .catch(() => {
        setStoredToken('');
      })
      .finally(() => setBooting(false));
  }, []);

  const handleLoginSuccess = (loggedInUser) => {
    setSessionNotice('');
    setUser(loggedInUser);
    setView(loggedInUser.role === 'admin' ? 'admin' : 'dashboard');
  };

  const handleLogout = () => {
    setStoredToken('');
    setUser(null);
    setSelectedCourseId(null);
    setView('dashboard');
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-muted)' }}>
        NMBC 職場聖經學院 LMS 載入中…
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} sessionNotice={sessionNotice} />;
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
            setView(user.role === 'admin' ? 'admin' : 'dashboard');
          }}
        />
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
