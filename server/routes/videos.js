import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { db } from '../db.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { streamDriveVideo } from '../gdrive.js';
import {
  MEDIA_DIR, MediaError, noteHlsAccess, releaseHls,
  getHlsStatus,
  signPlaybackToken,
  transcodeLessonToEncryptedHls,
  verifyPlaybackToken,
} from '../hlsEngine.js';

const router = express.Router();

function serveLocalVideoWithRange(filePath, req, res) {
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Video asset not found' });
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 1024 * 1024 - 1, fileSize - 1);
    if (isNaN(start) || start >= fileSize) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const clampedEnd = Math.min(end, fileSize - 1);
    const chunkSize = clampedEnd - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${clampedEnd}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
      'Cache-Control': 'private, no-store',
    });
    fs.createReadStream(filePath, { start, end: clampedEnd }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'video/mp4',
      'Cache-Control': 'private, no-store',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

// POST /api/videos/lesson/:lessonId/playback-token — issue short-lived signed playback token + watermark
router.post('/lesson/:lessonId/playback-token', requireAuth, (req, res) => {
  const lessonId = Number(req.params.lessonId);
  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

  if (req.user.role === 'student') {
    const enroll = db
      .prepare("SELECT status FROM course_enrollments WHERE course_id = ? AND user_id = ?")
      .get(lesson.course_id, req.user.id);
    if (!enroll || enroll.status !== 'ENROLLED') {
      return res.status(403).json({ error: '您尚未取得此課程修課權限，請先於「課程大廳」申請選課並待教務核准。' });
    }
  }

  const hls = getHlsStatus(lessonId);
  const playbackToken = signPlaybackToken(req.user, lessonId, req.sessionId);
  const today = new Date().toISOString().slice(0, 10);
  const watermarkText = `${req.user.full_name} | ${req.user.student_code} | ${req.user.email} | ${today}`;

  res.json({
    lessonId,
    playbackToken,
    expiresInSeconds: 900,
    hlsReady: hls.ready,
    encrypted: hls.encrypted,
    segmentCount: hls.segmentCount,
    playlistUrl: hls.ready ? `/api/videos/hls/${lessonId}/index.m3u8?pt=${encodeURIComponent(playbackToken)}` : '',
    watermarkText,
  });
});

// GET /api/videos/hls/:lessonId/index.m3u8 — dynamically signs AES-128 key & .ts segment URIs with short-lived token
router.get('/hls/:lessonId/index.m3u8', (req, res) => {
  const lessonId = Number(req.params.lessonId);
  const pt = String(req.query.pt || req.headers['x-playback-token'] || '');
  const payload = verifyPlaybackToken(pt, lessonId);
  if (!payload) {
    return res.status(401).json({ error: 'Invalid or expired playback token' });
  }

  const hls = getHlsStatus(lessonId);
  if (!hls.ready) {
    return res.status(404).json({ error: 'Encrypted HLS stream not generated for this lesson yet' });
  }

  noteHlsAccess(lessonId);
  const rawPlaylist = fs.readFileSync(hls.playlistPath, 'utf8');
  const encodedPt = encodeURIComponent(pt);
  const signedPlaylist = rawPlaylist
    .replaceAll('KEY_URI_PLACEHOLDER', `/api/videos/hls/${lessonId}/key?pt=${encodedPt}`)
    .replace(/^(seg_\d+\.ts)$/gm, `/api/videos/hls/${lessonId}/$1?pt=${encodedPt}`);

  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.send(signedPlaylist);
});

// GET /api/videos/hls/:lessonId/key — serves 16-byte AES-128 decryption key only to valid single-device sessions
router.get('/hls/:lessonId/key', (req, res) => {
  const lessonId = Number(req.params.lessonId);
  const pt = String(req.query.pt || req.headers['x-playback-token'] || '');
  const payload = verifyPlaybackToken(pt, lessonId);
  if (!payload) {
    return res.status(401).json({ error: 'Unauthorized key request' });
  }

  const hls = getHlsStatus(lessonId);
  if (!hls.ready || !fs.existsSync(hls.keyPath)) {
    return res.status(404).json({ error: 'Encryption key missing' });
  }

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.send(fs.readFileSync(hls.keyPath));
});

// GET /api/videos/hls/:lessonId/:segment — streams individual AES-128 encrypted .ts chunk
router.get('/hls/:lessonId/:segment', (req, res) => {
  const lessonId = Number(req.params.lessonId);
  const pt = String(req.query.pt || req.headers['x-playback-token'] || '');
  const payload = verifyPlaybackToken(pt, lessonId);
  if (!payload) {
    return res.status(401).json({ error: 'Unauthorized segment request' });
  }

  const segName = path.basename(req.params.segment);
  if (!/^seg_\d+\.ts$/.test(segName)) {
    return res.status(400).json({ error: 'Invalid segment name' });
  }

  const hls = getHlsStatus(lessonId);
  const segPath = path.join(hls.dir || '', segName);
  if (!hls.ready || !fs.existsSync(segPath)) {
    return res.status(404).json({ error: 'Segment not found' });
  }

  noteHlsAccess(lessonId);
  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'private, max-age=300');
  fs.createReadStream(segPath).pipe(res);
});

// Remove generated files only. Never accept a path or Drive ID from a client.
router.delete('/lesson/:lessonId/hls', requireAuth, requireAdmin, async (req, res) => {
  const lessonId = Number(req.params.lessonId);
  if (!Number.isSafeInteger(lessonId) || lessonId < 1) return res.status(400).json({ error: '單元編號錯誤' });
  const lesson = db.prepare('SELECT * FROM lessons WHERE id=?').get(lessonId);
  if (!lesson) return res.status(404).json({ error: '找不到課堂' });
  try {
    const removedBytes = await releaseHls(lesson);
    res.json({ ok: true, lessonId, removedBytes });
  } catch (err) {
    res.status(err instanceof MediaError ? 409 : 503).json({
      error: err instanceof MediaError ? err.message : '原片驗證或快取移除失敗，請重新整理確認。'
    });
  }
});

// POST /api/videos/lesson/:lessonId/transcode-hls — Admin one-click FFmpeg AES-128 HLS encryption & caching
router.post('/lesson/:lessonId/transcode-hls', requireAuth, requireAdmin, async (req, res) => {
  const lessonId = Number(req.params.lessonId);
  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

  try {
    const status = await transcodeLessonToEncryptedHls(lesson);
    res.json({
      ok: true,
      lessonId,
      hls: {
        ready: status.ready,
        encrypted: status.encrypted,
        segmentCount: status.segmentCount,
        totalBytes: status.totalBytes,
      },
    });
  } catch (err) {
    res.status(err instanceof MediaError ? 409 : 500).json({
      error: err instanceof MediaError ? err.message : '轉碼加密失敗，請檢查來源檔與可用空間。'
    });
  }
});

// GET /api/videos/demo/:filename — authenticated fallback local MP4 range endpoint
router.get('/demo/:filename', requireAuth, (req, res) => {
  const safeName = path.basename(req.params.filename);
  if (!safeName.endsWith('.mp4')) {
    return res.status(400).json({ error: 'Invalid video format' });
  }
  const filePath = path.join(MEDIA_DIR, safeName);
  return serveLocalVideoWithRange(filePath, req, res);
});

// GET /api/videos/lesson/:lessonId/stream — authenticated Google Drive API HTTP Range proxy stream
function streamAuth(req, res, next) {
  if (!req.query.pt) return requireAuth(req, res, next);
  const lessonId = Number(req.params.lessonId);
  const p = Number.isSafeInteger(lessonId) && lessonId > 0 && verifyPlaybackToken(req.query.pt, lessonId);
  if (!p) return res.status(401).end();
  req.user = { id: p.uid, role: p.role };
  next();
}

router.get('/lesson/:lessonId/stream', streamAuth, async (req, res) => {
  const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(Number(req.params.lessonId));
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

  if (req.user.role === 'student') {
    const enroll = db
      .prepare('SELECT status FROM course_enrollments WHERE course_id = ? AND user_id = ?')
      .get(lesson.course_id, req.user.id);
    if (!enroll || enroll.status !== 'ENROLLED') {
      return res.status(403).json({ error: '您尚未取得此課程修課權限，無法串流播放影片。' });
    }
  }

  if (lesson.video_source_type === 'demo_local') {
    const fileName = path.basename(lesson.video_url || 'lecture-1.mp4');
    return serveLocalVideoWithRange(path.join(MEDIA_DIR, fileName), req, res);
  }

  if (lesson.video_source_type !== 'gdrive_api' || !lesson.gdrive_file_id) {
    return res.status(400).json({ error: 'This lesson is not configured for Google Drive API proxy streaming.' });
  }

  try {
    const result = await streamDriveVideo(lesson.gdrive_file_id, req.headers.range);
    if (!result.ok) {
      return res.status(result.status || 502).json({ error: result.error || 'Failed to stream from Google Drive' });
    }
    const upstream = result.upstream;
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body);
      res.on('close', () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: `Google Drive proxy stream error: ${err.message}` });
    }
  }
});

export default router;
