import React, { useEffect, useState } from 'react';
import { Lock, Globe, ShieldCheck, ArrowRight, Info, Shield, GraduationCap } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, setStoredToken } from '../utils/api.js';

const STAFF_TABS = [
  {
    role: 'admin',
    label: '🛡️ 管理員登入',
    placeholder: '管理員 Email（如 admin@nmbc-academy.org）',
    hint: '教務管理後台：控管學籍、畢業學分、33 門課表、Google Drive 加密影片、實體面授與帳號設定。',
  },
  {
    role: 'teacher',
    label: '👨‍🏫 教師登入',
    placeholder: '教師編號（如 TCH-2026-001）或 Email',
    hint: '授課教師專屬入口：登入後直接進入「作業批改與教師回饋系統」。',
  },
];

const STUDENT_TAB = {
  role: 'student',
  label: '🎓 學員登入',
  placeholder: '學號（如 STD-2026-001）或 Email',
  hint: '全球學員專屬入口：支援學士生／碩士生／旁聽生，具單一裝置登入保護與跨時區學習紀錄。',
};

const DEMO_ACCOUNTS = [
  { role: 'student', label: '🇹🇼 林佳穎 (台北・學士生)', id: 'STD-2026-001', pass: 'student123' },
  { role: 'student', label: '🇺🇸 Emily Chen (紐約・碩士生)', id: 'STD-2026-002', pass: 'student123' },
  { role: 'student', label: '🇦🇪 Layla Al-Mansoor (杜拜・碩士生)', id: 'STD-2026-004', pass: 'student123' },
  { role: 'student', label: '🇨🇳 张明远 (上海・旁聽生)', id: 'STD-2026-007', pass: 'student123' },
  { role: 'teacher', label: '👨‍🏫 采靈博士牧師 (授課教師)', id: 'teacher@nmbc-lms.edu', pass: 'teacher123' },
  { role: 'admin', label: '🛡️ 教務總管理員 (Admin)', id: 'admin@meridian-lms.edu', pass: 'admin123' },
];

export default function LoginPage({ portalMode = 'student', onLoginSuccess, sessionNotice = '', onNavigatePath }) {
  const isStaff = portalMode === 'staff';
  const { lang, setLang, t } = useI18n();
  const [portalRole, setPortalRole] = useState(isStaff ? 'admin' : 'student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginSettings, setLoginSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const showDemoHelpers =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('demo') === '1' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  useEffect(() => {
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

  const activeTab = isStaff
    ? STAFF_TABS.find((x) => x.role === portalRole) || STAFF_TABS[0]
    : STUDENT_TAB;

  const handleSelectStaffRole = (role) => {
    setPortalRole(role);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const effectiveRole = isStaff ? portalRole : 'student';
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { identifier, password, portalRole: effectiveRole },
      });
      setStoredToken(data.token);
      if (data.user?.preferred_lang) {
        setLang(data.user.preferred_lang);
      }
      onLoginSuccess(data.user);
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
                {isStaff ? 'STAFF & FACULTY CMS PORTAL' : t('brandSub')}
              </div>
            </div>
          </div>

          <h1>{isStaff ? '教務管理與授課教師系統' : t('loginTitle')}</h1>
          <p style={{ marginTop: 14, color: '#d5dfec', fontSize: 16, maxWidth: 460, lineHeight: 1.7 }}>
            {isStaff
              ? 'NMBC 職場聖經學院內部教務與教師工作台：管理 33 門課程與 Google Drive 加密影片、核准選課、設定實體面授點名、批改學員作業與填寫教師回饋。'
              : t('loginSubtitle')}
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
          {isStaff ? (
            <>
              <div className="flex-gap">
                <Shield size={16} color="#e5c896" />
                <span>僅限授權之教務管理員與授課教師登入（獨立後台入口 /staff-cms）</span>
              </div>
              <div className="flex-gap">
                <ShieldCheck size={16} color="#e5c896" />
                <span>支援 Google 共用雲端硬碟私有加密轉檔、作業批改與三角色安全規則設定</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex-gap">
                <GraduationCap size={16} color="#e5c896" />
                <span>學員專屬學習入口・自動紀錄觀看與閱讀時數、即時追蹤修業學分</span>
              </div>
              <div className="flex-gap">
                <Globe size={16} color="#e5c896" />
                <span>單一裝置登入保護、自動對應各地時區，全球學員皆可隨時線上修課</span>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="login-form-panel">
        <div className="flex-between" style={{ marginBottom: 20 }}>
          <span className={`badge ${isStaff ? 'badge-gold' : 'badge-navy'}`}>
            {isStaff ? '🛡️ 教務與教師後台 · Staff CMS' : '🎓 NMBC 學員專屬入口'}
          </span>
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

        {/* Staff-only 2-Tab Switcher (Admin / Teacher) */}
        {isStaff && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: 10,
              marginBottom: 18,
            }}
          >
            {STAFF_TABS.map((tab) => (
              <button
                key={tab.role}
                type="button"
                onClick={() => handleSelectStaffRole(tab.role)}
                className={`btn btn-sm ${portalRole === tab.role ? 'btn-primary' : 'btn-secondary'}`}
                style={{ justifyContent: 'center', padding: '10px 12px', fontWeight: 700 }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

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
          <span>{!isStaff && loginSettings?.loginBannerNote ? loginSettings.loginBannerNote : activeTab.hint}</span>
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
              autoComplete="username"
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
              autoComplete="current-password"
              required
              placeholder="請輸入密碼"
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

        {/* Subtle return link on Staff CMS only (never exposed on Student /login) */}
        {isStaff && (
          <div style={{ marginTop: 18, textAlign: 'center' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}
              onClick={() => onNavigatePath && onNavigatePath('/login')}
            >
              ← 切換回學員登入入口（/login）
            </button>
          </div>
        )}

        {/* Quick Demo Credentials (only shown on localhost or ?demo=1, never exposed to live production students) */}
        {showDemoHelpers && (
          <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-hairline)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)', marginBottom: 10 }}>
              ⚡ 測試模式快速帶入（{activeTab.label}）
            </div>
            <div style={{ display: 'grid', gap: 7 }}>
              {DEMO_ACCOUNTS.filter((acc) => acc.role === (isStaff ? portalRole : 'student')).map((acc) => (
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
        )}
      </main>
    </div>
  );
}
