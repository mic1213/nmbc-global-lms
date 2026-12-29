import React, { useEffect, useState } from 'react';
import { Mail, Send, CheckCircle2, AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { formatDateTimeInTz } from '../utils/timezone.js';

export default function EmailSettingsPanel({ user }) {
  const [settings, setSettings] = useState({
    enabled: false,
    mode: 'gmail_smtp',
    fromName: 'NMBC 職場聖經學院',
    fromEmail: 'info@nmbc-academy.org',
    replyTo: 'info@nmbc-academy.org',
    siteUrl: 'https://lms.nmbc-academy.org',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpUser: '',
    hasSmtpPass: false,
    gmailApiUser: '',
    hasServiceAccount: false,
    notifyCourseOpened: true,
    notifyAssignmentGraded: true,
  });
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [logs, setLogs] = useState([]);
  const [testEmail, setTestEmail] = useState(user?.email || '');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    try {
      const res = await apiFetch('/api/admin/email-settings');
      if (res.settings) setSettings(res.settings);
      setLogs(res.logs || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const payload = {
        ...settings,
        ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
      };
      const res = await apiFetch('/api/admin/email-settings', {
        method: 'PUT',
        body: payload,
      });
      if (res.settings) setSettings(res.settings);
      setSmtpPassInput('');
      setNotice('✅ 已儲存 Google Workspace 官方通知信設定！建議立即寄出一封測試信確認連線。');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearPassword = async () => {
    if (!confirm('確定清除已儲存的 Google 應用程式密碼？')) return;
    setNotice('');
    setError('');
    try {
      const res = await apiFetch('/api/admin/email-settings', {
        method: 'PUT',
        body: { clearSmtpPass: true },
      });
      if (res.settings) setSettings(res.settings);
      setSmtpPassInput('');
      setNotice('已清除已儲存的應用程式密碼。');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!testEmail.trim()) return;
    setTesting(true);
    setNotice('');
    setError('');
    try {
      const res = await apiFetch('/api/admin/email-settings/test', {
        method: 'POST',
        body: { toEmail: testEmail.trim() },
      });
      if (res.logs) setLogs(res.logs);
      setNotice(`✅ 測試信已成功寄出至 ${testEmail.trim()}！請檢查該信箱收件匣。`);
    } catch (err) {
      setError(err.message);
      await loadAll();
    } finally {
      setTesting(false);
    }
  };

  const eventLabel = (t) =>
    t === 'COURSE_OPENED'
      ? { text: '🎓 開課通知', cls: 'badge-navy' }
      : t === 'ASSIGNMENT_GRADED'
      ? { text: '📝 作業批改完成', cls: 'badge-gold' }
      : { text: '🧪 測試信', cls: 'badge-neutral' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {notice && (
        <div className="alert-emerald flex-gap">
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="alert-crimson flex-gap" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '12px 16px', borderRadius: 10 }}>
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Setup Guide for Google Workspace (Zero Extra Seat Fee) */}
      <details className="card card-pad" open={!settings.enabled}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 15.5, color: 'var(--navy)' }}>
          📘 Google Workspace（零人頭費）設定 4 步驟教學（使用 ntcakingdom.org ＋ 次要網域 nmbc-academy.org）
        </summary>
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, lineHeight: 1.7, color: 'var(--ink-secondary)' }}>
          <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg-inset)' }}>
            <strong>步驟 1：加入次要網域 <code>nmbc-academy.org</code>（\$0）</strong>
            <div>登入 <code>admin.google.com</code> → <strong>帳戶 → 網域 → 管理網域 → 新增網域</strong> → 選「<strong>次要網域（Secondary domain）</strong>」並輸入 <code>nmbc-academy.org</code>，依提示於網域商補上 TXT 驗證碼與 Google MX／SPF／DKIM 記錄。</div>
          </div>
          <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg-inset)' }}>
            <strong>步驟 2：建立「Google 群組」<code>info@nmbc-academy.org</code> 收學員回信（\$0 人頭費）</strong>
            <div>在 <code>admin.google.com</code> → <strong>目錄 → 群組 → 建立群組</strong>，信箱設為 <code>info@nmbc-academy.org</code>，將管理員與秘書加入成員，並開啟「協作收件匣」與「允許外部寄信至群組」。未來就算升級 Google Workspace 付費版也不會多收人頭費。</div>
          </div>
          <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg-inset)' }}>
            <strong>步驟 3：在現有管理員 Gmail 綁定「選擇寄件地址」<code>info@nmbc-academy.org</code></strong>
            <div>用任一位現有同工帳號（例如 <code>xxx@ntcakingdom.org</code>）開啟 Gmail → <strong>設定 → 帳戶 →「選擇寄件地址」→ 新增另一個電子郵件地址</strong>，名稱填 <code>NMBC 職場聖經學院</code>、信箱填 <code>info@nmbc-academy.org</code>，輸入寄到群組的驗證碼即可代表此信箱發信。</div>
          </div>
          <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg-inset)' }}>
            <strong>步驟 4：產生 16 碼「應用程式密碼」並填入下方表單</strong>
            <div>用該位同工帳號開啟 Google 帳戶 → <strong>安全性 → 開啟「兩步驟驗證」→ 搜尋「應用程式密碼」</strong> → 建立一組命名為 <code>NMBC LMS</code> 的 16 碼密碼，貼入下方「Google 應用程式密碼」欄位並按儲存、測試寄信即可！</div>
            <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--ink-muted)' }}>
              💡 提醒：若 Hetzner 主機封鎖 SMTP Port 587／465 導致連線逾時，可於下方切換為「<strong>Google Workspace Gmail API（HTTPS 443）</strong>」，直接走 443 埠、完全不受防火牆影響。
            </div>
          </div>
        </div>
      </details>

      {/* Main Config Form */}
      <form className="card card-pad" onSubmit={handleSave}>
        <div className="flex-between" style={{ marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ fontSize: 17, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Mail size={18} /> Google Workspace 官方郵件通知設定
            </h3>
            <p className="text-secondary" style={{ fontSize: 13, marginTop: 3 }}>
              每日免費額度 2,000 封；開課與作業批改完成時自動由 <code>{settings.fromEmail}</code> 寄發提醒給學員。
            </p>
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? '儲存中…' : '💾 儲存郵件設定'}
          </button>
        </div>

        {/* Toggle Switches */}
        <div className="form-grid" style={{ gap: 12, marginBottom: 18 }}>
          <label className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: settings.enabled ? '#f3fbf7' : 'var(--bg-inset)', borderColor: settings.enabled ? '#bbf7d0' : undefined }}>
            <input
              type="checkbox"
              checked={Boolean(settings.enabled)}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              style={{ marginTop: 3 }}
            />
            <div>
              <strong>✅ 啟用官方自動郵件通知（總開關）</strong>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                開啟後，系統會在觸發條件達成時自動透過 Google Workspace 寄信給學員。
              </div>
            </div>
          </label>

          <div className="card" style={{ padding: '12px 14px', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="flex-gap" style={{ cursor: 'pointer', fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={Boolean(settings.notifyCourseOpened)}
                onChange={(e) => setSettings({ ...settings, notifyCourseOpened: e.target.checked })}
              />
              <span><strong>🎓 開課通知信</strong>（建課勾選學員／指派課程／核准選課申請）</span>
            </label>
            <label className="flex-gap" style={{ cursor: 'pointer', fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={Boolean(settings.notifyAssignmentGraded)}
                onChange={(e) => setSettings({ ...settings, notifyAssignmentGraded: e.target.checked })}
              />
              <span><strong>📝 作業批改完成通知信</strong>（教師／管理員評定通過或退回補交）</span>
            </label>
          </div>
        </div>

        {/* Sender & Site Info */}
        <div className="form-grid" style={{ gap: 14, marginBottom: 18 }}>
          <div className="form-field">
            <label className="form-label">寄件人顯示名稱 *</label>
            <input
              className="input"
              required
              value={settings.fromName}
              onChange={(e) => setSettings({ ...settings, fromName: e.target.value })}
              placeholder="NMBC 職場聖經學院"
            />
          </div>
          <div className="form-field">
            <label className="form-label">官方寄件信箱（From）*</label>
            <input
              className="input mono"
              type="email"
              required
              value={settings.fromEmail}
              onChange={(e) => setSettings({ ...settings, fromEmail: e.target.value })}
              placeholder="info@nmbc-academy.org"
            />
          </div>
          <div className="form-field">
            <label className="form-label">學員回覆信箱（Reply-To）</label>
            <input
              className="input mono"
              type="email"
              value={settings.replyTo}
              onChange={(e) => setSettings({ ...settings, replyTo: e.target.value })}
              placeholder="info@nmbc-academy.org"
            />
          </div>
          <div className="form-field">
            <label className="form-label">LMS 正式網站網址（信內按鈕連結）</label>
            <input
              className="input mono"
              type="url"
              value={settings.siteUrl}
              onChange={(e) => setSettings({ ...settings, siteUrl: e.target.value })}
              placeholder="https://lms.nmbc-academy.org"
            />
          </div>
        </div>

        {/* Delivery Mode Selector */}
        <div style={{ paddingTop: 14, borderTop: '1px solid var(--border-hairline)' }}>
          <div className="form-field" style={{ marginBottom: 14 }}>
            <label className="form-label">Google Workspace 寄信連線方式</label>
            <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${settings.mode === 'gmail_smtp' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSettings({ ...settings, mode: 'gmail_smtp' })}
              >
                🔑 模式 A：Google SMTP（應用程式密碼・最簡單）
              </button>
              <button
                type="button"
                className={`btn btn-sm ${settings.mode === 'gmail_api' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSettings({ ...settings, mode: 'gmail_api' })}
              >
                <ShieldCheck size={14} /> 模式 B：Gmail API（HTTPS 443・不怕封 SMTP Port）
              </button>
            </div>
          </div>

          {settings.mode === 'gmail_smtp' ? (
            <div className="form-grid" style={{ gap: 14 }}>
              <div className="form-field">
                <label className="form-label">Google Workspace 登入帳號（SMTP User）*</label>
                <input
                  className="input mono"
                  type="email"
                  value={settings.smtpUser}
                  onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
                  placeholder="例如：admin@ntcakingdom.org"
                />
                <div className="text-muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                  填寫已綁定 <code>info@nmbc-academy.org</code> 寄件別名的現有 Google Workspace 帳號（不需另開人頭）。
                </div>
              </div>
              <div className="form-field">
                <label className="form-label">
                  Google 16 碼「應用程式密碼」{settings.hasSmtpPass ? '（已儲存，留空維持原密碼）' : ' *'}
                </label>
                <div className="flex-gap">
                  <input
                    className="input mono"
                    type="password"
                    autoComplete="new-password"
                    value={smtpPassInput}
                    onChange={(e) => setSmtpPassInput(e.target.value)}
                    placeholder={settings.hasSmtpPass ? '••••••••••••••••（如需更換再輸入）' : '貼上 16 碼應用程式密碼（自動忽略空白）'}
                  />
                  {settings.hasSmtpPass && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearPassword}>
                      清除
                    </button>
                  )}
                </div>
              </div>
              <div className="form-field">
                <label className="form-label">SMTP 主機</label>
                <input
                  className="input mono"
                  value={settings.smtpHost}
                  onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label className="form-label">SMTP 連接埠（Port）</label>
                <select
                  className="select mono"
                  value={String(settings.smtpPort)}
                  onChange={(e) => setSettings({ ...settings, smtpPort: Number(e.target.value) })}
                >
                  <option value="587">587（STARTTLS，推薦）</option>
                  <option value="465">465（SSL/TLS）</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="form-grid" style={{ gap: 14 }}>
              <div className="form-field full">
                <div className={`badge ${settings.hasServiceAccount ? 'badge-emerald' : 'badge-gold'}`} style={{ marginBottom: 8 }}>
                  {settings.hasServiceAccount
                    ? '✅ 已偵測到 Google Service Account JSON（沿用 Drive 串接金鑰）'
                    : '⚠️ 尚未上傳 Service Account JSON，請先至「Google Drive 串接設定」頁貼上金鑰'}
                </div>
                <label className="form-label">授權代理寄信的 Google Workspace 使用者信箱（Subject）*</label>
                <input
                  className="input mono"
                  type="email"
                  value={settings.gmailApiUser}
                  onChange={(e) => setSettings({ ...settings, gmailApiUser: e.target.value })}
                  placeholder="例如：admin@ntcakingdom.org"
                />
                <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  需在 <code>admin.google.com</code> → 安全性 → API 控制項 → 網域範圍委派，授權該 Service Account Client ID 具備 <code>https://www.googleapis.com/auth/gmail.send</code> 權限。
                </div>
              </div>
            </div>
          )}
        </div>
      </form>

      {/* One-Click Test Email Box */}
      <form className="card card-pad" onSubmit={handleSendTest}>
        <h3 style={{ fontSize: 16, color: 'var(--navy)', marginBottom: 8 }}>🧪 一鍵寄送測試信</h3>
        <p className="text-secondary" style={{ fontSize: 13, marginBottom: 12 }}>
          請先按上方「儲存郵件設定」，再輸入您自己的信箱發送測試信，立即確認寄件人是否正確顯示為 <code>{settings.fromName} &lt;{settings.fromEmail}&gt;</code>。
        </p>
        <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
          <input
            className="input mono"
            type="email"
            required
            style={{ maxWidth: 320 }}
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="輸入接收測試信的 Email…"
          />
          <button type="submit" className="btn btn-emerald" disabled={testing}>
            <Send size={14} /> {testing ? '寄送中…' : '立即發送測試信'}
          </button>
        </div>
      </form>

      {/* Delivery Logs Table */}
      <div className="card">
        <div className="card-pad flex-between" style={{ paddingBottom: 12 }}>
          <h3 style={{ fontSize: 16 }}>📋 最近 30 筆官方郵件寄送紀錄</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            <RefreshCw size={13} /> 重新整理
          </button>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>時間</th>
                <th>類型</th>
                <th>收件人</th>
                <th>主旨</th>
                <th>狀態</th>
                <th>備註／錯誤訊息</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                    尚無寄信紀錄。儲存設定後可先發送一封測試信！
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const ev = eventLabel(log.event_type);
                  return (
                    <tr key={log.id}>
                      <td className="mono text-muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                        {formatDateTimeInTz(log.created_at, user?.timezone || 'Asia/Taipei', 'zh-TW')}
                      </td>
                      <td>
                        <span className={`badge ${ev.cls}`}>{ev.text}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{log.recipient_name || '—'}</div>
                        <div className="mono text-muted" style={{ fontSize: 11.5 }}>{log.recipient_email}</div>
                      </td>
                      <td style={{ fontSize: 13, maxWidth: 260 }}>{log.subject}</td>
                      <td>
                        <span className={`badge ${log.status === 'SENT' ? 'badge-emerald' : log.status === 'FAILED' ? 'badge-crimson' : 'badge-neutral'}`}>
                          {log.status === 'SENT' ? '✓ 已寄出' : log.status === 'FAILED' ? '✕ 失敗' : '略過'}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: log.status === 'FAILED' ? 'var(--crimson)' : 'var(--ink-muted)', maxWidth: 260 }}>
                        {log.error_message || (log.provider === 'gmail_api' ? 'Gmail API (443)' : 'Google SMTP')}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
