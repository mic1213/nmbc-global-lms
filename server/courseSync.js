import { NMBC_CURRICULUM } from './nmbcCurriculum.js';
import { db } from './db.js';
import { getDriveAccessToken, getDriveWriteAccessToken } from './gdrive.js';

const root = '1yW_s9EV1-F_TU1gQwgelkpxCyWNCv0d2';
const archiveName = '_已同步LMS';
const folderType = 'application/vnd.google-apps.folder';
const filesUrl = 'https://www.googleapis.com/drive/v3/files';
class SyncError extends Error {}
function check(ok, msg) {
  if (!ok) throw new SyncError(msg);
}
function explain(error) {
  return error instanceof SyncError ? error.message : '處理失敗，請檢查雲端硬碟連線與權限後重試。';
}

async function request(path, params, method = 'GET', range = false) {
  const { token } = await (method === 'PATCH' ? getDriveWriteAccessToken() : getDriveAccessToken());
  check(token, '請先設定 Google Drive 連線。');
  const query = new URLSearchParams({ supportsAllDrives: true, ...params });
  const headers = { Authorization: 'Bearer ' + token };
  if (range) headers.Range = 'bytes=0-15';
  const res = await fetch(filesUrl + path + '?' + query, { method, headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok || (range && res.status !== 206)) {
    await res.body?.cancel();
    throw new SyncError('Drive 無法讀取或操作檔案（HTTP ' + res.status + '），請檢查權限或稍後重試。');
  }
  return res;
}

const drive = {
  async list(parent) {
    const files = [];
    let pageToken = '';
    do {
      const res = await request('', {
        q: "'" + parent + "' in parents and trashed=false", pageSize: 1000, includeItemsFromAllDrives: true,
        fields: 'nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime,videoMediaMetadata(durationMillis))',
        ...(pageToken ? { pageToken } : {}),
      });
      const data = await res.json();
      check(!data.incompleteSearch && Array.isArray(data.files), 'Drive 清單不完整，請稍後重試。');
      files.push(...data.files);
      pageToken = data.nextPageToken;
    } while (pageToken);
    return files.sort((a, b) => a.id.localeCompare(b.id));
  },
  async verify(file) {
    const res = await request('/' + file.id, { alt: 'media' }, 'GET', true);
    if (res.headers.get('content-range') !== 'bytes 0-15/' + file.size) {
      await res.body?.cancel();
      throw new SyncError('影片大小或讀取範圍異常，請稍後重試。');
    }
    check((await res.arrayBuffer()).byteLength === 16, '影片無法分段讀取。');
  },
  async verifyFolder(folder) {
    const res = await request('/' + folder.id, { fields: 'parents,name,trashed' });
    const current = await res.json();
    check(!current.trashed && current.name === folder.name && current.parents?.includes(root), '資料夾已移動或改名，請重試。');
  },
  async archive(folder, destination) {
    const res = await request('/' + folder.id, { addParents: destination.id, removeParents: root, fields: 'parents' }, 'PATCH');
    check((await res.json()).parents?.includes(destination.id), '歸檔未確認');
  },
};

const clean = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const titleKey = value => clean(value).replace(/^\d+[.、]\s*/, '');
const format = '【課程編號】【課程名稱】【授課老師】【課程分類】【2學分】【12堂】';
function identify(name) {
  const fields = [...name.trim().matchAll(/【([^【】]+)】/gu)];
  check(fields.length === 6 && !name.replace(/【[^【】]+】/gu, '').trim(), '請使用 ' + format);
  const [code, title, instructor, category, creditLabel, lessonLabel] = fields.map(m => m[1].trim());
  const credits = creditLabel.normalize('NFKC').match(/^(\d{1,2}(?:\.\d{1,2})?)\s*學分$/u);
  const count = lessonLabel.normalize('NFKC').match(/^(\d{1,3})\s*堂$/u);
  check(code && title && instructor && category && credits && Number(count?.[1]) > 0, '六欄皆必填，請使用 ' + format);
  const rows = db.prepare('SELECT id,code,title_zh_tw,title_zh_cn,title_en,instructor_name,category,credits FROM courses').all();
  const key = clean(code);
  const matches = rows.filter(c => clean(c.code) === key);
  check(matches.length <= 1, '課號不唯一，請先在後台確認。');
  const course = matches[0];
  check(!rows.some(c => c.id !== course?.id && titleKey(c.title_zh_tw) === titleKey(title)),
    '同名課程已有其他課號，請核對編號。');
  return { code, title, instructor, category, credits: Number(credits[1]), count: Number(count[1]), key, course };
}

function readVideos(files) {
  check(files.length, '資料夾內沒有影片。');
  const videos = files.map(f => {
    check(f.mimeType === 'video/mp4' && /\.mp4$/i.test(f.name), '請只放 MP4 影片，另行移出「' + f.name + '」。');
    const stem = f.name.normalize('NFKC').slice(0, -4).trim();
    const match = stem.match(/第\s*(\d+)\s*[堂課講集]/) || stem.match(/^(\d+)(?=$|[\s._、-])/) || stem.match(/(\d+)$/);
    const number = Number(match?.[1]);
    check(Number.isSafeInteger(number) && number > 0, '無法辨識堂號，請重新命名「' + f.name + '」。');
    const duration = Math.round(Number(f.videoMediaMetadata?.durationMillis) / 1000);
    check(Number(f.size) >= 16 && Number.isSafeInteger(duration) && duration > 0, '第 ' + number + ' 堂尚無有效片長，請等 Drive 處理完成。');
    return { ...f, number, duration };
  }).sort((a, b) => a.number - b.number);
  for (let i = 1; i < videos.length; i++) {
    check(videos[i].number !== videos[i - 1].number, '第 ' + videos[i].number + ' 堂重號。');
    check(videos[i].number === videos[i - 1].number + 1, '缺少第 ' + (videos[i - 1].number + 1) + ' 堂。');
  }
  return videos;
}

// Strip only unedited curriculum boilerplate. Preserve any custom reading or description.
function clearPlaceholder(course, lesson) {
  const item = NMBC_CURRICULUM.find(x => x.code === course.code);
  if (!item) return;
  const original = `### ${item.titleTw}（${item.credits} 學分）\n\n本單元依據《國度生命力職場聖經學院課程學分表》項次 ${item.num} 建檔。\n\n- **影片狀態**：影片候補中（管理員可於後台綁定 Google Drive 影片連結）\n- **實體面授**：若有實體上課，教務處可直接勾選實體面授出席認列學分。`;
  if (lesson?.reading_content === original) {
    db.prepare("UPDATE lessons SET reading_content='',required_reading_seconds=0 WHERE id=?").run(lesson.id);
  }
  const descriptions = {
    description_zh_tw: [`《國度生命力職場聖經學院課程學分表》項次 ${item.num}（${item.credits} 學分・${item.category}）。`, '本課程影片候補中，管理員可隨時於後台綁定 Google Drive 課堂錄影或勾選實體面授。'],
    description_zh_cn: [`《国度生命力职场圣经学院课程学分表》项次 ${item.num}（${item.credits} 学分・${item.category}）。`, '本课程视频候补中，管理员可随时于后台绑定 Google Drive 课堂录像或勾选实体面授。'],
    description_en: [`NMBC Official Curriculum #${item.num} (${item.credits} Credits · ${item.category}).`, ' Course videos pending upload; admins may bind Google Drive recordings or mark in-person attendance.'],
  };
  for (const [column, [keep, pending]] of Object.entries(descriptions)) {
    if (course[column] === keep + pending || course[column] === keep) {
      // Category and credits are displayed from their own live fields.
      const summary = keep.split(/[（(]/)[0].trim();
      db.prepare('UPDATE courses SET ' + column + '=? WHERE id=?').run(summary, course.id);
    }
  }
}

// No network I/O while holding a SQLite write lock. One complete course per transaction.
function publish(name, target, videos) {
  db.exec('BEGIN IMMEDIATE');
  try {
    check(JSON.stringify(identify(name).course) === JSON.stringify(target.course), '課程資料已變動，請重新同步。');
    const { code, title, instructor, category, credits, count } = target;
    const old = target.course;
    const updated = old && (old.title_zh_tw !== title || old.instructor_name !== instructor ||
      old.category !== category || old.credits !== credits);
    if (!old) {
      db.prepare("INSERT INTO courses(code,title_zh_tw,title_zh_cn,title_en,instructor_name,category,credits,assignment_required,allowed_level_codes) VALUES(?,?,?,?,?,?,?,0,?)")
        .run(code, title, title, title, instructor, category, credits, JSON.stringify(['AUD','BACH','MAST','DOC']));
    } else if (updated) {
      // Preserve independently translated titles and custom lesson names.
      db.prepare("UPDATE courses SET title_zh_tw=?,title_zh_cn=?,title_en=?,instructor_name=?,category=?,credits=? WHERE id=?")
        .run(title, old.title_zh_cn === old.title_zh_tw ? title : old.title_zh_cn,
          old.title_en === old.title_zh_tw ? title : old.title_en, instructor, category, credits, old.id);
    }
    const course = db.prepare('SELECT * FROM courses WHERE code=?').get(old?.code ?? code);
    const lessons = db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY sort_order').all(course.id);
    const first = lessons[0];
    const placeholder = lessons.length === 1 && first.video_source_type === 'none' && !first.gdrive_file_id && !first.video_url &&
      first.hls_status === 'none' && first.title_zh_tw.endsWith('（影片候補）');
    if (placeholder) {
      check(!db.prepare('SELECT 1 FROM lesson_progress WHERE lesson_id=? UNION ALL SELECT 1 FROM study_logs WHERE lesson_id=?').get(first.id, first.id),
        '候補課堂已有學習紀錄，請人工確認。');
      lessons.pop();
    }
    check(lessons.every((l, i) => l.sort_order === i + 1 && l.gdrive_file_id && l.video_source_type === 'gdrive_api'),
      '原課堂包含其他來源或堂號不連續，請人工確認。');
    check(videos.at(-1).number === count && count >= lessons.length,
      '預期共 ' + count + ' 堂，原有 ' + lessons.length + ' 堂，這批最後一部為第 ' + videos.at(-1).number + ' 堂。');
    if (updated && !placeholder) clearPlaceholder(course);
    if (updated && old.title_zh_tw !== title) {
      for (const lesson of lessons) {
        const suffix = ' 第 ' + lesson.sort_order + ' 堂';
        if (lesson.title_zh_tw === old.title_zh_tw + suffix) {
          const enSuffix = ' · Session ' + lesson.sort_order;
          db.prepare("UPDATE lessons SET title_zh_tw=?,title_zh_cn=?,title_en=? WHERE id=?").run(title + suffix,
            lesson.title_zh_cn === old.title_zh_cn + suffix ? course.title_zh_cn + suffix : lesson.title_zh_cn,
            lesson.title_en === old.title_en + enSuffix ? course.title_en + enSuffix : lesson.title_en, lesson.id);
        }
      }
    }
    let added = 0;
    for (const { id, number, duration } of videos) {
      const bound = db.prepare('SELECT id FROM lessons WHERE gdrive_file_id=?').all(id);
      const existing = lessons[number - 1];
      if (existing && bound.length === 1 && existing.id === bound[0].id) continue;
      check(!existing && !bound.length, '第 ' + number + ' 堂或影片已被使用，不覆蓋既有內容。');
      check(number === lessons.length + added + 1, '請從第 ' + (lessons.length + added + 1) + ' 堂開始。');
      const values = [number, course.title_zh_tw + ' 第 ' + number + ' 堂', course.title_zh_cn + ' 第 ' + number + ' 堂',
        course.title_en + ' · Session ' + number, id, duration];
      if (placeholder && number === 1) {
        db.prepare("UPDATE lessons SET sort_order=?,title_zh_tw=?,title_zh_cn=?,title_en=?,gdrive_file_id=?,duration_seconds=?,video_source_type='gdrive_api' WHERE id=?")
          .run(...values, first.id);
        clearPlaceholder(course, first);
      } else {
        db.prepare("INSERT INTO lessons(sort_order,title_zh_tw,title_zh_cn,title_en,gdrive_file_id,duration_seconds,course_id,video_source_type,required_reading_seconds) VALUES(?,?,?,?,?,?,?,'gdrive_api',0)")
          .run(...values, course.id);
      }
      added++;
    }
    if (added) db.prepare('UPDATE courses SET is_published=1,allow_self_apply=1 WHERE id=?').run(course.id);
    db.exec('COMMIT');
    return { added, updated: Boolean(updated) };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function snapshot(files) {
  return JSON.stringify(files.map(f => [f.id, f.name, f.size, f.modifiedTime, f.mimeType, f.videoMediaMetadata?.durationMillis]));
}

async function processBatch(job, source) {
  const items = await source.list(root);
  const archives = items.filter(f => f.name === archiveName && f.mimeType === folderType);
  const queue = items.filter(f => f.name !== archiveName);
  job.total = queue.length;
  const keys = new Map();
  const titles = new Map();
  const plans = queue.map(folder => {
    try {
      check(folder.mimeType === folderType, '請將影片放入對應的課程資料夾。');
      const target = identify(folder.name);
      const title = titleKey(target.title);
      titles.set(title, (titles.get(title) || 0) + 1);
      keys.set(target.key, (keys.get(target.key) || 0) + 1);
      return { folder, target };
    } catch (error) { return { folder, error }; }
  });
  for (const { folder, target, error } of plans) {
    const name = job.current = folder.name;
    try {
      if (error) throw error;
      check(keys.get(target.key) === 1 && titles.get(titleKey(target.title)) === 1, '多個資料夾對應同一門課，請先合併。');
      const files = await source.list(folder.id);
      const before = snapshot(files);
      const videos = readVideos(files);
      for (const file of videos) await source.verify(file);
      await source.verifyFolder(folder);
      check(before === snapshot(await source.list(folder.id)), '上傳內容有變動，請完成後再試。');
      const { added, updated } = publish(name, target, videos);
      const result = { name, added, updated, message: (updated ? '已更新課程資料。' : '') +
        (added ? '新增 ' + added + ' 部，已開放選課。' : '影片均已存在，選課狀態不變。') };
      job.results.push(result);
      try {
        check(archives.length === 1, '歸檔位置不明');
        await source.archive(folder, archives[0]);
        result.message += '已歸檔。';
      } catch {
        result.warning = true;
        result.message += '未確認歸檔，請檢查「_已同步LMS」及移動權限。';
      }
    } catch (err) {
      job.results.push({ name, warning: true, message: '略過。' + explain(err) });
    }
  }
}

// The production LMS runs one Node process. No startup task, scheduler or Drive watcher.
let latest = { running: false, results: [] };
export function syncStatus() { return latest; }
export function startSync(source = drive) {
  if (latest.running) return latest;
  const job = latest = { running: true, total: 0, current: '', results: [] };
  processBatch(job, source)
    .catch(error => { job.error = explain(error); })
    .finally(() => {
      job.running = false;
      job.finished = new Date().toISOString();
      job.current = '';
    });
  return job;
}
