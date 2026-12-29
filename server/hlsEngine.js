import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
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
  fs.rmSync(outDir, { recursive: true, force: true });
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
      await execFileAsync(
        'ffmpeg',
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
    } catch {
      await execFileAsync(
        'ffmpeg',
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
    db.prepare("UPDATE lessons SET hls_status = 'error', hls_error = ? WHERE id = ?").run(
      String(err.message || err).slice(0, 400),
      id
    );
    throw err;
  }
}

/**
 * Downloads a private video from Google Drive (via Service Account API or local gdrive CLI)
 * into a temporary file, transcodes it to AES-128 encrypted HLS, and deletes the temporary MP4.
 */
export async function transcodeLessonToEncryptedHls(lesson) {
  if (!lesson) throw new Error('Lesson not found');

  // Case 1: Local media file (demo or uploaded)
  if (lesson.video_source_type === 'demo_local' || (lesson.video_url && lesson.video_url.startsWith('/api/videos/demo/'))) {
    const fileName = path.basename(lesson.video_url || 'lecture-1.mp4');
    const localPath = path.join(MEDIA_DIR, fileName);
    if (!fs.existsSync(localPath)) {
      throw new Error(`Local media file not found: ${fileName}`);
    }
    return transcodeFileToEncryptedHls(lesson.id, localPath);
  }

  // Case 2: Private Google Drive file -> download via Drive API or gdrive CLI -> transcode -> clean tmp
  if (lesson.gdrive_file_id) {
    const tmpFile = path.join(TMP_DIR, `drive_${lesson.id}_${Date.now()}.mp4`);
    try {
      const apiStream = await streamDriveVideo(lesson.gdrive_file_id, null);
      if (apiStream.ok && apiStream.upstream?.body) {
        const out = fs.createWriteStream(tmpFile);
        const reader = apiStream.upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          out.write(Buffer.from(value));
        }
        await new Promise((resolve, reject) => {
          out.end((e) => (e ? reject(e) : resolve()));
        });
      } else {
        // Fallback: use connected gdrive CLI if signed in on host
        await execFileAsync('gdrive', ['readonly', 'download', lesson.gdrive_file_id, '--out', tmpFile], {
          timeout: 600000,
        });
      }

      if (!fs.existsSync(tmpFile) || fs.statSync(tmpFile).size < 1024) {
        throw new Error('Downloaded Drive file is empty or inaccessible. Check Drive sharing permissions.');
      }

      return await transcodeFileToEncryptedHls(lesson.id, tmpFile);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  throw new Error('This lesson has no local media or Google Drive File ID to transcode.');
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
