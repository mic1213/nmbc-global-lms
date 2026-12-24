import React, { useEffect, useState } from 'react';
import { Globe, LogOut, Award, Shield, BookOpen, Compass } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { formatLocalClock, getCountryMeta } from '../utils/timezone.js';
import { apiFetch } from '../utils/api.js';

export default function Navbar({ user, onNavigate, currentView, onLogout, onUserUpdate }) {
  const { lang, setLang, t } = useI18n();
  const [clock, setClock] = useState('');
  const [pwModal, setPwModal] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [pwOk, setPwOk] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwErr('');
    setPwOk('');
    setPwSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: curPw, newPassword: newPw },
      });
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

  const country = getCountryMeta(user?.country_code);

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <div
          className="brand-group"
          onClick={() => onNavigate(user?.role === 'admin' ? 'admin' : user?.role === 'teacher' ? 'teacher' : 'dashboard')}
          role="button"
          tabIndex={0}
        >
          <img
            src="/nmbc-logo.png"
            alt="NMBC Logo"
            style={{ width: 38, height: 38, objectFit: 'contain', borderRadius: 8, background: '#fff', border: '1px solid var(--border-hairline)', padding: 2 }}
          />
          <div>
            <div className="brand-title">{t('brand')}</div>
            <div className="brand-sub">{t('brandSub')}</div>
          </div>
        </div>

        <nav className="nav-controls">
          {user && user.role === 'student' && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'hall' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('hall')}
              >
                <Compass size={15} />
                課程大廳
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'dashboard' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('dashboard')}
              >
                <BookOpen size={15} />
                {t('myCourses')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${currentView === 'transcript' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onNavigate('transcript')}
              >
                <Award size={15} />
                {t('transcript')}
              </button>
            </>
          )}

          {user && user.role === 'teacher' && (
            <span className="badge badge-gold">
              👨‍🏫 教師系統（批改與回饋）
            </span>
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
            <span className="tz-pill" title={user.timezone}>
              <Globe size={13} />
              <span>{country.flag}</span>
              <span>{clock}</span>
            </span>
          )}

          <div className="lang-switcher" aria-label="Language Switcher">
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

          {user && (
            <div className="user-chip">
              <span style={{ fontWeight: 600 }}>{user.full_name}</span>
              <span className="mono text-muted" style={{ fontSize: 11.5 }}>
                {user.student_code}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 6px' }}
                onClick={() => {
                  setPwModal(true);
                  setPwErr('');
                  setPwOk('');
                  setCurPw('');
                  setNewPw('');
                }}
                title="修改登入密碼"
              >
                🔑
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 6px' }}
                onClick={onLogout}
                title={t('logout')}
              >
                <LogOut size={15} />
              </button>
            </div>
          )}
        </nav>
      </div>

      {pwModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(13,22,36,0.55)',
            zIndex: 120,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setPwModal(false)}
        >
          <form
            className="card card-pad"
            style={{ width: '100%', maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleChangePassword}
          >
            <h3 style={{ fontSize: 18, color: 'var(--navy)', marginBottom: 12 }}>🔑 修改登入密碼</h3>
            {pwErr && <div className="alert-crimson" style={{ marginBottom: 10 }}>{pwErr}</div>}
            {pwOk && <div className="alert-emerald" style={{ marginBottom: 10 }}>{pwOk}</div>}
            <div className="form-field" style={{ marginBottom: 12 }}>
              <label className="form-label">目前密碼</label>
              <input
                type="password"
                required
                className="input"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
              />
            </div>
            <div className="form-field" style={{ marginBottom: 16 }}>
              <label className="form-label">新密碼</label>
              <input
                type="password"
                required
                minLength={6}
                className="input"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
              />
            </div>
            <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setPwModal(false)}>
                關閉
              </button>
              <button type="submit" className="btn btn-primary" disabled={pwSaving}>
                {pwSaving ? '儲存中…' : '更新密碼'}
              </button>
            </div>
          </form>
        </div>
      )}
    </header>
  );
}
