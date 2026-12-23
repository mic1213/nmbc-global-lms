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
let cachedSaToken = { token: '', expiresAt: 0 };

async function getServiceAccountAccessToken(saJsonString) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedSaToken.token && cachedSaToken.expiresAt > now + 60) {
    return cachedSaToken.token;
  }
  const sa = typeof saJsonString === 'string' ? JSON.parse(saJsonString) : saJsonString;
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
  cachedSaToken = { token: data.access_token, expiresAt: now + (data.expires_in || 3500) };
  return data.access_token;
}

export async function getDriveAccessToken() {
  if (process.env.GOOGLE_DRIVE_ACCESS_TOKEN) {
    return { token: process.env.GOOGLE_DRIVE_ACCESS_TOKEN, source: 'env_access_token' };
  }

  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    const token = await getServiceAccountAccessToken(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    return { token, source: 'env_service_account' };
  }

  const settingRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gdrive_service_account_json'").get();
  if (settingRow && settingRow.value && settingRow.value.trim().startsWith('{')) {
    const token = await getServiceAccountAccessToken(settingRow.value);
    return { token, source: 'db_service_account' };
  }

  if (process.env.GOOGLE_DRIVE_TOKEN_FILE && fs.existsSync(process.env.GOOGLE_DRIVE_TOKEN_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(process.env.GOOGLE_DRIVE_TOKEN_FILE, 'utf8'));
    if (parsed.access_token) {
      return { token: parsed.access_token, source: 'token_file' };
    }
  }

  return { token: '', source: 'none' };
}

export async function getDriveStatus() {
  try {
    const { token, source } = await getDriveAccessToken();
    return {
      configured: Boolean(token),
      source,
      embedAlwaysAvailable: true,
    };
  } catch (err) {
    return {
      configured: false,
      source: 'error',
      error: err.message,
      embedAlwaysAvailable: true,
    };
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
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,videoMediaMetadata`;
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

export async function streamDriveVideo(fileId, rangeHeader) {
  const { token } = await getDriveAccessToken();
  if (!token) {
    return { ok: false, status: 503, error: 'Google Drive API credentials not configured on server' };
  }
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const headers = { Authorization: `Bearer ${token}` };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }
  const upstream = await fetch(url, { headers });
  return { ok: upstream.ok || upstream.status === 206, upstream };
}
