import React, { useState } from 'react';
import { Lock, Globe, ShieldCheck, ArrowRight, Info } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, setStoredToken } from '../utils/api.js';

const DEMO_ACCOUNTS = [
  { label: '🛡️ 教務管理員 (Admin)', id: 'admin@meridian-lms.edu', pass: 'admin123', tag: '教務後台' },
  { label: '👨‍🏫 采靈博士牧師 (授課教師)', id: 'teacher@nmbc-lms.edu', pass: 'teacher123', tag: '教師系統' },
  { label: '🇹🇼 林佳穎 (台北・學士生)', id: 'STD-2026-001', pass: 'student123', tag: '學士生' },
  { label: '🇺🇸 Emily Chen (紐約・碩士生)', id: 'STD-2026-002', pass: 'student123', tag: '碩士生' },
  { label: '🇦🇪 Layla Al-Mansoor (杜拜・碩士生)', id: 'STD-2026-004', pass: 'student123', tag: '碩士生' },
  { label: '🇨🇳 张明远 (上海・旁聽生)', id: 'STD-2026-007', pass: 'student123', tag: '旁聽生' },
];

export default function LoginPage({ onLoginSuccess, sessionNotice = '' }) {
  const { lang, setLang, t } = useI18n();
  const [identifier, setIdentifier] = useState('STD-2026-001');
  const [password, setPassword] = useState('student123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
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
            <span>AES-128 加密 HLS 分片防下載 ＋ 動態學號浮水印 ＋ 防快轉精準追蹤</span>
          </div>
          <div className="flex-gap">
            <Globe size={16} color="#e5c896" />
            <span>單一裝置防共用帳號，零 Google CDN 前端阻擋，全球與中國大陸學員皆可上課</span>
          </div>
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="login-form-panel">
        <div className="flex-between" style={{ marginBottom: 28 }}>
          <span className="badge badge-navy">NMBC Academic Portal</span>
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

        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 26, color: 'var(--navy)', marginBottom: 10 }}>
          {t('loginTitle')}
        </h2>

        {sessionNotice && (
          <div className="alert-crimson" style={{ marginBottom: 14 }}>
            {sessionNotice}
          </div>
        )}

        <div className="notice-box" style={{ marginBottom: 22, display: 'flex', gap: 9, alignItems: 'flex-start' }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{t('loginNotice')}</span>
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
              placeholder={t('identifierPlaceholder')}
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

          <button type="submit" className="btn btn-primary" style={{ marginTop: 6, padding: '11px 18px' }} disabled={loading}>
            <Lock size={15} />
            {loading ? t('signingIn') : t('signInBtn')}
            <ArrowRight size={15} />
          </button>
        </form>

        {/* Quick Demo Switcher */}
        <div style={{ marginTop: 28, paddingTop: 20, borderTop: '1px solid var(--border-hairline)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 10 }}>
            {t('demoAccountsTitle')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', width: '100%' }}
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword(acc.pass);
                }}
              >
                <span>{acc.label}</span>
                <span className="mono text-muted" style={{ fontSize: 11.5 }}>
                  {acc.id} · {acc.tag}
                </span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
