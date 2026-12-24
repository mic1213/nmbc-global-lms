import React, { useEffect, useState } from 'react';
import { Lock, Globe, ShieldCheck, ArrowRight, Info } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, setStoredToken } from '../utils/api.js';

const PORTAL_TABS = [
  {
    role: 'student',
    label: '🎓 學員登入',
    placeholder: '學號（如 STD-2026-001）或 Email',
    defaultId: 'STD-2026-001',
    defaultPass: 'student123',
    hint: '全球學員專屬入口：支援學士生／碩士生／旁聽生，具單一裝置登入保護。',
  },
  {
    role: 'teacher',
    label: '👨‍🏫 教師登入',
    placeholder: '教師編號（如 TCH-2026-001）或 Email',
    defaultId: 'teacher@nmbc-lms.edu',
    defaultPass: 'teacher123',
    hint: '授課教師專屬入口：登入後直接進入「作業批改與教師回饋系統」。',
  },
  {
    role: 'admin',
    label: '🛡️ 管理員登入',
    placeholder: '管理員 Email（如 admin@meridian-lms.edu）',
    defaultId: 'admin@meridian-lms.edu',
    defaultPass: 'admin123',
    hint: '教務管理後台：控管學籍、畢業學分、33 門課表、實體面授與帳號登入設定。',
  },
];

const DEMO_ACCOUNTS = [
  { role: 'student', label: '🇹🇼 林佳穎 (台北・學士生)', id: 'STD-2026-001', pass: 'student123', tag: '學士生' },
  { role: 'student', label: '🇺🇸 Emily Chen (紐約・碩士生)', id: 'STD-2026-002', pass: 'student123', tag: '碩士生' },
  { role: 'student', label: '🇦🇪 Layla Al-Mansoor (杜拜・碩士生)', id: 'STD-2026-004', pass: 'student123', tag: '碩士生' },
  { role: 'student', label: '🇨🇳 张明远 (上海・旁聽生)', id: 'STD-2026-007', pass: 'student123', tag: '旁聽生' },
  { role: 'teacher', label: '👨‍🏫 采靈博士牧師 (授課教師)', id: 'teacher@nmbc-lms.edu', pass: 'teacher123', tag: '教師系統' },
  { role: 'admin', label: '🛡️ 教務總管理員 (Admin)', id: 'admin@meridian-lms.edu', pass: 'admin123', tag: '教務後台' },
];

export default function LoginPage({ onLoginSuccess, sessionNotice = '' }) {
  const { lang, setLang, t } = useI18n();
  const [portalRole, setPortalRole] = useState('student');
  const [identifier, setIdentifier] = useState('STD-2026-001');
  const [password, setPassword] = useState('student123');
  const [loginSettings, setLoginSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/auth/login-settings')
      .then((res) => setLoginSettings(res.settings || null))
      .catch(() => {});
  }, []);

  const activeTab = PORTAL_TABS.find((x) => x.role === portalRole) || PORTAL_TABS[0];

  const handleSelectRole = (role) => {
    const tab = PORTAL_TABS.find((x) => x.role === role);
    setPortalRole(role);
    setError('');
    if (tab) {
      setIdentifier(tab.defaultId);
      setPassword(tab.defaultPass);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { identifier, password, portalRole },
      });
      setStoredToken(data.token);
      if (data.user?.preferred_lang) {
        setLang(data.user.preferred_lang);
      }
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const roleClosed =
    (portalRole === 'student' && loginSettings && !loginSettings.studentLoginEnabled) ||
    (portalRole === 'teacher' && loginSettings && !loginSettings.teacherLoginEnabled);

  return (
    <div className="login-page">
      {/* Left Editorial Hero */}
      <section className="login-hero">
        <div>
          <div className="flex-gap">
            <img
              src="/nmbc-logo.png"
              alt="NMBC Logo"
              style={{
                width: 44,
                height: 44,
                objectFit: 'contain',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.95)',
                padding: 4,
              }}
            />
            <div>
              <div style={{ fontFamily: 'var(--font-serif)', fontSize: 20, fontWeight: 700, color: '#fff' }}>
                {t('brand')}
              </div>
              <div style={{ fontSize: 11.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#cbd5e1' }}>
                {t('brandSub')}
              </div>
            </div>
          </div>

          <h1>{t('loginTitle')}</h1>
          <p style={{ marginTop: 14, color: '#d5dfec', fontSize: 16, maxWidth: 460, lineHeight: 1.7 }}>
            {t('loginSubtitle')}
          </p>

          <div className="login-hero-regions">
            {['🇹🇼 台灣', '🇺🇸 美國', '🇨🇦 加拿大', '🇦🇪 杜拜', '🇬🇧 英國', '🇯🇵 日本', '🇨🇳 中國大陸'].map((r) => (
              <span key={r} className="region-tag">
                {r}
              </span>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 40, borderTop: '1px solid rgba(255,255,255,0.14)', paddingTop: 22, display: 'grid', gap: 10, fontSize: 13.5, color: '#cfdbe9' }}>
          <div className="flex-gap">
            <ShieldCheck size={16} color="#e5c896" />
            <span>學員 / 教師 / 管理員三角色分流登入・上方置中半透明學號浮水印保護</span>
          </div>
          <div className="flex-gap">
            <Globe size={16} color="#e5c896" />
            <span>單一裝置防共用帳號，零 Google CDN 前端阻擋，全球與中國大陸學員皆可上課</span>
          </div>
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="login-form-panel">
        <div className="flex-between" style={{ marginBottom: 20 }}>
          <span className="badge badge-navy">NMBC 三角色登入入口</span>
          <div className="lang-switcher">
            {[
              { code: 'zh-TW', label: '繁體中文' },
              { code: 'zh-CN', label: '简体中文' },
              { code: 'en', label: 'English' },
            ].map((item) => (
              <button
                key={item.code}
                type="button"
                className={`lang-btn ${lang === item.code ? 'active' : ''}`}
                onClick={() => setLang(item.code)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* 3-Role Portal Switcher */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            marginBottom: 18,
          }}
        >
          {PORTAL_TABS.map((tab) => (
            <button
              key={tab.role}
              type="button"
              onClick={() => handleSelectRole(tab.role)}
              className={`btn btn-sm ${portalRole === tab.role ? 'btn-primary' : 'btn-secondary'}`}
              style={{ justifyContent: 'center', padding: '10px 8px', fontWeight: 700 }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 24, color: 'var(--navy)', marginBottom: 8 }}>
          {activeTab.label}
        </h2>

        {sessionNotice && (
          <div className="alert-crimson" style={{ marginBottom: 14 }}>
            {sessionNotice}
          </div>
        )}

        {roleClosed && (
          <div className="alert-crimson" style={{ marginBottom: 14 }}>
            ⛔ 教務處目前已暫停「{activeTab.label}」，請稍後再試或聯繫管理員。
          </div>
        )}

        <div className="notice-box" style={{ marginBottom: 18, display: 'flex', gap: 9, alignItems: 'flex-start' }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{loginSettings?.loginBannerNote || activeTab.hint}</span>
        </div>

        {error && (
          <div className="alert-crimson" style={{ marginBottom: 16 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          <div className="form-field">
            <label className="form-label" htmlFor="login-identifier">
              {t('identifierLabel')}
            </label>
            <input
              id="login-identifier"
              className="input"
              type="text"
              required
              placeholder={activeTab.placeholder}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="login-password">
              {t('passwordLabel')}
            </label>
            <input
              id="login-password"
              className="input"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ marginTop: 6, padding: '11px 18px' }}
            disabled={loading || roleClosed}
          >
            <Lock size={15} />
            <span>{loading ? '驗證登入中…' : `登入（${activeTab.label}）`}</span>
            <ArrowRight size={15} />
          </button>
        </form>

        {/* Quick Demo Credentials for active role */}
        <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-hairline)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)', marginBottom: 10 }}>
            ⚡ 快速測試帳號（點擊填入{activeTab.label}）
          </div>
          <div style={{ display: 'grid', gap: 7 }}>
            {DEMO_ACCOUNTS.filter((acc) => acc.role === portalRole).map((acc) => (
              <button
                key={acc.id}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', width: '100%' }}
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword(acc.pass);
                  setError('');
                }}
              >
                <span>{acc.label}</span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  {acc.id} / {acc.pass}
                </span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
