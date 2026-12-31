import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const dir = fs.mkdtempSync(join(tmpdir(), 'nmbc-media-'));
process.env.LMS_STORAGE_DIR = dir;
process.env.JWT_SECRET = randomUUID();
process.env.NMBC_BOOTSTRAP_PASSWORD = randomUUID();
process.env.GOOGLE_DRIVE_ACCESS_TOKEN = 'test-only';
const { db, initDatabase } = await import('./db.js');
const { mediaInventory, releaseHls, getHlsStatus, getLessonHlsDir, transcodeLessonToEncryptedHls,
  noteHlsAccess } = await import('./hlsEngine.js');
const originalFetch = global.fetch;
const originalStat = fs.statfsSync;
const mp4 = fs.readFileSync(new URL('./media/lecture-1.mp4', import.meta.url));
let offline = false;
global.fetch = async (url, options) => {
  assert.match(url, /^https:\/\/www.googleapis.com\/drive\/v3\/files\/test-media\?/);
  if (offline) return new Response(null, {status:403});
  if (options.headers.Range) {
    assert.equal(options.headers.Range,'bytes=0-15');
    return new Response(mp4.subarray(0,16),{status:206,headers:{
      'Content-Type':'video/mp4','Content-Range':'bytes 0-15/' + mp4.length }});
  }
  return new Response(mp4,{headers:{'Content-Length':String(mp4.length)}});
};

try {
  initDatabase();
  const {id,course_id} = db.prepare('SELECT id, course_id FROM lessons LIMIT 1').get();
  db.prepare("UPDATE lessons SET video_source_type='gdrive_api', gdrive_file_id='test-media',video_url='' WHERE id=?").run(id);
  const read = () => db.prepare('SELECT * FROM lessons WHERE id=?').get(id);
  const user = db.prepare("INSERT INTO users(student_code,email,password_hash,full_name,role) VALUES('media','media@example.invalid','disabled','QA','student')").run().lastInsertRowid;
  db.prepare("INSERT INTO lesson_progress(user_id,lesson_id,last_position) VALUES (?,?,8)").run(user,id);
  const log = db.prepare("INSERT INTO study_logs(user_id,course_id,lesson_id,activity_type,delta_seconds,recorded_at) VALUES(?,?,?,?,?,datetime('now',?))");
  log.run(user,course_id,id,'video',120,'-3 days');
  log.run(user,course_id,id,'video',60,'-4 days');
  log.run(user,course_id,id,'reading',500,'-1 day');
  log.run(user,course_id,id,'video',500,'-31 days');
  const row = mediaInventory()[0];
  assert.equal(row.id, id);
  assert.equal(row.viewers, 1);
  assert.equal(row.seconds, 180);
  fs.statfsSync = () => ({bsize:4096,bavail:200});
  await assert.rejects(transcodeLessonToEncryptedHls(read()), /空間不足/);
  fs.statfsSync = originalStat;
  const pending = transcodeLessonToEncryptedHls(read());
  await assert.rejects(releaseHls(read()),/處理中/);
  const status = await pending;
  assert.ok(status.ready && status.totalBytes > 0);
  assert.equal(mediaInventory()[0].bytes,status.totalBytes);
  await assert.rejects(transcodeLessonToEncryptedHls(read()),/已有 HLS/);
  offline = true;
  await assert.rejects(releaseHls(read()),/保留 HLS/);
  assert.equal(getHlsStatus(id).ready,true);
  offline = false;
  const other = join(getLessonHlsDir(id),'other.txt');
  fs.writeFileSync(other,'keep');
  await assert.rejects(releaseHls(read()),/其他內容/);
  fs.unlinkSync(other);
  const removed = await releaseHls(read());
  assert.equal(removed,status.totalBytes);
  assert.equal(fs.existsSync(getLessonHlsDir(id)),false);
  assert.equal(read().hls_status,'none');
  assert.equal(read().gdrive_file_id,'test-media');
  assert.equal(db.prepare('SELECT last_position FROM lesson_progress WHERE user_id=? AND lesson_id=?').get(user,id).last_position,8);
  assert.equal((await transcodeLessonToEncryptedHls(read())).ready,true);
  noteHlsAccess(id);
  await assert.rejects(releaseHls(read()),/最近兩分鐘/);
  assert.equal(getHlsStatus(id).ready,true);
  assert.deepEqual(fs.readdirSync(join(dir,'tmp_transcode')),[]);
  console.log('PASS HLS rotation, disk guard, original verification, playback protection and traffic');
} finally {
  global.fetch = originalFetch;
  fs.statfsSync = originalStat;
  db.close();
  fs.rmSync(dir, {recursive:true, force:true});
}
