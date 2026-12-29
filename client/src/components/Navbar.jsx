import React, { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { formatLocalClock, getCountryMeta, getTimezoneOptions } from '../utils/timezone.js';
import { apiFetch, setStoredToken } from '../utils/api.js';
import { applyLayoutMode, getSavedLayoutMode } from '../utils/layoutMode.js';

export default function Navbar({ user, onNavigate, currentView, onLogout, onUserUpdate }) {
  const { lang, setLang, t } = useI18n();
  const [clock, setClock] = useState('');
  const [layoutMode, setLayoutMode] = useState(() => getSavedLayoutMode());
  const [pwModal, setPwModal] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [pwOk, setPwOk] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [tzSaving, setTzSaving] = useState(false);

  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const layoutLabels =
    lang === 'en' ? ['Auto', 'Desktop', 'Mobile'] : lang === 'zh-CN' ? ['自动', '电脑版', '手机版'] : ['自動', '電腦版', '手機版'];

  const handleLayoutChange = (e) => {
    const next = applyLayoutMode(e.target.value);
    setLayoutMode(next);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwErr('');
    setPwOk('');
    setPwSaving(true);
    try {
      const changed = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: curPw, newPassword: newPw },
      });
      setStoredToken(changed.token);
      setPwOk('✅ 密碼已成功更新！');
      setCurPw('');
      setNewPw('');
    } catch (err) {
      setPwErr(err.message);
    } finally {
      setPwSaving(false);
    }
  };

  useEffect(() => {
    const tz = user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
    const update = () => setClock(formatLocalClock(tz, lang));
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, [user?.timezone, lang]);

  const handleLangChange = async (nextLang) => {
    setLang(nextLang);
    if (user) {
      try {
        const res = await apiFetch('/api/auth/preferences', {
          method: 'PATCH',
          body: { preferred_lang: nextLang },
        });
        if (res.user && onUserUpdate) onUserUpdate(res.user);
      } catch {
        // non-blocking preference sync
      }
    }
  };

  const handleTimezoneChange = async (nextTz) => {
    if (!user || !nextTz) return;
    setTzSaving(true);
    try {
      const res = await apiFetch('/api/auth/preferences', {
        method: 'PATCH',
        body: { timezone: nextTz },
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
    } catch {
      // non-blocking
    } finally {
      setTzSaving(false);
    }
  };

  const country = getCountryMeta(user?.country_code);
  const shortName = String(user?.full_name || 'NMBC').split(' ')[0];
  const tzOptions = getTimezoneOptions(user?.timezone || 'Asia/Taipei');

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <div
          className="brand-group"
          onClick={() => onNavigate(user?.role === 'admin' ? 'admin' : user?.role === 'teacher' ? 'teacher' : 'home')}
          role="button"
          tabIndex={0}
        >
          <img
            src="/nmbc-logo.png"
            alt="NMBC Logo"
            style={{
              width: 38,
              height: 38,
              objectFit: 'contain',
              borderRadius: 8,
              background: '#fff',
              border: '1px solid var(--border-hairline)',
              padding: 2,
            }}
          />
          <div>
            <div className="brand-title">{t('brand')}</div>
            <div className="brand-sub">{t('brandSub')}</div>
          </div>
        </div>

        <div className="nav-controls" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {user && user.role === 'student' && (
            <nav className="student-nav" aria-label="Student Navigation">
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'home' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('home')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 10L12 3 21 10V21H15V14H9V21H3Z" />
                </svg>
                {lbl('首頁', '首页', 'Home')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'dashboard' || currentView === 'course' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('dashboard')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20" />
                </svg>
                {t('myCourses')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'hall' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('hall')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z" />
                </svg>
                {lbl('課程大廳', '课程大厅', 'Course Hall')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'transcript' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('transcript')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M2 9L12 4 22 9 12 14ZM6 11V17Q12 22 18 17V11M22 9V17" />
                </svg>
                {t('transcript')}
              </button>
            </nav>
          )}

          {user && user.role === 'teacher' && (
            <span className="badge badge-gold">👨‍🏫 教師系統（批改與回饋）</span>
          )}

          {user && user.role === 'admin' && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${currentView !== 'teacher' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('admin')}
              >
                <Shield size={14} />
                {t('adminPortal')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'teacher' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('teacher')}
              >
                👨‍🏫 教師批改系統
              </button>
            </>
          )}

          {user && (
            <details className="account">
              <summary>{shortName}</summary>
              <div>
                <span className="badge badge-neutral" style={{ padding: '6px 10px', justifyContent: 'space-between' }}>
                  <strong>{user.full_name}</strong>
                  <span className="mono" style={{ fontSize: 11, opacity: 0.75 }}>
                    {user.student_code}
                  </span>
                </span>
                <span className="badge badge-neutral mono" title={user.timezone} style={{ justifyContent: 'center' }}>
                  {country.flag} {clock}
                </span>
                <select
                  className="select"
                  aria-label="調整時區"
                  disabled={tzSaving}
                  style={{ fontSize: 12.5, padding: '6px 8px' }}
                  value={user.timezone || 'Asia/Taipei'}
                  onChange={(e) => handleTimezoneChange(e.target.value)}
                >
                  {tzOptions.map((opt) => (
                    <option key={opt.tz} value={opt.tz}>
                      🌐 {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setPwModal(true);
                    setPwErr('');
                    setPwOk('');
                  }}
                >
                  🔑 改密碼
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
                  🚪 {t('logout') || '登出'}
                </button>
                <div className="lang-switcher" aria-label="Language Switcher" style={{ justifyContent: 'center' }}>
                  {[
                    { code: 'zh-TW', label: '繁體' },
                    { code: 'zh-CN', label: '简体' },
                    { code: 'en', label: 'EN' },
                  ].map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      className={`lang-btn ${lang === item.code ? 'active' : ''}`}
                      onClick={() => handleLangChange(item.code)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <select className="layout" aria-label="調整版面" value={layoutMode} onChange={handleLayoutChange}>
                  {['auto', 'desktop', 'mobile'].map((m, i) => (
                    <option key={m} value={m}>
                      {lang === 'en' ? 'View' : '調整版面'} · {layoutLabels[i]}
                    </option>
                  ))}
                </select>
              </div>
            </details>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      {pwModal && (
        <div className="modal-backdrop" onClick={() => setPwModal(false)}>
          <div className="modal-panel" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>🔑 修改登入密碼</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPwModal(false)}>
                ✕
              </button>
            </div>
            {pwOk && <div className="alert-emerald" style={{ marginBottom: 12 }}>{pwOk}</div>}
            {pwErr && <div className="alert-crimson" style={{ marginBottom: 12 }}>{pwErr}</div>}
            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label className="form-label">目前密碼</label>
                <input
                  className="input mono"
                  type="password"
                  required
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">新密碼</label>
                <input
                  className="input mono"
                  type="password"
                  required
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                />
              </div>
              <div className="flex-gap" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setPwModal(false)}>
                  關閉
                </button>
                <button type="submit" className="btn btn-primary" disabled={pwSaving}>
                  {pwSaving ? '更新中…' : '確認修改密碼'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
