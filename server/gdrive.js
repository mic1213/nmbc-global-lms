import fs from 'node:fs';
import crypto from 'node:crypto';
import { db } from './db.js';

/**
 * Extracts a Google Drive File ID from any common Drive sharing URL or raw File ID.
 * Supports:
 * - https://drive.google.com/file/d/<ID>/view?usp=sharing
 * - https://drive.google.com/open?id=<ID>
 * - https://drive.google.com/uc?id=<ID>&export=download
 * - Raw 15-60 char Drive File ID
 */
export function extractGoogleDriveFileId(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /\/d\/([a-zA-Z0-9_-]{10,})/,
  ];
  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match && match[1]) return match[1];
  }
  if (/^[a-zA-Z0-9_-]{15,80}$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function buildDriveEmbedUrl(fileId) {
  if (!fileId) return '';
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

/**
 * Resolves a Google Drive OAuth2 Access Token from:
 * 1) Environment variable GOOGLE_DRIVE_ACCESS_TOKEN
 * 2) Service Account JSON (GOOGLE_SERVICE_ACCOUNT_JSON or system_settings)
 * 3) Connected plugin token file if explicitly enabled via GOOGLE_DRIVE_TOKEN_FILE
 */
let cachedSaToken = { token: '', expiresAt: 0, clientEmail: '' };

function parseServiceAccountJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  // Support base64-encoded JSON for PaaS / Docker .env convenience
  const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
  return JSON.parse(decoded);
}

async function getServiceAccountAccessToken(saJsonString) {
  const now = Math.floor(Date.now() / 1000);
  const sa = parseServiceAccountJson(saJsonString);
  if (
    cachedSaToken.token &&
    cachedSaToken.clientEmail === sa.client_email &&
    cachedSaToken.expiresAt > now + 60
  ) {
    return { token: cachedSaToken.token, clientEmail: sa.client_email };
  }
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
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
  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status})`);
  }
  const data = await tokenRes.json();
  cachedSaToken = {
    token: data.access_token,
    expiresAt: now + (data.expires_in || 3500),
    clientEmail: sa.client_email || '',
  };
  return { token: data.access_token, clientEmail: sa.client_email || '' };
}

export async function getDriveAccessToken() {
  if (process.env.GOOGLE_DRIVE_ACCESS_TOKEN) {
    return { token: process.env.GOOGLE_DRIVE_ACCESS_TOKEN, source: 'env_access_token', serviceAccountEmail: '' };
  }

  const envSa = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64;
  if (envSa) {
    const { token, clientEmail } = await getServiceAccountAccessToken(envSa);
    return { token, source: 'env_service_account', serviceAccountEmail: clientEmail };
  }

  const settingRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_service_account_json'").get();
  if (settingRow && settingRow.value && settingRow.value.trim().startsWith('{')) {
    const { token, clientEmail } = await getServiceAccountAccessToken(settingRow.value);
    return { token, source: 'db_service_account', serviceAccountEmail: clientEmail };
  }

  if (process.env.GOOGLE_DRIVE_TOKEN_FILE && fs.existsSync(process.env.GOOGLE_DRIVE_TOKEN_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(process.env.GOOGLE_DRIVE_TOKEN_FILE, 'utf8'));
    if (parsed.access_token) {
      return { token: parsed.access_token, source: 'token_file', serviceAccountEmail: '' };
    }
  }

  return { token: '', source: 'none', serviceAccountEmail: '' };
}

export async function getDriveStatus() {
  const assignmentsFolderId = getAssignmentsDriveFolderId();
  try {
    const { token, source, serviceAccountEmail } = await getDriveAccessToken();
    return {
      configured: Boolean(token),
      source,
      serviceAccountEmail: serviceAccountEmail || '',
      assignmentsFolderId,
      sharedDriveSupported: true,
      embedAlwaysAvailable: true,
    };
  } catch (err) {
    return {
      configured: false,
      source: 'error',
      error: err.message,
      assignmentsFolderId,
      sharedDriveSupported: true,
      embedAlwaysAvailable: true,
    };
  }
}

export function extractGoogleDriveFolderId(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  const patterns = [
    /\/folders\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m && m[1]) return m[1];
  }
  if (/^[a-zA-Z0-9_-]{10,80}$/.test(trimmed)) return trimmed;
  return '';
}

export const DEFAULT_ASSIGNMENTS_DRIVE_FOLDER_ID = '1qRN-YOYo1UGHaSHJA0H6lYmewKndNhHz';

export function getAssignmentsDriveFolderId() {
  const row = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_assignments_folder_id'").get();
  if (row) {
    const val = String(row.value || '').trim();
    if (val === '__DISABLED__') return '';
    if (val) return val;
  }
  return String(process.env.GOOGLE_DRIVE_ASSIGNMENTS_FOLDER_ID || DEFAULT_ASSIGNMENTS_DRIVE_FOLDER_ID).trim();
}

export function saveAssignmentsDriveFolderId(rawUrlOrId) {
  const clean = String(rawUrlOrId || '').trim();
  if (!clean) {
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('gdrive_assignments_folder_id', '__DISABLED__', datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `).run();
    return '';
  }
  const folderId = extractGoogleDriveFolderId(clean);
  if (!folderId) {
    throw new Error('無法解析 Google Drive 資料夾 ID，請貼上完整的共用雲端硬碟資料夾連結（含 /folders/...）或資料夾 ID。');
  }
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('gdrive_assignments_folder_id', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(folderId);
  return folderId;
}

let cachedWriteSaToken = { token: '', expiresAt: 0, clientEmail: '' };

async function getServiceAccountWriteToken(saJsonString) {
  const now = Math.floor(Date.now() / 1000);
  const sa = parseServiceAccountJson(saJsonString);
  if (
    cachedWriteSaToken.token &&
    cachedWriteSaToken.clientEmail === sa.client_email &&
    cachedWriteSaToken.expiresAt > now + 60
  ) {
    return { token: cachedWriteSaToken.token, clientEmail: sa.client_email };
  }
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive',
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
  if (!tokenRes.ok) {
    throw new Error(`Google OAuth write token exchange failed (${tokenRes.status})`);
  }
  const data = await tokenRes.json();
  cachedWriteSaToken = {
    token: data.access_token,
    expiresAt: now + (data.expires_in || 3500),
    clientEmail: sa.client_email || '',
  };
  return { token: data.access_token, clientEmail: sa.client_email || '' };
}

export async function getDriveWriteAccessToken() {
  const envSa = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64;
  if (envSa) {
    return getServiceAccountWriteToken(envSa);
  }
  const settingRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_service_account_json'").get();
  if (settingRow && settingRow.value && settingRow.value.trim().startsWith('{')) {
    return getServiceAccountWriteToken(settingRow.value);
  }
  return { token: '', clientEmail: '' };
}

export async function testDriveAssignmentsFolder(folderId) {
  const { token, clientEmail } = await getDriveWriteAccessToken();
  if (!token) {
    throw new Error('尚未設定 Google Service Account JSON，請先在上方貼上 Service Account 金鑰。');
  }
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,driveId,capabilities(canAddChildren)&supportsAllDrives=true`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`無法存取此資料夾 (${res.status})：${data.error?.message || '請確認已將服務帳號加入共用雲端硬碟成員'}`);
  }
  if (data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('此 ID 不是資料夾，請貼上 Google Drive 資料夾連結。');
  }
  const canWrite = Boolean(data.capabilities?.canAddChildren);
  return {
    id: data.id,
    name: data.name,
    isSharedDrive: Boolean(data.driveId),
    canWrite,
    serviceAccountEmail: clientEmail,
  };
}

function sanitizeDriveName(name, fallback = 'untitled') {
  return String(name || fallback)
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .trim()
    .slice(0, 120) || fallback;
}

async function findOrCreateCourseSubfolder(token, parentFolderId, folderName) {
  const safeName = sanitizeDriveName(folderName, 'Course').replace(/'/g, "\\'");
  const q = `mimeType = 'application/vnd.google-apps.folder' and '${parentFolderId}' in parents and name = '${safeName}' and trashed = false`;
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${token}` } });
  if (listRes.ok) {
    const listData = await listRes.json().catch(() => ({}));
    if (listData.files && listData.files.length > 0) {
      return listData.files[0].id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: sanitizeDriveName(folderName, 'Course'),
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    }),
  });
  if (!createRes.ok) {
    // Fallback to parent folder directly if subfolder creation is restricted
    return parentFolderId;
  }
  const created = await createRes.json().catch(() => ({}));
  return created.id || parentFolderId;
}

function guessMimeType(fileName) {
  const ext = String(fileName || '').toLowerCase().split('.').pop();
  const map = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    txt: 'text/plain; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    zip: 'application/zip',
  };
  return map[ext] || 'application/octet-stream';
}

export async function uploadAssignmentToDrive({
  folderId,
  courseCode,
  courseTitle,
  studentCode,
  studentName,
  version,
  contentText,
  fileFullPath,
  originalFileName,
}) {
  const targetRootId = folderId || getAssignmentsDriveFolderId();
  if (!targetRootId) {
    return { skipped: true, reason: '未設定 Google Drive 作業資料夾' };
  }
  const { token } = await getDriveWriteAccessToken();
  if (!token) {
    throw new Error('尚未設定 Google Service Account JSON');
  }

  const studentFolderName = `${String(studentCode || 'STUDENT').trim()} ${String(studentName || '').trim()}`.trim();
  const cleanCourseTitle = String(courseTitle || '').replace(/^\d+\.\s*/, '').trim();
  const courseFolderName = `${String(courseCode || 'COURSE').trim()}${cleanCourseTitle}`;
  const studentFolderId = await findOrCreateCourseSubfolder(token, targetRootId, studentFolderName);
  const parentId = await findOrCreateCourseSubfolder(token, studentFolderId, courseFolderName);

  let uploadName = '';
  let mimeType = 'text/plain; charset=utf-8';
  let fileBuffer = null;

  if (fileFullPath && fs.existsSync(fileFullPath)) {
    const cleanOrig = sanitizeDriveName(originalFileName || 'attachment');
    uploadName = sanitizeDriveName(`${courseCode}_${studentCode}_${studentName}_v${version}_${cleanOrig}`);
    mimeType = guessMimeType(cleanOrig);
    fileBuffer = fs.readFileSync(fileFullPath);
  } else {
    uploadName = sanitizeDriveName(`${courseCode}_${studentCode}_${studentName}_v${version}_作業內容.txt`);
    mimeType = 'text/plain; charset=utf-8';
    const docText = [
      `NMBC 職場聖經學院 — 學員作業繳交紀錄`,
      `========================================`,
      `課程：${courseCode} ${courseTitle}`,
      `學員：${studentName} (${studentCode})`,
      `繳交版本：v${version}`,
      `繳交時間：${new Date().toISOString()}`,
      `========================================`,
      '',
      String(contentText || ''),
      '',
    ].join('\n');
    fileBuffer = Buffer.from(docText, 'utf8');
  }

  const boundary = `nmbc_drive_${crypto.randomBytes(10).toString('hex')}`;
  const metadata = JSON.stringify({
    name: uploadName,
    parents: [parentId],
    description: `NMBC LMS Student Assignment — ${studentCode} ${studentName} (${courseCode} v${version})`,
  });

  const headPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const tailPart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const multipartBody = Buffer.concat([headPart, fileBuffer, tailPart]);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(multipartBody.length),
      },
      body: multipartBody,
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    throw new Error(`Google Drive 上傳失敗 (${res.status})：${data.error?.message || '請確認服務帳號於該共用雲端硬碟具備「內容管理員」或「協作者」權限'}`);
  }
  return {
    ok: true,
    fileId: data.id,
    fileName: data.name || uploadName,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export async function trashDriveFile(fileId) {
  if (!fileId) return { ok: false, skipped: true };
  try {
    const { token } = await getDriveWriteAccessToken();
    if (!token) return { ok: false, skipped: true };
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ trashed: true }),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

export async function fetchDriveFileMetadata(fileId) {
  const { token } = await getDriveAccessToken();
  if (!token) {
    return {
      id: fileId,
      mode: 'embed_ready',
      embedUrl: buildDriveEmbedUrl(fileId),
      note: 'Google Drive API Service Account 未設定，可直接使用 Google Drive 嵌入模式，或設定 Service Account 啟用後端精準串流。',
    };
  }
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,videoMediaMetadata&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive API error ${res.status}`);
  }
  const meta = await res.json();
  const durationMs = Number(meta?.videoMediaMetadata?.durationMillis || 0);
  return {
    id: meta.id,
    name: meta.name,
    mimeType: meta.mimeType,
    size: Number(meta.size || 0),
    durationSeconds: durationMs > 0 ? Math.round(durationMs / 1000) : null,
    embedUrl: buildDriveEmbedUrl(fileId),
    mode: 'api_stream_ready',
  };
}

export async function streamDriveVideo(fileId, rangeHeader, signal) {
  const { token } = await getDriveAccessToken();
  if (!token) {
    return { ok: false, status: 503, error: 'Google Drive API credentials not configured on server' };
  }
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const headers = { Authorization: `Bearer ${token}` };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }
  const upstream = await fetch(url, { headers, signal });
  return { ok: upstream.ok || upstream.status === 206, upstream };
}
