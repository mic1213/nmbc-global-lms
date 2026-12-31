import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { getLoginSettings, sessionValid } from './auth.js';
import { db } from './db.js';
import { streamDriveVideo } from './gdrive.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.LMS_STORAGE_DIR ? path.resolve(process.env.LMS_STORAGE_DIR) : '';
export const HLS_CACHE_DIR = STORAGE_ROOT ? path.join(STORAGE_ROOT, 'hls_cache') : path.join(__dirname, 'hls_cache');
export const MEDIA_DIR = path.join(__dirname, 'media');
const TMP_DIR = STORAGE_ROOT ? path.join(STORAGE_ROOT, 'tmp_transcode') : path.join(__dirname, 'tmp_transcode');

fs.mkdirSync(HLS_CACHE_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const PLAYBACK_SECRET = crypto.randomBytes(32);
const PLAYBACK_TTL_SECONDS = 900; // 15-minute short-lived signed playback token

export function signPlaybackToken(user, lessonId, sessionId) {
  return jwt.sign(
    {
      uid: user.id,
      sid: sessionId,
      role: user.role,
      lid: Number(lessonId),
      type: 'hls_playback',
    },
    PLAYBACK_SECRET,
    { expiresIn: PLAYBACK_TTL_SECONDS }
  );
}

export function verifyPlaybackToken(token, expectedLessonId) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, PLAYBACK_SECRET);
    if (payload.type !== 'hls_playback') return null;
    if (!Number.isSafeInteger(expectedLessonId) || expectedLessonId <= 0 || payload.lid !== expectedLessonId) return null;
    if (payload.role === 'student' && !db.prepare(`
      SELECT 1 FROM lessons l JOIN course_enrollments e ON e.course_id=l.course_id
      WHERE l.id=? AND e.user_id=? AND e.status='ENROLLED'`).get(expectedLessonId, payload.uid)) return null;

    // Enforce single-device session check for students
    if (!sessionValid(payload.uid, payload.sid)) return null;
    if (payload.role === 'student' && getLoginSettings().studentSingleDevice) {
      const user = db.prepare('SELECT active_session_id, status FROM users WHERE id = ?').get(payload.uid);
      if (!user || user.status === 'suspended') return null;
      if (user.active_session_id && payload.sid !== user.active_session_id) return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function getLessonHlsDir(lessonId) {
  return path.join(HLS_CACHE_DIR, `lesson_${Number(lessonId)}`);
}

export function getHlsStatus(lessonId) {
  const dir = getLessonHlsDir(lessonId);
  const playlistPath = path.join(dir, 'index.m3u8');
  const keyPath = path.join(dir, 'enc.key');
  if (!fs.existsSync(playlistPath) || !fs.existsSync(keyPath)) {
    return { ready: false, encrypted: false, segmentCount: 0, totalBytes: 0 };
  }
  const files = fs.readdirSync(dir);
  const segments = files.filter((f) => f.endsWith('.ts'));
  let totalBytes = 0;
  for (const f of files) {
    try {
      totalBytes += fs.statSync(path.join(dir, f)).size;
    } catch {
      // ignore
    }
  }
  return {
    ready: segments.length > 0,
    encrypted: true,
    segmentCount: segments.length,
    totalBytes,
    playlistPath,
    keyPath,
    dir,
  };
}

export const reserveBytes = 12 * 1024 ** 3;
const recentHls = new Map();
let busyLesson = null;
export function noteHlsAccess(id) { recentHls.set(id, Date.now()); }
export function hlsBusy(id) { return busyLesson === id; }
export class MediaError extends Error {}
function guard(ok, message) { if (!ok) throw new MediaError(message); }

function freeBytes() {
  const fsInfo = fs.statfsSync(HLS_CACHE_DIR);
  return fsInfo.bavail * fsInfo.bsize;
}

function requireSpace(bytes) {
  guard(freeBytes() >= reserveBytes + bytes, '空間不足。轉碼需要原片暫存與 HLS 空間，另須保留 12 GiB。請先釋放較少觀看的 HLS。');
}

// Abort FFmpeg if actual output grows faster than estimated.
async function encode(args, options) {
  const controller = new AbortController();
  const monitor = setInterval(() => {
    try { requireSpace(128 * 1024 ** 2); } catch { controller.abort(); }
  }, 500);
  try {
    requireSpace(128 * 1024 ** 2);
    await execFileAsync('ffmpeg', args, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new MediaError('剩餘空間偏低，已停止轉碼。');
    throw error;
  } finally { clearInterval(monitor); }
}

function canSwitch(lesson) {
  return (['gdrive_api','gdrive_embed'].includes(lesson.video_source_type) && !!lesson.gdrive_file_id)
    || (lesson.video_source_type === 'demo_local' && lesson.video_url?.startsWith('/api/videos/demo/'));
}

export function mediaInventory() {
  const rows = db.prepare(`
    WITH traffic AS (
      SELECT s.lesson_id, COUNT(DISTINCT s.user_id) viewers, SUM(s.delta_seconds) seconds
      FROM study_logs s JOIN users u ON u.id=s.user_id
      WHERE s.recorded_at>=datetime('now','-30 days') AND s.delta_seconds>0
        AND s.activity_type IN ('video','embed_study') AND u.role='student'
      GROUP BY s.lesson_id
    )
    SELECT l.id,l.course_id,l.title_zh_tw,l.video_source_type,l.gdrive_file_id,
      l.video_url,c.code,c.title_zh_tw course,coalesce(t.viewers,0) viewers,coalesce(t.seconds,0) seconds
    FROM lessons l JOIN courses c ON c.id=l.course_id LEFT JOIN traffic t ON t.lesson_id=l.id
    ORDER BY seconds DESC,viewers DESC,l.id`).all();
  return rows.flatMap(l => {
    const hls = getHlsStatus(l.id);
    const supported = canSwitch(l);
    if (!supported && !hls.ready) return [];
    return [{ id:l.id, courseId:l.course_id, course:l.course, code:l.code, title:l.title_zh_tw,
      viewers:l.viewers, seconds:l.seconds, ready:hls.ready, bytes:hls.totalBytes, supported,
      local:l.video_source_type === 'demo_local', busy:hlsBusy(l.id) }];
  });
}

function verifyIdle(id) {
  guard(!(Date.now() - recentHls.get(id) < 120000) &&
    !db.prepare("SELECT 1 FROM study_logs WHERE lesson_id=? AND activity_type='video' AND recorded_at>=datetime('now','-2 minutes') LIMIT 1").get(id),
    '最近兩分鐘有人播放，請稍後再釋放。');
}

async function verifyOriginal(lesson) {
  guard(canSwitch(lesson), '無法確認原始來源，已保留 HLS。');
  if (lesson.video_source_type === 'demo_local') {
    const source = path.join(MEDIA_DIR, path.basename(lesson.video_url));
    guard(fs.existsSync(source) && (await probeDurationSeconds(source)) > 0, '原片不存在或無法讀取，已保留 HLS。');
    return;
  }
  const { upstream } = await streamDriveVideo(lesson.gdrive_file_id, 'bytes=0-15', AbortSignal.timeout(20000));
  if (upstream?.status !== 206 || !/^bytes 0-15\/[1-9]\d+$/.test(upstream.headers.get('content-range')) ||
      !upstream.headers.get('content-type')?.startsWith('video/mp4')) {
    await upstream?.body?.cancel();
    throw new MediaError('無法分段讀取 Drive 原片，已保留 HLS。');
  }
  const data = Buffer.from(await upstream.arrayBuffer());
  guard(data.length === 16 && data.toString('ascii',4,8) === 'ftyp', 'Drive 原片格式異常，已保留 HLS。');
}

function safeCache(dir) {
  return fs.lstatSync(dir).isDirectory() && fs.readdirSync(dir, {withFileTypes:true})
      .every(f => f.isFile() && /^(index\.m3u8|enc\.key(info)?|seg_\d+\.ts)$/.test(f.name));
}

export async function releaseHls(lesson) {
  const id = lesson.id;
  guard(!busyLesson, '其他影片處理中，請稍後再試。');
  busyLesson = id;
  try {
    const hls = getHlsStatus(id);
    guard(hls.ready, '目前沒有可移除的 HLS。');
    verifyIdle(id);
    await verifyOriginal(lesson);
    verifyIdle(id);
    const current = db.prepare('SELECT * FROM lessons WHERE id=?').get(id);
    guard(current && ['video_source_type','video_url','gdrive_file_id'].every(k => current[k] === lesson[k]),
      '來源已變更，請重新整理。');
    guard(safeCache(hls.dir),
      '快取內有其他內容，已停止移除。');
    // Rename within the cache volume first. Roll back the rename on a database failure.
    const retired = hls.dir + '.retired-' + crypto.randomUUID();
    fs.renameSync(hls.dir, retired);
    try {
      db.prepare("UPDATE lessons SET hls_status=CASE WHEN video_source_type='demo_local' THEN 'original' ELSE 'none' END, hls_error='', video_source_type=? WHERE id=?")
        .run(lesson.video_source_type === 'demo_local' ? 'demo_local' : 'gdrive_api', id);
    } catch (e) { fs.renameSync(retired, hls.dir); throw e; }
    try { fs.rmSync(retired, { recursive:true }); }
    catch { throw new MediaError('已改播原片，但舊快取清理未完成，請聯絡維運。'); }
    return hls.totalBytes;
  } finally { busyLesson = null; }
}

export async function probeDurationSeconds(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    const dur = Math.round(parseFloat(stdout.trim()));
    return Number.isFinite(dur) && dur > 0 ? dur : null;
  } catch {
    return null;
  }
}

/**
 * Encrypts any MP4/MOV video into AES-128 encrypted HLS chunks (.m3u8 + .ts + enc.key).
 * Key URI is set to a logical placeholder `/api/videos/hls/<lessonId>/key` which is dynamically
 * signed with a short-lived user playback token on playlist delivery.
 */
export async function transcodeFileToEncryptedHls(lessonId, inputFilePath) {
  const id = Number(lessonId);
  const outDir = getLessonHlsDir(id);
  if (fs.existsSync(outDir)) {
    guard(safeCache(outDir), '快取目錄內有其他檔案，已停止轉碼。');
    fs.rmSync(outDir, { recursive: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  db.prepare("UPDATE lessons SET hls_status = 'processing', hls_error = '' WHERE id = ?").run(id);

  try {
    // 1. Generate random 16-byte AES-128 encryption key + IV
    const keyBytes = crypto.randomBytes(16);
    const ivHex = crypto.randomBytes(16).toString('hex');
    const keyPath = path.join(outDir, 'enc.key');
    const keyInfoPath = path.join(outDir, 'enc.keyinfo');
    fs.writeFileSync(keyPath, keyBytes);
    fs.writeFileSync(keyInfoPath, `KEY_URI_PLACEHOLDER\n${keyPath}\n${ivHex}\n`);

    const playlistPath = path.join(outDir, 'index.m3u8');
    const segmentPattern = path.join(outDir, 'seg_%04d.ts');

    const probedDuration = await probeDurationSeconds(inputFilePath);

    // Try fast stream copy first (zero re-encoding quality loss, ~1s); fall back to libx264 if codec incompatible
    try {
      await encode(
        [
          '-y',
          '-i', inputFilePath,
          '-c:v', 'copy',
          '-c:a', 'copy',
          '-f', 'hls',
          '-hls_time', '6',
          '-hls_playlist_type', 'vod',
          '-hls_flags', 'independent_segments',
          '-hls_key_info_file', keyInfoPath,
          '-hls_segment_filename', segmentPattern,
          playlistPath,
        ],
        { timeout: 300000 }
      );
    } catch (err) {
      if (err instanceof MediaError) throw err;
      await encode(
        [
          '-y',
          '-i', inputFilePath,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '23',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-f', 'hls',
          '-hls_time', '6',
          '-hls_playlist_type', 'vod',
          '-hls_flags', 'independent_segments',
          '-hls_key_info_file', keyInfoPath,
          '-hls_segment_filename', segmentPattern,
          playlistPath,
        ],
        { timeout: 600000 }
      );
    }

    // Remove keyinfo helper file after transcoding (only enc.key is needed at runtime)
    fs.rmSync(keyInfoPath, { force: true });

    if (probedDuration && probedDuration >= 5) {
      db.prepare("UPDATE lessons SET duration_seconds = ?, hls_status = 'ready', hls_error = '' WHERE id = ?").run(
        probedDuration,
        id
      );
    } else {
      db.prepare("UPDATE lessons SET hls_status = 'ready', hls_error = '' WHERE id = ?").run(id);
    }

    return getHlsStatus(id);
  } catch (err) {
    fs.rmSync(outDir, { recursive: true, force: true });
    db.prepare("UPDATE lessons SET hls_status = 'error', hls_error = ? WHERE id = ?").run(
      String(err.message || err).slice(0, 400),
      id
    );
    throw err;
  }
}

/**
 * Downloads a private video from Google Drive via the Service Account API
 * into a temporary file, transcodes it to AES-128 encrypted HLS, and deletes the temporary MP4.
 */
export async function transcodeLessonToEncryptedHls(lesson) {
  if (!lesson) throw new Error('Lesson not found');

  guard(!busyLesson, '已有影片正在處理，請稍後再試。');
  guard(!getHlsStatus(lesson.id).ready, '此影片已有 HLS，請先切回原片。');
  guard(canSwitch(lesson), '請先綁定可讀取的 Drive 原片。');
  busyLesson = lesson.id;
  try {
    if (lesson.video_source_type === 'demo_local') {
      const localPath = path.join(MEDIA_DIR, path.basename(lesson.video_url));
      requireSpace(Math.ceil(fs.statSync(localPath).size * 1.25));
      return await transcodeFileToEncryptedHls(lesson.id, localPath);
    }
    const tmpFile = path.join(TMP_DIR, 'drive_' + lesson.id + '_' + crypto.randomUUID() + '.mp4');
    const controller = new AbortController();
    try {
      const { upstream } = await streamDriveVideo(lesson.gdrive_file_id, null,
        AbortSignal.any([controller.signal, AbortSignal.timeout(1800000)]));
      const size = Number(upstream?.headers.get('content-length'));
      guard(upstream?.status === 200 && Number.isSafeInteger(size) && size >= 1024,
        'Drive 原片無法讀取或無法確認大小，已停止轉碼。');
      requireSpace(Math.ceil(size * 2.25));
      await pipeline(upstream.body, fs.createWriteStream(tmpFile, { flags: 'wx' }));
      guard(fs.statSync(tmpFile).size === size, '原片下載不完整。');
      requireSpace(Math.ceil(size * 1.25));
      return await transcodeFileToEncryptedHls(lesson.id, tmpFile);
    } finally {
      controller.abort();
      fs.rmSync(tmpFile, { force: true });
    }
  } finally { busyLesson = null; }
}

/**
 * Ensures seeded local demo lessons are pre-transcoded into real AES-128 encrypted HLS on startup.
 */
export async function ensureDemoLessonsEncryptedHls() {
  const localLessons = db
    .prepare("SELECT * FROM lessons WHERE video_source_type IN ('demo_local', 'hls_encrypted') AND video_url LIKE '/api/videos/demo/%'")
    .all();

  for (const lesson of localLessons) {
    const status = getHlsStatus(lesson.id);
    if (!status.ready && lesson.hls_status === 'original') continue;
    if (!status.ready) {
      try {
        await transcodeLessonToEncryptedHls(lesson);
        console.log(`[HLS] Pre-encrypted lesson #${lesson.id} (${lesson.title_zh_tw}) with AES-128`);
      } catch (err) {
        console.warn(`[HLS] Skipped pre-encrypt lesson #${lesson.id}:`, err.message);
      }
    } else if (lesson.hls_status !== 'ready') {
      db.prepare("UPDATE lessons SET hls_status = 'ready' WHERE id = ?").run(lesson.id);
    }
  }
}
