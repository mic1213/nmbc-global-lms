import React, { useEffect, useState } from 'react';
import { Lock, ArrowRight, Info } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, setStoredToken } from '../utils/api.js';
import { applyLayoutMode, getSavedLayoutMode } from '../utils/layoutMode.js';

const STAFF_TABS = [
  {
    role: 'admin',
    label: '🛡️ 管理員登入',
    placeholder: '管理員 Email（如 admin@meridian-lms.edu）',
    hint: '教務管理後台（/staff-cms）：控管學籍、畢業學分、33 門課表、Google Drive 加密影片、實體面授與帳號設定。',
  },
  {
    role: 'teacher',
    label: '👨‍🏫 教師登入',
    placeholder: '教師編號（如 TCH-2026-001）或 Email',
    hint: '授課教師專屬入口（/staff-cms）：登入後直接進入「作業批改與教師回饋系統」。',
  },
];

const STUDENT_TAB = {
  role: 'student',
  label: '🎓 學員登入',
  placeholder: '學號（如 STD-2026-001）或 Email',
  hint: '全球學員專屬入口（/login）：支援學士生／碩士生／旁聽生，具單一裝置登入保護與跨時區學習紀錄。',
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
  const [layoutMode, setLayoutMode] = useState(() => getSavedLayoutMode());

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

  const handleLayoutChange = (e) => {
    const next = applyLayoutMode(e.target.value);
    setLayoutMode(next);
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

  const layoutLabels =
    lang === 'en' ? ['Auto', 'Desktop', 'Mobile'] : lang === 'zh-CN' ? ['自动', '电脑版', '手机版'] : ['自動', '電腦版', '手機版'];

  return (
    <div className="login-page">
      {/* Left Redesigned Skyline + Golden Cross Hero */}
      <section className="login-hero">
        <div>
          <div className="flex-gap" style={{ marginBottom: 28 }}>
            <img
              src="/nmbc-logo.png"
              alt="NMBC Logo"
              style={{
                width: 46,
                height: 46,
                objectFit: 'contain',
                borderRadius: 10,
                background: '#fff',
                padding: 4,
              }}
            />
            <div>
              <div className="serif" style={{ fontFamily: 'var(--font-serif)', fontSize: 20, fontWeight: 700, color: '#fff' }}>
                {t('brand')}
              </div>
              <div style={{ fontSize: 11.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#cbd5e1' }}>
                {isStaff ? 'STAFF & FACULTY CMS PORTAL' : t('brandSub')}
              </div>
            </div>
          </div>

          <h1 className="serif" style={{ color: '#fff', marginBottom: 14 }}>
            {isStaff ? (
              <>
                教務管理與<em>教師</em>
                <br />
                專屬後台入口<em>。</em>
              </>
            ) : (
              <>
                扎根聖經<em>，</em>
                <br />
                活出職場影響力<em>。</em>
              </>
            )}
          </h1>
          <p style={{ color: '#f5d89d', letterSpacing: '0.2em', fontWeight: 600 }}>
            {isStaff ? 'STAFF CMS · /staff-cms' : 'FAITH　×　WORK'}
          </p>
        </div>
      </section>

      {/* Right Clean White Sign-In Panel */}
      <main className="login-form-panel">
        <div style={{ maxWidth: 460, width: '100%', margin: '0 auto' }}>
          <div className="flex-between" style={{ marginBottom: 20, flexWrap: 'wrap', gap: 8 }}>
            <span className={`badge ${isStaff ? 'badge-gold' : 'badge-navy'}`}>
              {isStaff ? '🛡️ 教務與教師後台 · /staff-cms' : '🎓 NMBC 學員專屬入口 · /login'}
            </span>
            <div className="flex-gap">
              <select
                className="layout"
                aria-label="版面切換"
                value={layoutMode}
                onChange={handleLayoutChange}
              >
                {['auto', 'desktop', 'mobile'].map((m, i) => (
                  <option key={m} value={m}>
                    {lang === 'en' ? 'View' : '版面'} · {layoutLabels[i]}
                  </option>
                ))}
              </select>
              <div className="lang-switcher">
                {[
                  { code: 'zh-TW', label: '繁體' },
                  { code: 'zh-CN', label: '简体' },
                  { code: 'en', label: 'EN' },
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
                  data-login-tab={tab.role}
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
              style={{ marginTop: 6, padding: '11px 18px', width: '100%', justifyContent: 'center' }}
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

          {/* Quick Demo Credentials (only shown on localhost or ?demo=1) */}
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
        </div>
      </main>
    </div>
  );
}
