import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'nmbc-sec-'));
process.env.LMS_STORAGE_DIR = dir;
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = randomUUID();
process.env.NMBC_BOOTSTRAP_PASSWORD = randomUUID();

const { db, initDatabase } = await import('./db.js');
let server;

try {
  initDatabase();
  const app = express();
  app.use(express.json());
  for (const name of ['auth', 'courses', 'progress', 'videos', 'assignments', 'admin']) {
    app.use('/api/' + name, (await import('./routes/' + name + '.js')).default);
  }
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
  });

  const { hashPassword } = await import('./auth.js');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;

  const password = randomUUID();
  const bach = db.prepare("SELECT id FROM academic_levels WHERE code='BACH'").get();
  const suid = db
    .prepare("INSERT INTO users(student_code,email,password_hash,full_name,role,academic_level_id) VALUES('S-SEC','s-sec@example.invalid',?,'Sec Student','student',?)")
    .run(hashPassword(password), bach.id).lastInsertRowid;
  db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('A-SEC','a-sec@example.invalid',?,'Sec Admin','admin')").run(hashPassword(password));

  const login = async (identifier, portalRole) => {
    const r = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password, portalRole }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };

  const admin = await login('A-SEC', 'admin');
  const student = await login('S-SEC', 'student');

  for (const [method, path] of [['GET','/api/admin/media-inventory'], ['DELETE','/api/videos/lesson/1/hls']]) {
    assert.equal((await fetch(base + path, { method })).status, 401);
    assert.equal((await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + student } })).status, 403);
  }
  const sync = base + '/api/admin/course-sync';
  for (const method of ['GET', 'POST']) {
    assert.equal((await fetch(sync, { method })).status, 401);
    assert.equal((await fetch(sync, { method, headers: { Authorization: 'Bearer ' + student } })).status, 403);
  }
  const idle = await fetch(sync, { headers: { Authorization: 'Bearer ' + admin } });
  assert.equal(idle.status, 200);
  assert.equal((await idle.json()).running, false);

  const course = db.prepare("SELECT * FROM courses WHERE code='COR-101'").get();
  const lesson = db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY sort_order ASC, id ASC LIMIT 1').get(course.id);
  db.prepare("INSERT INTO course_enrollments(course_id,user_id,status) VALUES(?,?,'ENROLLED')").run(course.id, suid);
  db.prepare("UPDATE lessons SET video_source_type='demo_local', video_url='/api/videos/demo/lecture-1.mp4', duration_seconds=3600 WHERE id=?").run(lesson.id);

  // S1: Student heartbeat cannot overwrite lessons.duration_seconds
  const hb1 = await fetch(base + '/api/progress/video-heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student}` },
    body: JSON.stringify({
      lessonId: lesson.id,
      segmentStart: 0,
      segmentEnd: 5,
      currentPosition: 5,
      durationSeconds: 5,
      elapsedWallSeconds: 5,
      mode: 'video',
    }),
  });
  assert.equal(hb1.status, 200);
  const afterDur = db.prepare('SELECT duration_seconds FROM lessons WHERE id=?').get(lesson.id).duration_seconds;
  assert.equal(afterDur, 3600, 'Student heartbeat must not shorten canonical lesson duration');

  // S2: Spoofed embed_study mode on demo_local lesson must NOT bypass segment tracking
  const hb2 = await fetch(base + '/api/progress/video-heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student}` },
    body: JSON.stringify({
      lessonId: lesson.id,
      segmentStart: 0,
      segmentEnd: 0,
      currentPosition: 0,
      elapsedWallSeconds: 20,
      mode: 'embed_study',
    }),
  });
  assert.equal(hb2.status, 200);
  const hb2Data = await hb2.json();
  assert.equal(hb2Data.uniqueWatchedSeconds, 5, 'embed_study spoof must not inflate uniqueWatchedSeconds on non-embed lesson');

  // S3: Unauthenticated access to /api/videos/demo/lecture-1.mp4 is rejected (401),
  //     while signed playback token works on /api/videos/lesson/:id/stream?pt=...
  const unauthDemo = await fetch(base + '/api/videos/demo/lecture-1.mp4');
  assert.equal(unauthDemo.status, 401);
  const ptRes = await fetch(`${base}/api/videos/lesson/${lesson.id}/playback-token`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${student}` },
  });
  assert.equal(ptRes.status, 200);
  const { playbackToken } = await ptRes.json();
  const signedStream = await fetch(`${base}/api/videos/lesson/${lesson.id}/stream?pt=${encodeURIComponent(playbackToken)}`, {
    headers: { Range: 'bytes=0-1023' },
  });
  assert.equal(signedStream.status, 206);

  // S4: Material external_url rejects javascript: protocol and accepts https://
  const badMatFd = new FormData();
  badMatFd.append('title', 'Evil Link');
  badMatFd.append('external_url', 'javascript:alert(1)');
  const badMat = await fetch(`${base}/api/courses/${course.id}/materials`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin}` },
    body: badMatFd,
  });
  assert.equal(badMat.status, 400);

  const goodMatFd = new FormData();
  goodMatFd.append('title', 'Valid Link');
  goodMatFd.append('external_url', 'https://nmbc-academy.org/handout');
  const goodMat = await fetch(`${base}/api/courses/${course.id}/materials`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin}` },
    body: goodMatFd,
  });
  assert.equal(goodMat.status, 201);

  // S5: Assignment upload rejects .html and .svg, accepts .pdf, and preview includes CSP sandbox
  const badSubFd = new FormData();
  badSubFd.append('attachment', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'xss.html');
  const badSub = await fetch(`${base}/api/assignments/course/${course.id}/submit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${student}` },
    body: badSubFd,
  });
  assert.equal(badSub.status, 400);

  const goodSubFd = new FormData();
  goodSubFd.append('content_text', 'Reflection');
  goodSubFd.append('attachment', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'homework.pdf');
  const goodSub = await fetch(`${base}/api/assignments/course/${course.id}/submit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${student}` },
    body: goodSubFd,
  });
  assert.equal(goodSub.status, 201);
  const subId = (await goodSub.json()).submission.id;

  const previewRes = await fetch(`${base}/api/assignments/${subId}/preview`, {
    headers: { Authorization: `Bearer ${student}` },
  });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.headers.get('x-content-type-options'), 'nosniff');
  assert.ok((previewRes.headers.get('content-security-policy') || '').includes('sandbox'));

  // U1: Unpublished enrolled course still appears in student transcript (/info)
  db.prepare('UPDATE courses SET is_published = 0 WHERE id = ?').run(course.id);
  const transRes = await fetch(base + '/api/progress/transcript', {
    headers: { Authorization: `Bearer ${student}` },
  });
  assert.equal(transRes.status, 200);
  const transData = await transRes.json();
  assert.ok(transData.records.some((r) => r.courseId === course.id), 'Unpublished enrolled course must remain in transcript');

  console.log('PASS security hardening (S1-S5) and unpublished transcript retention (U1)');
} finally {
  server?.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
