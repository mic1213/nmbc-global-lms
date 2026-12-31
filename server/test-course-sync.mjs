import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

const dir = mkdtempSync(join(tmpdir(), 'nmbc-sync-'));
process.env.LMS_STORAGE_DIR = dir;
process.env.JWT_SECRET = randomUUID();
process.env.NMBC_BOOTSTRAP_PASSWORD = randomUUID();
const { db, initDatabase } = await import('./db.js');
const { startSync, syncStatus } = await import('./courseSync.js');
const folder = (id, name) => ({ id, name, mimeType: 'application/vnd.google-apps.folder' });
const archive = folder('archive', '_已同步LMS');
const video = (id, n) => ({ id, name: '第' + n + '堂.mp4', size: '100', mimeType: 'video/mp4', videoMediaMetadata: { durationMillis: '60000' } });
const course = name => db.prepare('SELECT * FROM courses WHERE title_zh_tw=? or code=?').get(name, name);
const lessons = id => db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY sort_order').all(id);
const moved = [];
async function run(items, files, overrides = {}) {
  let roots = 0;
  const source = {
    async list(id) {
      assert.notEqual(id, archive.id);
      if (id in files) return files[id];
      roots++;
      return [archive, ...items];
    },
    async verify() {},
    async verifyFolder() {},
    async archive(f, destination) { assert.equal(destination.id, archive.id); moved.push(f.id); },
    ...overrides,
  };
  const job = startSync(source);
  assert.equal(startSync(source), job);
  while (job.running) await setImmediate();
  assert.equal(syncStatus(), job);
  assert.equal(roots, 1);
  assert.equal(job.error, undefined);
  assert.equal(job.results.length, items.length);
  return job.results;
}
try {
  initDatabase();
  assert.equal(syncStatus().running, false);
  assert.deepEqual(await run([], {}), []);
  const fresh = folder('a', '【QA-1】【新課】【甲老師】【職場】【0學分】【2堂】');
  const existing = folder('b', '【NMBC-01】【更新課名】【乙老師】【門訓】【3學分】【1堂】');
  const orig = course('NMBC-01');
  const prior = lessons(orig.id)[0];
  const files = { a: [video('v2', 2), video('v1', 1)], b: [video('v3', 1)] };
  db.prepare('UPDATE courses SET is_published=0,allow_self_apply=0 WHERE id=?').run(orig.id);
  const results = await run([fresh, existing, folder('c', '未知')], files);
  assert.deepEqual(results.map(r => r.added), [2, 1, undefined], JSON.stringify(results));
  assert.deepEqual(moved, ['a', 'b']);
  const c = course('新課');
  assert.equal(c.credits, 0);
  assert.deepEqual(lessons(c.id).map(l => l.gdrive_file_id), ['v1','v2']);
  assert.equal(course(orig.code).credits, 3);
  assert.equal(course(orig.code).title_zh_tw, '更新課名');
  assert.equal(course(orig.code).category, '門訓');
  assert.equal(course(orig.code).instructor_name, '乙老師');
  assert.equal(course(orig.code).title_en, orig.title_en);
  assert.equal(c.code, 'QA-1');
  assert.equal(c.instructor_name, '甲老師');
  assert.equal(course(orig.code).is_published, 1);
  assert.equal(course(orig.code).allow_self_apply, 1);
  assert.equal(lessons(orig.id)[0].id, prior.id);
  assert.equal(lessons(orig.id)[0].reading_content, '');
  assert.doesNotMatch(course(orig.code).description_zh_tw, /影片候補/);
  db.prepare('UPDATE courses SET is_published=0 WHERE id=?').run(c.id);
  assert.equal((await run([fresh], files))[0].added, 0);
  assert.equal(course('新課').is_published, 0);
  const renamed = folder('a', '【qa-1】【改名】【丙老師】【神學】【２學分】【２堂】');
  assert.equal((await run([renamed], files))[0].updated, true);
  assert.equal(course('QA-1').credits, 2);
  assert.equal(course('QA-1').is_published, 0);
  assert.equal(lessons(c.id)[0].title_zh_tw, '改名 第 1 堂');
  assert.equal((await run([fresh], { a:[video('other',1),video('v2',2)] }))[0].warning, true);
  assert.equal(course('QA-1').title_zh_tw,'改名');
  assert.equal((await run([folder('a','新課【0學分】【2堂】')],files))[0].warning,true);
  const [append] = await run([folder('a', fresh.name.replace('2堂','3堂'))], { a: [video('v4',3)] }, { async archive() { throw Error(); } });
  assert.equal(append.added, 1);
  assert.equal(append.warning, true);
  assert.equal(lessons(c.id).length, 3);
  const bad = folder('d','【QA-2】【不完整】【甲老師】【職場】【2學分】【2堂】');
  for (const pair of [[video('x',1)], [video('x',1),video('y',3)], [video('x',1),video('y',1)],
    [video('x',1),video('v2',2)], [video('x',1),{...video('y',2), size:'0'}], [video('x',1),folder('e','其他')]]) {
    const [r] = await run([bad], { d:pair });
    assert.ok(r.warning && !r.added);
    assert.equal(course('不完整'), undefined);
  }
  const dup = await run([fresh,folder('f',fresh.name.replace('新課','同號'))], files);
  assert.ok(dup.every(r => r.message.includes('合併')));
  const changing = [video('x',1),video('y',2)];
  const [changed] = await run([bad], { d:changing }, { async verifyFolder(){changing[1].size='200';} });
  assert.match(changed.message,/變動/);
  const [denied] = await run([bad], { d:[video('x',1),video('y',2)] }, { async verify(){throw Error('private');} });
  assert.doesNotMatch(denied.message,/private/);
  assert.equal(course('不完整'), undefined);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  console.log('PASS manual sync, idempotency, concurrency, archive, conflict and rollback');
} finally {
  db.close();
  rmSync(dir, {recursive:true, force:true});
}
