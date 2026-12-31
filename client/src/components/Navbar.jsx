import './accountEditor.css';
import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Shield, LogOut, Mail, KeyRound } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { formatLocalClock, getCountryMeta, getTimezoneOptions } from '../utils/timezone.js';
import { apiFetch, setStoredToken } from '../utils/api.js';
import { applyLayoutMode, getSavedLayoutMode } from '../utils/layoutMode.js';

export default function Navbar({ user, onNavigate, currentView, onLogout, onUserUpdate }) {
  const { lang, setLang, t } = useI18n();
  const accountMenuRef = useRef(null);
  const [clock, setClock] = useState('');
  const [layoutMode, setLayoutMode] = useState(() => getSavedLayoutMode());
  const [mailOpen,setMailOpen]=useState(false);
  useEffect(()=>{
    setMailOpen(user?.role==='student' && !user.email);
  },[user?.id,user?.role,user?.email]);
  const [pwModal, setPwModal] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [pwOk, setPwOk] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [tzSaving, setTzSaving] = useState(false);

  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const layoutLabels =
    lang === 'en' ? ['Auto', 'Desktop', 'Mobile'] : lang === 'zh-CN' ? ['自动', '电脑版', '手机版'] : ['自動', '電腦版', '手機版'];

  // Close account dropdown when clicking outside or navigating between views
  useEffect(() => {
    const closeMenu = (e) => {
      const el = accountMenuRef.current;
      if (el && el.open && !el.contains(e.target)) {
        el.open = false;
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && accountMenuRef.current?.open) {
        accountMenuRef.current.open = false;
      }
    };
    document.addEventListener('pointerdown', closeMenu);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', closeMenu);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (accountMenuRef.current?.open) {
      accountMenuRef.current.open = false;
    }
  }, [currentView]);

  const handleLayoutChange = (e) => {
    const next = applyLayoutMode(e.target.value);
    setLayoutMode(next);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwErr('');
    setPwOk('');
    if (newPw.trim().length < 10) {
      setPwErr(lbl('新密碼至少需 12 個字元（依學院密碼規則）。', '新密码至少需 12 个字符（依学院密码规则）。', 'New password must be at least 12 characters.'));
      return;
    }
    if (newPw !== confirmPw) {
      setPwErr(lbl('兩次輸入的新密碼不一致，請重新確認。', '两次输入的新密码不一致，请重新确认。', 'New passwords do not match.'));
      return;
    }
    setPwSaving(true);
    try {
      const changed = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: curPw, newPassword: newPw },
      });
      setStoredToken(changed.token);
      setPwOk(lbl('✅ 密碼已成功更新！', '✅ 密码已成功更新！', 'Password updated successfully.'));
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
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
        <button
          type="button"
          className="brand-group"
          style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', font: 'inherit', color: 'inherit' }}
          onClick={() => onNavigate(user?.role === 'admin' ? 'admin' : user?.role === 'teacher' ? 'teacher' : 'home')}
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
        </button>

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
            <span className="badge badge-gold">👨‍🏫 {lbl('教師系統（批改與回饋）', '教师系统（批改与反馈）', 'Teacher Grading')}</span>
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
                👨‍🏫 {lbl('教師批改系統', '教师批改系统', 'Teacher Grading')}
              </button>
            </>
          )}

          {user && (
            <details className="account" ref={accountMenuRef}>
              <summary>{shortName}</summary>
              <div className="account-panel">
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
                  aria-label={lbl('調整時區', '调整时区', 'Timezone')}
                  disabled={tzSaving}
                  style={{ fontSize: 12.5, padding: '6px 8px' }}
                  value={user.timezone || 'Asia/Taipei'}
                  onChange={(e) => handleTimezoneChange(e.target.value)}
                >
                  {tzOptions.map((opt) => (
                    <option key={opt.tz} value={opt.tz}>
                      🌐 {opt.label.endsWith(' · ' + opt.tz) ? opt.label.slice(0, -opt.tz.length - 3) : opt.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn account-logout" onClick={onLogout}>
                  <LogOut size={17} aria-hidden="true" /> {t('logout')}
                </button>
                <div className="account-actions">
                  {user.role === 'student' && (
                    <button type="button" className="btn btn-secondary" onClick={() => {
                      accountMenuRef.current.open = false;
                      setMailOpen(true);
                    }}>
                      <Mail size={15} aria-hidden="true" />
                      {lbl('修改 Email', '修改邮箱', 'Change email')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      accountMenuRef.current.open = false;
                      setPwModal(true);
                      setPwErr('');
                      setPwOk('');
                      setCurPw('');
                      setNewPw('');
                      setConfirmPw('');
                      setShowNewPw(false);
                    }}
                  >
                    <KeyRound size={15} aria-hidden="true" />
                    {lbl('修改密碼', '修改密码', 'Change password')}
                  </button>
                </div>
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
                      aria-pressed={lang === item.code}
                      onClick={() => handleLangChange(item.code)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <select className="layout" aria-label={lbl('調整版面', '调整版面', 'Layout')} value={layoutMode} onChange={handleLayoutChange}>
                  {['auto', 'desktop', 'mobile'].map((m, i) => (
                    <option key={m} value={m}>
                      {lbl('調整版面', '调整版面', 'View')} · {layoutLabels[i]}
                    </option>
                  ))}
                </select>
              </div>
            </details>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      {mailOpen && <EmailForm user={user} lbl={lbl} close={()=>setMailOpen(false)} done={onUserUpdate}/>}
      {pwModal && (
        <div className="modal-backdrop" onClick={() => setPwModal(false)}>
          <div className="modal-panel" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>🔑 {lbl('修改登入密碼', '修改登录密码', 'Change Password')}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPwModal(false)}>
                ✕
              </button>
            </div>
            {pwOk && <div className="alert-emerald" style={{ marginBottom: 12 }}>{pwOk}</div>}
            {pwErr && <div className="alert-crimson" style={{ marginBottom: 12 }}>{pwErr}</div>}
            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label className="form-label">{lbl('目前密碼', '当前密码', 'Current Password')}</label>
                <input
                  className="input mono"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">{lbl('新密碼（至少 12 碼）', '新密码（至少 12 位）', 'New Password (min. 12 chars)')}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input mono"
                    style={{ paddingRight: 42 }}
                    type={showNewPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={10}
                    required
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={showNewPw ? lbl('隱藏密碼', '隐藏密码', 'Hide password') : lbl('顯示密碼', '显示密码', 'Show password')}
                    onClick={() => setShowNewPw((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 6,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      color: 'var(--ink-muted)',
                      padding: 4,
                    }}
                  >
                    {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <div className="form-field">
                <label className="form-label">{lbl('再次確認新密碼', '再次确认新密码', 'Confirm New Password')}</label>
                <input
                  className="input mono"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={10}
                  required
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                />
              </div>
              <div className="flex-gap" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setPwModal(false)}>
                  {lbl('關閉', '关闭', 'Close')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={pwSaving}>
                  {pwSaving ? lbl('更新中…', '更新中…', 'Updating…') : lbl('確認修改密碼', '确认修改密码', 'Update Password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}

function EmailForm({user,lbl,close,done}) {
  const [email,setEmail]=useState(user.email_pending ? user.email : '');
  const [sent,setSent]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const ref=useRef(null);
  useEffect(()=>{ref.current.showModal();},[]);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    setBusy(true);setError('');
    const body=Object.fromEntries(new FormData(e.currentTarget));
    try {
      const r=await apiFetch('/api/auth/change-email',{method:'POST',body:{...body,email}});
      if(r.user){done(r.user);close();alert(lbl('登入信箱已更新','登录邮箱已更新','Email updated'));}
      else setSent(true);
    } catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return <dialog ref={ref} className="account-dialog" aria-labelledby="mail-heading" onCancel={close}>
    <form onSubmit={submit}>
      <h2 id="mail-heading">{user.email ? lbl('修改登入信箱','修改登录邮箱','Change email') : lbl('請補填通知信箱','请补填通知邮箱','Add your email')}</h2>
      <p>{user.email_pending ? lbl('信箱尚未驗證，請繼續使用學號登入。','邮箱尚未验证，请继续使用学号登录。','Email not verified. Continue to sign in with your student ID.') : user.email || lbl('請填寫並驗證 Email，以便接收開課及作業批改通知。仍可使用學號登入。','请填写并验证邮箱，以便接收开课及作业批改通知。仍可使用学号登录。','Verify an email for course and grading updates. You can still sign in with your student ID.')}</p>
      <label>{lbl('新信箱','新邮箱','New email')}<input className="input" type="email" required readOnly={sent} value={email} onChange={e=>setEmail(e.target.value)}/></label>
      {sent ? <label>{lbl('請輸入新信箱收到的六碼驗證碼，10 分鐘內有效','请输入新邮箱收到的六位验证码，10 分钟内有效','Enter the code sent to your new email within 10 minutes')}
        <input key="otp" name="code" className="input" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required/></label> :
        <label>{lbl('目前密碼','当前密码','Current password')}<input key="pw" type="password" name="currentPassword" className="input" autoComplete="current-password" required/></label>}
      {error && <p className="alert-crimson" role="alert">{error}</p>}
      {sent && <button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>{setSent(false);setError('');}}>{lbl('重新申請','重新申请','Start over')}</button>}
      <footer><button type="button" disabled={busy} className="btn btn-secondary" onClick={close}>{user.email ? lbl('取消','取消','Cancel') : lbl('稍後填寫','稍后填写','Remind me later')}</button>
      <button className="btn btn-primary" disabled={busy}>{busy?'…':sent?lbl('確認變更','确认修改','Confirm'):lbl('寄送驗證碼','发送验证码','Send code')}</button></footer>
    </form>
  </dialog>;
}
