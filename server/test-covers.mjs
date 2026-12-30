import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'nmbc-covers-'));
process.env.LMS_STORAGE_DIR = dir;
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = randomUUID();
process.env.NMBC_BOOTSTRAP_PASSWORD = randomUUID();

const { db, initDatabase } = await import('./db.js');
let server;

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c6360f8cf000002010100ad1873300000000049454e44ae426082',
  'hex'
);
// Minimal valid JPEG SOI + APP0 header
const TINY_JPG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

try {
  initDatabase();
  const app = express();
  app.use(express.json());
  for (const name of ['auth', 'courses']) {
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
  db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('S-COV','s-cov@example.invalid',?,'Student','student')").run(hashPassword(password));
  db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('A-COV','a-cov@example.invalid',?,'Admin','admin')").run(hashPassword(password));

  const login = async (identifier, portalRole) => {
    const r = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password, portalRole }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };

  const admin = await login('A-COV', 'admin');
  const student = await login('S-COV', 'student');
  const course = db.prepare('SELECT id FROM courses LIMIT 1').get();

  const upload = async (token, filename, mime, buf) => {
    const fd = new FormData();
    fd.append('cover', new Blob([buf], { type: mime }), filename);
    return fetch(`${base}/api/courses/${course.id}/cover`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
  };

  // Student cannot upload cover
  assert.equal((await upload(student, 'cover.png', 'image/png', TINY_PNG)).status, 403);

  // SVG upload must be rejected (XSS prevention)
  assert.equal(
    (await upload(admin, 'evil.svg', 'image/svg+xml', Buffer.from('<svg onload=alert(1)/>'))).status,
    400
  );

  // Spoofed PNG (wrong magic bytes) must be rejected
  assert.equal(
    (await upload(admin, 'fake.png', 'image/png', Buffer.from('not a real png file'))).status,
    400
  );

  // Valid PNG upload succeeds and is served safely
  const up1 = await upload(admin, 'course-banner.png', 'image/png', TINY_PNG);
  assert.equal(up1.status, 201);
  const data1 = await up1.json();
  assert.match(data1.cover_image, /^\/api\/courses\/covers\/cover-\d+-\d+-[a-z0-9]+\.png$/);
  const file1 = join(dir, 'uploads', 'covers', data1.cover_image.split('/').pop());
  assert.equal(existsSync(file1), true);

  const served = await fetch(base + data1.cover_image);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), TINY_PNG);

  // Path traversal rejected
  assert.equal((await fetch(base + '/api/courses/covers/..%2F..%2Fetc%2Fpasswd')).status, 400);

  // Replacing cover with JPG cleans up old PNG file
  const up2 = await upload(admin, 'course-banner-2.jpg', 'image/jpeg', TINY_JPG);
  assert.equal(up2.status, 201);
  const data2 = await up2.json();
  assert.match(data2.cover_image, /\.jpg$/);
  assert.equal(existsSync(file1), false);
  const file2 = join(dir, 'uploads', 'covers', data2.cover_image.split('/').pop());
  assert.equal(existsSync(file2), true);

  // Resetting cover restores default SVG and cleans up custom JPG
  const del = await fetch(`${base}/api/courses/${course.id}/cover`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${admin}` },
  });
  assert.equal(del.status, 200);
  const delData = await del.json();
  assert.equal(delData.cover_image, '/covers/cover-1.svg');
  assert.equal(existsSync(file2), false);

  // PATCH rejects unsafe cover_image URLs (falls back safely)
  const patchBad = await fetch(`${base}/api/courses/${course.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: JSON.stringify({ cover_image: 'javascript:alert(1)' }),
  });
  assert.equal(patchBad.status, 200);
  assert.equal((await patchBad.json()).course.cover_image, '/covers/cover-1.svg');

  console.log('PASS course cover upload, magic-byte validation, serving, cleanup and reset');
} finally {
  server?.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
