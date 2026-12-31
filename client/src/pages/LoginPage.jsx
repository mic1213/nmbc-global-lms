import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, setStoredToken } from '../utils/api.js';
import { applyLayoutMode } from '../utils/layoutMode.js';

export default function LoginPage({ portalMode = 'student', onLoginSuccess, sessionNotice = '', onNavigatePath }) {
  const isStaff = portalMode === 'staff';
  const { lang, setLang, t } = useI18n();
  const [portalRole, setPortalRole] = useState(isStaff ? 'admin' : 'student');
  const [setup,setSetup]=useState(null);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginSettings, setLoginSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    applyLayoutMode('auto');
  }, []);

  useEffect(() => {
    setVisible(false);
    setSetup(null);
    setPortalRole(isStaff ? 'admin' : 'student');
    setIdentifier('');
    setPassword('');
    setError('');
  }, [isStaff]);

  useEffect(() => {
    apiFetch('/api/auth/login-settings')
      .then((res) => setLoginSettings(res.settings || null))
      .catch(() => {});
  }, []);

  const choose = (tw, cn, en) => lang === 'en' ? en : lang === 'zh-CN' ? cn : tw;
  const [visible, setVisible] = useState(false);
  const teacher = portalRole === 'teacher';
  const title = !isStaff ? choose('學員登入','学员登录','Student sign in')
    : teacher ? choose('教師登入','教师登录','Teacher sign in') : choose('管理員登入','管理员登录','Administrator sign in');
  const account = isStaff ? choose('帳號或電子郵件','账号或电子邮箱','Username or email') : t('identifierLabel');

  const handleSelectStaffRole = (role) => {
    setVisible(false);
    if (portalRole === role) return;
    setIdentifier('');
    setPassword('');
    setPortalRole(role);
    setError('');
  };

  const complete=data=>{
    setStoredToken(data.token, isStaff ? 'staff' : 'student');
    if (data.user?.preferred_lang) setLang(data.user.preferred_lang);
    onLoginSuccess(data.user);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (roleClosed || loading) return;
    if (!identifier.trim()) return setError(account);
    setVisible(false);
    setError('');
    setLoading(true);
    try {
      const effectiveRole = isStaff ? portalRole : 'student';
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { identifier: identifier.trim(), password, portalRole: effectiveRole },
      });
      setPassword('');
      if (data.setupRequired) {
        setSetup(data);
        return;
      }
      complete(data);
    } catch (err) {
      setError(err.message || '登入失敗，請重新確認帳號密碼。');
    } finally {
      setLoading(false);
    }
  };

  const roleClosed =
    (!isStaff && loginSettings && !loginSettings.studentLoginEnabled) ||
    (isStaff && portalRole === 'teacher' && loginSettings && !loginSettings.teacherLoginEnabled);

  return (
    <div className="login-page">
      <section className="login-hero">
        <div>
          <div className="academy"><img src="/nmbc-logo.png" alt="" width="52" height="52" />{t('brand')}</div>
          <h1>{choose('扎根聖經，','扎根圣经，','Rooted in Scripture.')}<br/>
            <em>{choose('活出職場影響力。','活出职场影响力。','Faith at work.')}</em>
          </h1>
          <p className="signature">FAITH　×　WORK</p>
        </div>
      </section>
      <main className="login-form-panel">
        <div className="entry">
          <div className="flex-between">
            <span className="portal-name">{isStaff ? 'FACULTY & STAFF' : 'STUDENT PORTAL'}</span>
            <div className="lang-switcher">
              {[
                { code: 'zh-TW', label: '繁體' },
                { code: 'zh-CN', label: '简体' },
                { code: 'en', label: 'EN' },
              ].map((item) => (
                <button
                  key={item.code} aria-pressed={lang === item.code}
                  type="button"
                  className={`lang-btn ${lang === item.code ? 'active' : ''}`}
                  onClick={() => setLang(item.code)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Staff-only 2-Tab Switcher (Admin / Teacher) */}
          <h2>{setup && !isStaff ? choose('首次登入設定','首次登录设置','First sign-in') : title}</h2>
          {setup && !isStaff ? <FirstLogin setup={setup} identifier={identifier} choose={choose} complete={complete}
            cancel={()=>{setSetup(null);setError('');setPassword('');}} /> : <>
          {isStaff && <div className="roles">
            {['admin','teacher'].map(role => <button key={role} type="button" data-login-tab={role}
              disabled={loading} aria-pressed={portalRole === role} onClick={() => handleSelectStaffRole(role)}>
              {role === 'teacher' ? choose('教師','教师','Teacher') : choose('管理員','管理员','Administrator')}
            </button>)}
          </div>}
          {!isStaff && loginSettings?.loginBannerNote && <div className="notice-box">{loginSettings.loginBannerNote}</div>}
          {sessionNotice && <p className="alert-crimson" role="status">{sessionNotice}</p>}
          {roleClosed && <p className="alert-crimson" role="status">{choose('此入口暫停登入，請聯絡教務處。','此入口暂停登录，请联系教务处。','Sign in paused. Please contact the registrar.')}</p>}
          {error && <p className="alert-crimson" role="alert">{error}</p>}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <div className="form-field">
              <label className="form-label" htmlFor="login-identifier">
                {account}
              </label>
              <input
                id="login-identifier"
                className="input"
                type="text"
                autoComplete="username"
                required
                placeholder={account} autoCapitalize="none" spellCheck={false}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="login-password">
                {t('passwordLabel')}
              </label>
              <div className="secret-field">
              <input
                id="login-password"
                className="input"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                required
                placeholder={t('passwordLabel')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" className="show-password" aria-label={visible ? choose('隱藏密碼','隐藏密码','Hide password') : choose('顯示密碼','显示密码','Show password')} onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={19}/> : <Eye size={19}/>}
              </button>
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ marginTop: 6, padding: '11px 18px', width: '100%', justifyContent: 'center' }}
              disabled={loading || roleClosed}
            >

              <span>{loading ? choose('登入中…','登录中…','Signing in…') : choose('登入','登录','Sign in')}</span>
              <ArrowRight size={15} />
            </button>
          </form>
          </>}

          {/* Subtle return link on Staff CMS only (never exposed on Student /login) */}
          {isStaff && (
            <div style={{ marginTop: 18, textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}
                disabled={loading} onClick={() => onNavigatePath && onNavigatePath('/login')}
              >
                ← {choose('返回學員登入','返回学员登录','Student sign in')}
              </button>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}

function FirstLogin({setup,identifier,choose,cancel,complete}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [visible,setVisible]=useState(false);
  const [expired,setExpired]=useState(false);
  const submit=async event=>{
    event.preventDefault();
    if (busy || expired) return;
    const values=Object.fromEntries(new FormData(event.currentTarget));
    if (values.newPassword!==values.confirmPassword)
      return setError(choose('兩次輸入的密碼不同。','两次输入的密码不同。','The passwords do not match.'));
    if (values.newPassword.trim().length<setup.minLength || new TextEncoder().encode(values.newPassword).length>72)
      return setError(choose('請確認密碼長度。','请确认密码长度。','Check your password length.'));
    setBusy(true);setError('');
    try {
      const data=await apiFetch('/api/auth/first-login',{method:'POST',body:{ticket:setup.ticket,...values}});
      complete(data);
    } catch(err) {
      setError(err.message);
      if (err.status===409) setExpired(true);
      setBusy(false);
    }
  };
  return <form onSubmit={submit} style={{display:'grid',gap:16}}>
    <input autoComplete="username" value={identifier} readOnly hidden />
    <div style={{fontSize:14,lineHeight:1.65,color:'var(--ink-secondary)'}}>
      {choose('請設定專屬密碼。','请设置专属密码。','Choose a private password. ')}
      {choose('至少','至少','Minimum ')} {setup.minLength} {choose('個字元，請勿使用學號或初始密碼。','个字符，请勿使用学号或初始密码。','characters. Do not reuse your ID or initial password.')}
    </div>
    {setup.needsEmail && <div className="form-field">
      <label className="form-label" htmlFor="setup-email">{choose('通知信箱（必填）','通知邮箱（必填）','Email (required)')}</label>
      <input autoFocus className="input" type="email" id="setup-email" name="email" required maxLength={254} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com" aria-describedby="setup-note"/>
      <small id="setup-note" style={{lineHeight:1.55,color:'var(--ink-secondary)'}}>{choose('這次不會寄信。信箱驗證前，請使用學號登入。','本次不会发信。邮箱验证前，请使用学号登录。','No email will be sent. Sign in with your student ID until the address is verified.')}</small>
    </div>}
    {['newPassword','confirmPassword'].map((name,i)=><div className="form-field" key={name}>
      <label className="form-label" htmlFor={name}>{i===0?choose('新密碼','新密码','New password'):choose('確認新密碼','确认新密码','Confirm new password')}</label>
      <div className="secret-field">
        <input className="input" id={name} name={name} required autoFocus={!setup.needsEmail && !i} type={visible?'text':'password'}
          style={{paddingRight:52}} autoComplete="new-password" minLength={setup.minLength} />
        {!i && <button type="button" className="show-password" aria-label={visible?choose('隱藏密碼','隐藏密码','Hide passwords'):choose('顯示密碼','显示密码','Show passwords')} aria-pressed={visible} onClick={()=>setVisible(!visible)}>
          {visible?<EyeOff size={19}/>:<Eye size={19}/>}
        </button>}
      </div>
    </div>)}
    {error && <div className="alert-crimson" style={{margin:0}} role="alert">{error}</div>}
    <button className="btn btn-primary" type="submit" disabled={busy||expired}>{busy?'…':choose('完成設定並登入','完成设置并登录','Save and sign in')}<ArrowRight size={16}/></button>
    <button className="btn btn-ghost" type="button" onClick={cancel} disabled={busy}>{choose('返回登入','返回登录','Back to sign in')}</button>
  </form>;
}
