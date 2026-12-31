import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { db } from './db.js';

export const DEFAULT_EMAIL_SETTINGS = {
  enabled: false,
  mode: 'gmail_smtp', // 'gmail_smtp' | 'gmail_api'
  fromName: process.env.EMAIL_FROM_NAME || 'NMBC 職場聖經學院',
  fromEmail: process.env.EMAIL_FROM_EMAIL || 'info@nmbc-academy.org',
  replyTo: process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM_EMAIL || 'info@nmbc-academy.org',
  siteUrl: process.env.SITE_URL || 'https://lms.nmbc-academy.org',
  smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  gmailApiUser: process.env.GMAIL_API_USER || '',
  notifyCourseOpened: true,
  notifyAssignmentGraded: true,
};

function getRawEmailSettings() {
  try {
    const row = db.prepare("SELECT value FROM system_settings WHERE key = 'email_settings'").get();
    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      return {
        ...DEFAULT_EMAIL_SETTINGS,
        ...parsed,
        smtpPort: Number(parsed.smtpPort) || DEFAULT_EMAIL_SETTINGS.smtpPort,
      };
    }
  } catch {
    // ignore malformed JSON
  }
  return { ...DEFAULT_EMAIL_SETTINGS };
}

export function getPublicEmailSettings() {
  const cfg = getRawEmailSettings();
  const hasSmtpPass = Boolean(cfg.smtpPass && String(cfg.smtpPass).trim());
  const saRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_service_account_json'").get();
  const hasServiceAccount = Boolean((saRow && saRow.value) || process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return {
    enabled: Boolean(cfg.enabled),
    mode: cfg.mode === 'gmail_api' ? 'gmail_api' : 'gmail_smtp',
    fromName: cfg.fromName || DEFAULT_EMAIL_SETTINGS.fromName,
    fromEmail: cfg.fromEmail || DEFAULT_EMAIL_SETTINGS.fromEmail,
    replyTo: cfg.replyTo || cfg.fromEmail || DEFAULT_EMAIL_SETTINGS.replyTo,
    siteUrl: cfg.siteUrl || DEFAULT_EMAIL_SETTINGS.siteUrl,
    smtpHost: cfg.smtpHost || 'smtp.gmail.com',
    smtpPort: Number(cfg.smtpPort) || 587,
    smtpUser: cfg.smtpUser || '',
    hasSmtpPass,
    gmailApiUser: cfg.gmailApiUser || '',
    hasServiceAccount,
    notifyCourseOpened: cfg.notifyCourseOpened !== false,
    notifyAssignmentGraded: cfg.notifyAssignmentGraded !== false,
  };
}

export function saveEmailSettings(patch = {}) {
  const prev = getRawEmailSettings();
  const nextPass = patch.clearSmtpPass
    ? ''
    : typeof patch.smtpPass === 'string' && patch.smtpPass.trim() !== ''
    ? patch.smtpPass.replace(/\s+/g, '')
    : prev.smtpPass;

  const merged = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : Boolean(prev.enabled),
    mode: patch.mode === 'gmail_api' ? 'gmail_api' : 'gmail_smtp',
    fromName: String(patch.fromName ?? prev.fromName ?? DEFAULT_EMAIL_SETTINGS.fromName).trim() || 'NMBC 職場聖經學院',
    fromEmail: String(patch.fromEmail ?? prev.fromEmail ?? DEFAULT_EMAIL_SETTINGS.fromEmail).trim() || 'info@nmbc-academy.org',
    replyTo: String(patch.replyTo ?? prev.replyTo ?? '').trim(),
    siteUrl: String(patch.siteUrl ?? prev.siteUrl ?? DEFAULT_EMAIL_SETTINGS.siteUrl).trim().replace(/\/+$/, '') || 'https://lms.nmbc-academy.org',
    smtpHost: String(patch.smtpHost ?? prev.smtpHost ?? 'smtp.gmail.com').trim() || 'smtp.gmail.com',
    smtpPort: Number(patch.smtpPort ?? prev.smtpPort) === 465 ? 465 : 587,
    smtpUser: String(patch.smtpUser ?? prev.smtpUser ?? '').trim(),
    smtpPass: nextPass,
    gmailApiUser: String(patch.gmailApiUser ?? prev.gmailApiUser ?? '').trim(),
    notifyCourseOpened: patch.notifyCourseOpened !== undefined ? Boolean(patch.notifyCourseOpened) : prev.notifyCourseOpened !== false,
    notifyAssignmentGraded: patch.notifyAssignmentGraded !== undefined ? Boolean(patch.notifyAssignmentGraded) : prev.notifyAssignmentGraded !== false,
  };

  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('email_settings', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(JSON.stringify(merged));

  return getPublicEmailSettings();
}

export function getRecentEmailLogs(limit = 30) {
  return db
    .prepare(`
      SELECT id, event_type, recipient_email, recipient_name, subject, status, error_message, provider, created_at
      FROM email_logs
      ORDER BY id DESC
      LIMIT ?
    `)
    .all(Math.max(1, Math.min(200, Number(limit) || 30)));
}

function logEmailAttempt({ eventType, toEmail, toName, subject, status, errorMessage = '', provider = 'gmail_smtp' }) {
  try {
    db.prepare(`
      INSERT INTO email_logs (event_type, recipient_email, recipient_name, subject, status, error_message, provider, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(eventType || 'SYSTEM'),
      String(toEmail || ''),
      String(toName || ''),
      String(subject || ''),
      String(status || 'SENT'),
      String(errorMessage || '').slice(0, 500),
      String(provider || 'gmail_smtp'),
      new Date().toISOString()
    );
  } catch (err) {
    console.error('[Mailer] Failed to write email_logs:', err.message);
  }
}

function escapeHtml(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function sanitizeHeader(val) {
  return String(val || '').replace(/[\r\n]+/g, ' ').trim();
}

function encodeMimeWord(str) {
  const s = sanitizeHeader(str);
  if (/^[\x20-\x7E]*$/.test(s)) return s;
  return `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

function formatFromHeader(fromName, fromEmail) {
  const cleanEmail = sanitizeHeader(fromEmail);
  const cleanName = sanitizeHeader(fromName);
  if (!cleanName) return cleanEmail;
  return `${encodeMimeWord(cleanName)} <${cleanEmail}>`;
}

function parseServiceAccountJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  return JSON.parse(Buffer.from(trimmed, 'base64').toString('utf8').trim());
}

async function getGmailApiAccessToken(impersonateUser) {
  const row = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_service_account_json'").get();
  const rawJson = (row && row.value) || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '';
  if (!rawJson) {
    throw new Error('尚未設定 Google Service Account JSON，請先至「Google Drive 串接設定」貼上金鑰，或改用「Google Workspace SMTP（應用程式密碼）」模式。');
  }
  const sa = parseServiceAccountJson(rawJson);
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error('Google Service Account JSON 格式不正確（缺少 client_email 或 private_key）。');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      sub: impersonateUser,
      scope: 'https://www.googleapis.com/auth/gmail.send',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  ).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`Gmail API 授權失敗 (${tokenRes.status})：${tokenJson.error_description || tokenJson.error || '請確認已在 Google 管理控制台設定網域委派與 gmail.send 範圍'}`);
  }
  return tokenJson.access_token;
}

async function sendViaGmailApi(cfg, { toEmail, subject, text, html }) {
  const impersonate = String(cfg.gmailApiUser || cfg.smtpUser || cfg.fromEmail || '').trim();
  if (!impersonate) {
    throw new Error('請填寫要授權寄信的 Google Workspace 使用者信箱（例如管理員帳號）。');
  }
  const accessToken = await getGmailApiAccessToken(impersonate);
  const boundary = `nmbc_${crypto.randomBytes(8).toString('hex')}`;
  const replyTo = sanitizeHeader(cfg.replyTo || cfg.fromEmail);
  const headers = [
    `From: ${formatFromHeader(cfg.fromName, cfg.fromEmail)}`,
    `To: ${sanitizeHeader(toEmail)}`,
    `Reply-To: ${replyTo}`,
    `Subject: ${encodeMimeWord(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text || '', 'utf8').toString('base64'),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html || '', 'utf8').toString('base64'),
    `--${boundary}--`,
  ].join('\r\n');

  const rawMessage = Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`, 'utf8').toString('base64url');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: rawMessage }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Gmail API 寄信失敗 (${res.status})：${data.error?.message || '未知錯誤'}`);
  }
  return { messageId: data.id || '' };
}

async function sendViaGmailSmtp(cfg, { toEmail, subject, text, html }) {
  if (!cfg.smtpUser || !cfg.smtpPass) {
    throw new Error('尚未填寫 Google Workspace 登入信箱或 16 碼「應用程式密碼」。');
  }
  const port = Number(cfg.smtpPort) === 465 ? 465 : 587;
  const transporter = nodemailer.createTransport({
    host: cfg.smtpHost || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });

  const info = await transporter.sendMail({
    from: { name: cfg.fromName || 'NMBC 職場聖經學院', address: cfg.fromEmail || cfg.smtpUser },
    to: toEmail,
    replyTo: cfg.replyTo || cfg.fromEmail || cfg.smtpUser,
    subject,
    text,
    html,
  });
  return { messageId: info.messageId || '' };
}

export function wrapEmailLayout({ title, badgeText, badgeBg = '#10223b', badgeColor = '#f3dfb8', bodyHtml, ctaText, ctaUrl, fromEmail, siteUrl }) {
  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f5f7;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 18px rgba(16,34,59,0.06);">
          <tr>
            <td style="background:#10223b;padding:20px;color:#ffffff;border-bottom:4px solid #d8b574;">
              <table role="presentation" cellspacing="0" cellpadding="0"><tr>
                <td width="76" valign="middle"><img src="https://lms.nmbc-academy.org/favicon-192x192.png" width="64" height="64" alt="NMBC" style="display:block;background:#fff;border-radius:12px;color:#10223b"></td>
                <td valign="middle" style="color:white">
              <div style="font-size:12px;letter-spacing:0.08em;color:#e3c58e;font-weight:700;text-transform:uppercase;">NMBC GLOBAL LMS</div>
              <div style="font-size:20px;font-weight:700;margin-top:4px;">NMBC 職場聖經學院</div></td></tr></table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 20px;overflow-wrap:anywhere;">
              ${badgeText ? `<div style="display:inline-block;padding:4px 11px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:12px;font-weight:700;margin-bottom:12px;">${escapeHtml(badgeText)}</div>` : ''}
              <h1 style="margin:0 0 14px;font-size:20px;line-height:1.4;color:#10223b;">${escapeHtml(title)}</h1>
              <div style="font-size:14.5px;line-height:1.75;color:#374151;">
                ${bodyHtml}
              </div>
              ${ctaText && ctaUrl ? `
                <div style="margin-top:24px;">
                  <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#503982;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:9px;font-weight:700;font-size:14.5px;">${escapeHtml(ctaText)}</a>
                </div>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 26px;background:#f5f3fa;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280;">
              本信件由 NMBC 職場聖經學院線上學習平台自動寄出&nbsp;&nbsp;請勿直接回覆
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function sendMail({ eventType, toEmail, toName = '', subject, text, html, forceSend = false }) {
  const cfg = getRawEmailSettings();
  const cleanTo = String(toEmail || '').trim();
  if (!isValidEmail(cleanTo)) {
    logEmailAttempt({ eventType, toEmail: cleanTo || '(無信箱)', toName, subject, status: 'SKIPPED', errorMessage: '學員未填寫有效 Email', provider: cfg.mode });
    return { ok: false, skipped: true, reason: 'Invalid recipient email' };
  }
  if (!forceSend && !cfg.enabled) {
    return { ok: false, skipped: true, reason: 'Email notifications are disabled' };
  }

  try {
    const result =
      cfg.mode === 'gmail_api'
        ? await sendViaGmailApi(cfg, { toEmail: cleanTo, subject, text, html })
        : await sendViaGmailSmtp(cfg, { toEmail: cleanTo, subject, text, html });
    logEmailAttempt({ eventType, toEmail: cleanTo, toName, subject, status: 'SENT', provider: cfg.mode });
    return { ok: true, messageId: result.messageId, provider: cfg.mode };
  } catch (err) {
    const msg = err?.message || String(err);
    logEmailAttempt({ eventType, toEmail: cleanTo, toName, subject, status: 'FAILED', errorMessage: msg, provider: cfg.mode });
    console.error(`[Mailer] ${eventType} to ${cleanTo} failed:`, msg);
    return { ok: false, error: msg, provider: cfg.mode };
  }
}

/**
 * Triggered when a course is opened for one or more students
 * (Create course with checked students, direct assign, approve application, or roster update).
 */
export function notifyCourseOpened(studentIds, courseId) {
  const cfg = getRawEmailSettings();
  if (!cfg.enabled || !cfg.notifyCourseOpened) return;
  const ids = [...new Set((Array.isArray(studentIds) ? studentIds : [studentIds]).map((n) => Number(n)).filter((n) => n > 0))];
  if (!ids.length || !courseId) return;

  const course = db
    .prepare('SELECT id, code, title_zh_tw, instructor_name, credits, category FROM courses WHERE id = ?')
    .get(Number(courseId));
  if (!course) return;

  const placeholders = ids.map(() => '?').join(',');
  const students = db
    .prepare(`SELECT id, full_name, student_code, email FROM users WHERE id IN (${placeholders}) AND role = 'student' AND status <> 'suspended' AND email_pending=0`)
    .all(...ids);

  const courseUrl = `${cfg.siteUrl}/myclass/${course.id}`;
  const subject = `【NMBC 職場聖經學院】開課通知：${course.code} ${course.title_zh_tw}`;

  for (const stu of students) {
    if (!isValidEmail(stu.email)) continue;
    const text = [
      `${stu.full_name} 同學您好：`,
      '',
      `教務處已為您開通以下課程的修課權限，現在即可登入線上教室開始上課：`,
      `• 課程代碼：${course.code}`,
      `• 課程名稱：${course.title_zh_tw}`,
      `• 授課老師：${course.instructor_name || 'NMBC 講師團'}`,
      `• 課程學分：${course.credits} 學分`,
      '',
      `立即前往教室上課：${courseUrl}`,
      '',
      `祝福您學習蒙恩！`,
      `NMBC 職場聖經學院 教務處`,
      '',
      `本信件由 NMBC 職場聖經學院線上學習平台自動寄出  請勿直接回覆`,
    ].join('\n');

    const bodyHtml = `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(stu.full_name)}</strong> 同學您好：</p>
      <p style="margin:0 0 14px;">教務處已為您正式開通以下課程的修課權限，您現在可以登入平台觀看課程影片、下載講義並繳交作業：</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px;">
        <div style="font-size:16px;font-weight:700;color:#10223b;margin-bottom:6px;">${escapeHtml(course.code)} · ${escapeHtml(course.title_zh_tw)}</div>
        <div style="font-size:13.5px;color:#475569;">
          授課老師：<strong>${escapeHtml(course.instructor_name || 'NMBC 講師團')}</strong><br/>
          課程分類：${escapeHtml(course.category || '聖經研究')} ｜ 學分數：<strong>${escapeHtml(course.credits)} 學分</strong>
        </div>
      </div>
      <p style="margin:0;color:#4b5563;">點擊下方按鈕即可直接進入線上教室上課，祝福您學習蒙恩、生命突破！</p>
    `;

    const html = wrapEmailLayout({
      title: `開課通知：${course.title_zh_tw}`,
      badgeText: '🎓 課程已開通',
      bodyHtml,
      ctaText: '進入線上教室上課 →',
      ctaUrl: courseUrl,
      fromEmail: cfg.replyTo || cfg.fromEmail,
      siteUrl: cfg.siteUrl,
    });

    sendMail({
      eventType: 'COURSE_OPENED',
      toEmail: stu.email,
      toName: stu.full_name,
      subject,
      text,
      html,
    }).catch(() => {});
  }
}

/**
 * Triggered when a teacher or admin finishes grading a student's assignment (APPROVED / NEEDS_REVISION).
 */
export function notifyAssignmentGraded({ userId, courseId, status, feedback = '', graderName = '', creditResult = null }) {
  const cfg = getRawEmailSettings();
  if (!cfg.enabled || !cfg.notifyAssignmentGraded) return;
  if (!userId || !courseId) return;

  const stu = db.prepare("SELECT id, full_name, student_code, email FROM users WHERE id = ? AND role = 'student' AND status <> 'suspended' AND email_pending=0").get(Number(userId));
  const course = db.prepare('SELECT id, code, title_zh_tw, credits FROM courses WHERE id = ?').get(Number(courseId));
  if (!stu || !course || !isValidEmail(stu.email)) return;

  const isApproved = status === 'APPROVED';
  const statusLabel = isApproved ? '已通過' : '退回補交';
  const courseUrl = `${cfg.siteUrl}/myclass/${course.id}`;
  const subject = `【NMBC 職場聖經學院】作業批改完成（${statusLabel}）：${course.code} ${course.title_zh_tw}`;
  const cleanFeedback = String(feedback || '').trim();
  const creditAwarded = Boolean(creditResult?.creditAwarded);
  const creditsEarned = creditResult?.creditsEarned ?? course.credits;

  const text = [
    `${stu.full_name} 同學您好：`,
    '',
    `您繳交的《${course.code} ${course.title_zh_tw}》課程作業已完成批改：`,
    `• 批改結果：${statusLabel}`,
    graderName ? `• 批改教師：${graderName}` : '',
    cleanFeedback ? `• 教師回饋：${cleanFeedback}` : '',
    creditAwarded ? `• 學分狀態：🎉 恭喜！本課程已自動核發 +${creditsEarned} 學分。` : '',
    '',
    `前往查看詳細回饋與修業進度：${courseUrl}`,
    '',
    `NMBC 職場聖經學院 教務處`,
    '',
    `本信件由 NMBC 職場聖經學院線上學習平台自動寄出  請勿直接回覆`,
  ]
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n');

  const bodyHtml = `
    <p style="margin:0 0 12px;"><strong>${escapeHtml(stu.full_name)}</strong> 同學您好：</p>
    <p style="margin:0 0 14px;">您於 <strong>${escapeHtml(course.code)} · ${escapeHtml(course.title_zh_tw)}</strong> 繳交的課程作業已完成批改，結果如下：</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px;">
      <div style="margin-bottom:8px;">
        批改結果：<strong style="color:${isApproved ? '#0f766e' : '#b91c1c'};">${isApproved ? '✅ 通過' : '↩️ 退回補交'}</strong>
        ${graderName ? `<span style="color:#64748b;font-size:13px;">　｜　批改教師：${escapeHtml(graderName)}</span>` : ''}
      </div>
      ${cleanFeedback ? `
        <div style="background:#ffffff;border-left:3px solid ${isApproved ? '#0f766e' : '#d97706'};padding:10px 12px;border-radius:6px;font-size:13.5px;color:#334155;white-space:pre-wrap;">${escapeHtml(cleanFeedback)}</div>
      ` : '<div style="font-size:13px;color:#64748b;">教師未另填寫文字回饋。</div>'}
    </div>
    ${creditAwarded ? `
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:11px 14px;color:#065f46;font-size:14px;font-weight:600;margin-bottom:14px;">
        🎉 恭喜您！本課程已符合修業條件並自動核發 +${escapeHtml(creditsEarned)} 學分，可至「修業成績單」查看最新進度。
      </div>
    ` : !isApproved ? `
      <p style="margin:0;color:#4b5563;">請依據老師的回饋意見修正作業內容，並登入課程教室重新繳交。</p>
    ` : ''}
  `;

  const html = wrapEmailLayout({
    title: `作業批改完成（${statusLabel}）`,
    badgeText: isApproved ? '✅ 作業已通過' : '↩️ 作業需補交',
    badgeBg: isApproved ? '#d1fae5' : '#fee2e2',
    badgeColor: isApproved ? '#065f46' : '#991b1b',
    bodyHtml,
    ctaText: isApproved ? '查看回饋與修業成績 →' : '前往教室重新繳交作業 →',
    ctaUrl: courseUrl,
    fromEmail: cfg.replyTo || cfg.fromEmail,
    siteUrl: cfg.siteUrl,
  });

  sendMail({
    eventType: 'ASSIGNMENT_GRADED',
    toEmail: stu.email,
    toName: stu.full_name,
    subject,
    text,
    html,
  }).catch(() => {});
}

export async function sendTestEmail(toEmail) {
  const cfg = getRawEmailSettings();
  const subject = '【NMBC 職場聖經學院】Google Workspace 官方通知信測試成功';
  const nowStr = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
  const text = `恭喜！NMBC 職場聖經學院 LMS 系統已成功透過 Google Workspace（${cfg.mode === 'gmail_api' ? 'Gmail API' : 'SMTP'}）寄出官方通知信。\n\n寄件人：${cfg.fromName} <${cfg.fromEmail}>\n測試時間（台北）：${nowStr}\n網站連結：${cfg.siteUrl}\n\n本信件由 NMBC 職場聖經學院線上學習平台自動寄出  請勿直接回覆`;
  const bodyHtml = `
    <p style="margin:0 0 12px;">恭喜！您的 NMBC 職場聖經學院 LMS 系統已成功連線 <strong>Google Workspace</strong> 並寄出官方通知信。</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;font-size:13.5px;color:#334155;">
      <div><strong>寄件人顯示：</strong>${escapeHtml(cfg.fromName)} &lt;${escapeHtml(cfg.fromEmail)}&gt;</div>
      <div><strong>回覆信箱（Reply-To）：</strong>${escapeHtml(cfg.replyTo || cfg.fromEmail)}</div>
      <div><strong>寄信模式：</strong>${cfg.mode === 'gmail_api' ? 'Google Workspace Gmail API (HTTPS 443)' : `Google Workspace SMTP (${escapeHtml(cfg.smtpHost)}:${escapeHtml(cfg.smtpPort)})`}</div>
      <div><strong>測試時間（台北）：</strong>${escapeHtml(nowStr)}</div>
    </div>
    <p style="margin:14px 0 0;color:#4b5563;">啟用後，未來在「開課（指派／核准／建課勾選學員）」與「教師批改完成作業」時，系統都會自動發信提醒學員。</p>
  `;
  const html = wrapEmailLayout({
    title: 'Google Workspace 官方郵件連線測試成功',
    badgeText: '📧 測試通知信',
    badgeBg: '#d1fae5',
    badgeColor: '#065f46',
    bodyHtml,
    ctaText: '開啟 NMBC LMS 平台 →',
    ctaUrl: cfg.siteUrl,
    fromEmail: cfg.replyTo || cfg.fromEmail,
    siteUrl: cfg.siteUrl,
  });

  return sendMail({
    eventType: 'TEST',
    toEmail,
    toName: '管理員測試',
    subject,
    text,
    html,
    forceSend: true,
  });
}

export function sendEmailCode(toEmail,code) {
  const subject='【NMBC 職場聖經學院】變更 Email 驗證碼';
  const text='變更信箱驗證碼為 '+code+'，10 分鐘內有效。請勿提供給他人。若非本人申請，請忽略此信。';
  const html=wrapEmailLayout({title:'確認新的登入信箱',badgeText:'帳號安全',
    bodyHtml:'<p>請回到學習平台輸入下方驗證碼，完成信箱變更。</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#503982">'+escapeHtml(code)+'</p><p>10 分鐘內有效，請勿提供給他人。若非本人申請，請忽略此信。</p>'});
  return sendMail({eventType:'email_change',toEmail,subject,text,html});
}
