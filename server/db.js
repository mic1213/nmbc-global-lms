import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { NMBC_CURRICULUM } from './nmbcCurriculum.js';
import { NMBC_YOUTUBE_COURSE_VIDEOS } from './nmbcYoutubeVideos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.LMS_STORAGE_DIR ? path.resolve(process.env.LMS_STORAGE_DIR) : '';
const DATA_DIR = STORAGE_ROOT ? path.join(STORAGE_ROOT, 'db') : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'lms.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS academic_levels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name_zh_tw TEXT NOT NULL,
      name_zh_cn TEXT NOT NULL,
      name_en TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 1,
      required_credits REAL NOT NULL DEFAULT 36,
      min_completed_courses INTEGER NOT NULL DEFAULT 0,
      min_study_hours REAL NOT NULL DEFAULT 0,
      require_assignment_pass INTEGER NOT NULL DEFAULT 1,
      allow_credit_award INTEGER NOT NULL DEFAULT 1,
      graduation_note TEXT NOT NULL DEFAULT '',
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'teacher', 'student')),
      academic_level_id INTEGER REFERENCES academic_levels(id),
      country_code TEXT NOT NULL DEFAULT 'TW',
      timezone TEXT NOT NULL DEFAULT 'Asia/Taipei',
      preferred_lang TEXT NOT NULL DEFAULT 'zh-TW',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'on_leave', 'graduated', 'suspended')),
      notes TEXT DEFAULT '',
      active_session_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_level_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_level_id INTEGER REFERENCES academic_levels(id),
      to_level_id INTEGER REFERENCES academic_levels(id),
      reason TEXT DEFAULT '',
      changed_by INTEGER REFERENCES users(id),
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      title_zh_tw TEXT NOT NULL,
      title_zh_cn TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_zh_tw TEXT DEFAULT '',
      description_zh_cn TEXT DEFAULT '',
      description_en TEXT DEFAULT '',
      instructor_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '聖經研究',
      credits REAL NOT NULL DEFAULT 2.0,
      target_level_id INTEGER REFERENCES academic_levels(id),
      allowed_level_codes TEXT NOT NULL DEFAULT '["BACH","MAST","AUD"]',
      allow_self_apply INTEGER NOT NULL DEFAULT 1,
      cover_image TEXT DEFAULT '/covers/cover-1.svg',
      required_watch_percent INTEGER NOT NULL DEFAULT 80,
      assignment_required INTEGER NOT NULL DEFAULT 1,
      assignment_title TEXT DEFAULT '',
      assignment_prompt TEXT DEFAULT '',
      assignment_due_at TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS course_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'ENROLLED', 'REJECTED', 'REVOKED')),
      source TEXT NOT NULL DEFAULT 'student_apply' CHECK(source IN ('admin_assigned', 'student_apply')),
      apply_reason TEXT DEFAULT '',
      review_note TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      requested_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT DEFAULT '',
      UNIQUE(course_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 1,
      title_zh_tw TEXT NOT NULL,
      title_zh_cn TEXT NOT NULL,
      title_en TEXT NOT NULL,
      video_source_type TEXT NOT NULL DEFAULT 'demo_local'
        CHECK(video_source_type IN ('demo_local', 'gdrive_api', 'gdrive_embed', 'direct_url', 'none')),
      gdrive_file_id TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 45,
      reading_content TEXT DEFAULT '',
      required_reading_seconds INTEGER NOT NULL DEFAULT 30,
      hls_status TEXT NOT NULL DEFAULT 'none',
      hls_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS lesson_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      watched_segments TEXT NOT NULL DEFAULT '[]',
      unique_watched_seconds REAL NOT NULL DEFAULT 0,
      total_watch_seconds REAL NOT NULL DEFAULT 0,
      max_reached_position REAL NOT NULL DEFAULT 0,
      last_position REAL NOT NULL DEFAULT 0,
      reading_seconds REAL NOT NULL DEFAULT 0,
      is_completed INTEGER NOT NULL DEFAULT 0,
      last_heartbeat_at TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, lesson_id)
    );

    CREATE TABLE IF NOT EXISTS study_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      activity_type TEXT NOT NULL CHECK(activity_type IN ('video', 'reading', 'embed_study')),
      delta_seconds REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 1,
      content_text TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      file_path TEXT DEFAULT '',
      file_size INTEGER DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED', 'APPROVED', 'NEEDS_REVISION')),
      score REAL,
      feedback TEXT DEFAULT '',
      graded_by INTEGER REFERENCES users(id),
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      graded_at TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS course_credits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      credits_earned REAL NOT NULL DEFAULT 0,
      watch_percent_snapshot REAL NOT NULL DEFAULT 0,
      total_study_seconds_snapshot REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK(status IN ('IN_PROGRESS', 'AWARDED')),
      awarded_at TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS course_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'handout' CHECK(category IN ('handout', 'supplement', 'link')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      external_url TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_bachelor_courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      note TEXT NOT NULL DEFAULT '',
      marked_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'SENT',
      error_message TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'gmail_smtp',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_lesson_progress_user ON lesson_progress(user_id);
    CREATE INDEX IF NOT EXISTS idx_study_logs_user ON study_logs(user_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_submissions_course_user ON assignment_submissions(course_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_credits_user ON course_credits(user_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_user ON course_enrollments(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_enrollments_course ON course_enrollments(course_id, status);
    CREATE INDEX IF NOT EXISTS idx_materials_course ON course_materials(course_id);
    CREATE INDEX IF NOT EXISTS idx_bachelor_courses_user ON student_bachelor_courses(user_id);
  `);

  runSafeMigrations();
  db.exec(`
    CREATE TABLE IF NOT EXISTS login_sessions (
      sid TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS login_user ON login_sessions(user_id);
    CREATE TRIGGER IF NOT EXISTS invalidate_login
    AFTER UPDATE OF password_hash,role,status ON users
    WHEN OLD.password_hash <> NEW.password_hash OR OLD.role <> NEW.role OR OLD.status <> NEW.status
    BEGIN
      DELETE FROM login_sessions WHERE user_id=NEW.id;
    END;
  `);

  const countUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (countUsers === 0) {
    seedInitialData();
  }

  ensureThreeDegreeTracks();
  ensureNmbcCorinthiansCourse();
  ensureOfficialNmbcCurriculum();
  ensureNmbcYoutubeCourseVideos();
  // Recreating removed staff on every restart defeats account management.
  if (countUsers===0) ensureOfficialNmbcStaffAccounts();
  db.exec(`
    CREATE TABLE IF NOT EXISTS archived_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prior TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS prevent_archived_activation
      BEFORE UPDATE OF status ON users WHEN NEW.status<>'suspended'
      AND EXISTS(SELECT 1 FROM archived_accounts WHERE user_id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'archived account'); END;
  `);
  ensureInitialEnrollments();
  ensureInitialCourseMaterials();
}

function ensureInitialCourseMaterials() {
  const cor = db.prepare("SELECT id FROM courses WHERE code = 'COR-101'").get();
  if (!cor) return;
  const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM course_materials WHERE course_id = ?').get(cor.id).cnt;
  if (existingCount > 0) return;

  const insertMat = db.prepare(`
    INSERT INTO course_materials (course_id, category, title, description, file_name, file_path, file_size, external_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertMat.run(
    cor.id,
    'handout',
    '哥林多前書 (一) 課程講義與結構大綱',
    '涵蓋第一至第三堂課核心經文整理、教會背景與課堂重點筆記（教務後台可隨時替換為 PDF／Word 講義檔）。',
    '',
    '',
    0,
    'https://drive.google.com/drive/folders/1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8'
  );
  insertMat.run(
    cor.id,
    'supplement',
    '小組討論與職場應用補充題綱',
    '課後省思與作業撰寫參考指南，協助將哥林多前書教會運作原則落實於職場與服事。',
    '',
    '',
    0,
    'https://drive.google.com/drive/folders/1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8'
  );
}

function ensureOfficialNmbcCurriculum() {
  const insertCourse = db.prepare(`
    INSERT INTO courses (
      code, title_zh_tw, title_zh_cn, title_en,
      description_zh_tw, description_zh_cn, description_en,
      instructor_name, category, credits, target_level_id, allowed_level_codes, allow_self_apply, cover_image,
      required_watch_percent, assignment_required, assignment_title,
      assignment_prompt, assignment_due_at, is_published
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, 80, 1, ?, ?, ?, 1)
  `);
  const insertLesson = db.prepare(`
    INSERT INTO lessons (
      course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
      video_source_type, gdrive_file_id, video_url, duration_seconds,
      reading_content, required_reading_seconds
    ) VALUES (?, 1, ?, ?, ?, 'none', '', '', 30, ?, 20)
  `);

  for (const item of NMBC_CURRICULUM) {
    const existing = db.prepare('SELECT id, title_zh_tw, credits FROM courses WHERE code = ?').get(item.code);
    if (existing) {
      // Preserve admin edits on existing courses; only normalize legacy demo title of COR-101 if untouched
      if (item.code === 'COR-101' && String(existing.title_zh_tw || '').startsWith('2025_09 哥林多前書')) {
        db.prepare('UPDATE courses SET title_zh_tw = ?, title_zh_cn = ? WHERE id = ?').run(
          '15. 哥林多前書（從哥林多前書看教會運作）',
          '15. 哥林多前书（从哥林多前书看教会运作）',
          existing.id
        );
      }
      continue;
    }

    const paddedNum = String(item.num).padStart(2, '0');
    const titleTw = `${paddedNum}. ${item.titleTw}`;
    const titleCn = `${paddedNum}. ${item.titleCn}`;
    const descTw = `《國度生命力職場聖經學院課程學分表》項次 ${item.num}（${item.credits} 學分・${item.category}）。本課程影片候補中，管理員可隨時於後台綁定 Google Drive 課堂錄影或勾選實體面授。`;
    const descCn = `《国度生命力职场圣经学院课程学分表》项次 ${item.num}（${item.credits} 学分・${item.category}）。本课程视频候补中，管理员可随时于后台绑定 Google Drive 课堂录像或勾选实体面授。`;
    const descEn = `NMBC Official Curriculum #${item.num} (${item.credits} Credits · ${item.category}). Course videos pending upload; admins may bind Google Drive recordings or mark in-person attendance.`;

    const info = insertCourse.run(
      item.code,
      titleTw,
      titleCn,
      `${paddedNum}. ${item.titleEn}`,
      descTw,
      descCn,
      descEn,
      '朱植森院長 / 鍾采靈院長',
      item.category,
      item.credits,
      '["AUD","BACH","MAST","DOC"]',
      item.cover || '/covers/cover-1.svg',
      `${item.titleTw} 課後實踐與反思作業`,
      `請在完成《${item.titleTw}》（${item.credits} 學分）課程修習後，結合教會或職場處境撰寫心得與實踐反思報告。`,
      '2027-06-30T15:59:00.000Z'
    );

    insertLesson.run(
      Number(info.lastInsertRowid),
      `${item.titleTw} — 第 1 堂（影片候補）`,
      `${item.titleCn} — 第 1 堂（视频候补）`,
      `${item.titleEn} — Session 1 (Video Pending)`,
      `### ${item.titleTw}（${item.credits} 學分）\n\n本單元依據《國度生命力職場聖經學院課程學分表》項次 ${item.num} 建檔。\n\n- **影片狀態**：影片候補中（管理員可於後台綁定 Google Drive 影片連結）\n- **實體面授**：若有實體上課，教務處可直接勾選實體面授出席認列學分。`
    );
  }

  // Migrate legacy demo placeholder courses (GLB-101, RES-202, DIG-305) cleanly off the active catalog
  const legacyMap = [
    ['GLB-101', 'NMBC-01'],
    ['RES-202', 'NMBC-07'],
    ['DIG-305', 'NMBC-17'],
  ];
  for (const [oldCode, newCode] of legacyMap) {
    const oldCourse = db.prepare('SELECT id FROM courses WHERE code = ?').get(oldCode);
    const newCourse = db.prepare('SELECT id FROM courses WHERE code = ?').get(newCode);
    if (oldCourse && newCourse) {
      // Re-point enrollments & submissions if student not already in newCourse
      const oldEnrolls = db.prepare('SELECT * FROM course_enrollments WHERE course_id = ?').all(oldCourse.id);
      for (const e of oldEnrolls) {
        const exists = db.prepare('SELECT id FROM course_enrollments WHERE course_id = ? AND user_id = ?').get(newCourse.id, e.user_id);
        if (!exists) {
          db.prepare('UPDATE course_enrollments SET course_id = ? WHERE id = ?').run(newCourse.id, e.id);
        }
      }
      db.prepare('UPDATE assignment_submissions SET course_id = ? WHERE course_id = ?').run(newCourse.id, oldCourse.id);
      db.prepare('DELETE FROM courses WHERE id = ?').run(oldCourse.id);
    }
  }
}

/**
 * Idempotently syncs all 5 course video folders (39 MP4 lectures) from
 * Google Shared Drive `NMBC職場聖經學院 / 1.課程影片 / youtube` into the database:
 * - Upgrades placeholder "影片候補" lessons in-place (preserving IDs & attendance/progress)
 * - Appends any missing lectures sorted naturally (1..N) using `gdrive_api` (0 GB VPS disk!)
 * - Preserves existing HLS-transcoded lessons (e.g., COR-101 lessons 1-3) and student progress
 */
function ensureNmbcYoutubeCourseVideos() {
  const insertLesson = db.prepare(`
    INSERT INTO lessons (
      course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
      video_source_type, gdrive_file_id, video_url, duration_seconds,
      reading_content, required_reading_seconds
    ) VALUES (?, ?, ?, ?, ?, 'gdrive_api', ?, '', 3600, ?, 20)
  `);

  const upgradePlaceholder = db.prepare(`
    UPDATE lessons
    SET sort_order = ?, title_zh_tw = ?, title_zh_cn = ?, title_en = ?,
        video_source_type = 'gdrive_api', gdrive_file_id = ?, video_url = '',
        duration_seconds = CASE WHEN duration_seconds < 60 THEN 3600 ELSE duration_seconds END,
        reading_content = ?
    WHERE id = ?
  `);

  for (const pack of NMBC_YOUTUBE_COURSE_VIDEOS) {
    const course = db.prepare('SELECT * FROM courses WHERE code = ?').get(pack.courseCode);
    if (!course) continue;

    const existingLessons = db
      .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
      .all(course.id);

    const byDriveId = new Map();
    let placeholderLesson = null;
    for (const l of existingLessons) {
      if (l.gdrive_file_id) {
        byDriveId.set(l.gdrive_file_id, l);
      } else if (!placeholderLesson && l.video_source_type === 'none') {
        placeholderLesson = l;
      }
    }

    for (const v of pack.videos) {
      const titleTw = `${pack.folderName} 第 ${v.num} 堂`;
      const titleCn = `${pack.folderName} 第 ${v.num} 堂`;
      const titleEn = `${pack.folderName} — Session ${v.num}`;
      const sizeLabel = v.sizeMB >= 1024 ? `${(v.sizeMB / 1024).toFixed(2)} GB` : `${v.sizeMB} MB`;
      const reading = `### ${titleTw}\n\n本單元已串接共用雲端硬碟《NMBC職場聖經學院 / 1.課程影片 / youtube / ${pack.folderName}》原始課堂錄影：\`${v.fileName}\`（${sizeLabel}）。\n\n- **串流模式**：由後端透過 Google Drive Service Account 加密驗證即時串流播放（免佔用伺服器硬碟，並套用上方置中半透明學號浮水印與防快轉時數追蹤）。\n- **實體面授**：若有實體上課，教務處可直接勾選實體面授出席認列完課。`;

      const existing = byDriveId.get(v.gdriveId);
      if (existing) {
        // Keep existing lesson ID, HLS transcode cache, duration & student progress untouched;
        // switch legacy gdrive_embed -> gdrive_api and normalize old "(一) 1.mp4" titles -> "第 1 堂".
        if (existing.video_source_type === 'gdrive_embed') {
          db.prepare("UPDATE lessons SET video_source_type = 'gdrive_api' WHERE id = ?").run(existing.id);
        }
        const curTitle = String(existing.title_zh_tw || '');
        if (curTitle.includes('.mp4') || curTitle.includes('(一)')) {
          db.prepare('UPDATE lessons SET title_zh_tw = ?, title_zh_cn = ?, title_en = ? WHERE id = ?').run(
            titleTw,
            titleCn,
            titleEn,
            existing.id
          );
        }
        continue;
      }

      if (placeholderLesson) {
        upgradePlaceholder.run(v.num, titleTw, titleCn, titleEn, v.gdriveId, reading, placeholderLesson.id);
        byDriveId.set(v.gdriveId, placeholderLesson);
        placeholderLesson = null;
      } else {
        insertLesson.run(course.id, v.num, titleTw, titleCn, titleEn, v.gdriveId, reading);
      }
    }

    // Update course description only if it still holds the old pending/3-lesson text
    const curDesc = String(course.description_zh_tw || '');
    if (
      !curDesc ||
      curDesc.includes('影片候補中') ||
      curDesc.includes('2025_09_哥林多前書1') ||
      curDesc.includes('三堂真實課堂錄影')
    ) {
      db.prepare('UPDATE courses SET description_zh_tw = ?, description_zh_cn = ?, description_en = ? WHERE id = ?').run(
        pack.descTw,
        pack.descCn,
        pack.descEn,
        course.id
      );
    }
  }
}

/**
 * Ensures the 4 official NMBC staff accounts exist (without overwriting passwords if already created)
 * and safely removes legacy seeded Admin/Teacher accounts after re-pointing FK references.
 */
function ensureOfficialNmbcStaffAccounts() {
  const officialStaff = [
    {
      code: 'micpu',
      email: 'micpu@nmbc-academy.org',
      name: '濮誌慶',
      role: 'admin',
      defaultPass: 'admin123',
      notes: '管理員',
    },
    {
      code: 'jesshuang',
      email: 'jesshuang@nmbc-academy.org',
      name: '黃佳穗',
      role: 'admin',
      defaultPass: 'admin123',
      notes: '秘書',
    },
    {
      code: 'peterchu',
      email: 'peterchu@nmbc-academy.org',
      name: '朱植森',
      role: 'teacher',
      defaultPass: 't123456',
      notes: '院長',
    },
    {
      code: 'debbychung',
      email: 'debbychung@nmbc-academy.org',
      name: '鍾采靈',
      role: 'teacher',
      defaultPass: 't123456',
      notes: '院長',
    },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (student_code, email, password_hash, full_name, role, academic_level_id, country_code, timezone, preferred_lang, status, notes)
    VALUES (?, ?, ?, ?, ?, NULL, 'TW', 'Asia/Taipei', 'zh-TW', 'active', ?)
  `);

  for (const s of officialStaff) {
    const existing = db
      .prepare('SELECT id FROM users WHERE lower(student_code) = lower(?) OR lower(email) = lower(?)')
      .get(s.code, s.email);
    if (!existing) {
      const hash = bcrypt.hashSync(process.env.NODE_ENV === 'production' ? randomBytes(32).toString('hex') : s.defaultPass, 10);
      insertUser.run(s.code, s.email, hash, s.name, s.role, s.notes);
    }
  }

  // Safely remove legacy seeded Admin & Teacher accounts after transferring FK references to micpu
  const primaryAdmin = db
    .prepare("SELECT id FROM users WHERE lower(student_code) = 'micpu' OR lower(email) = 'micpu@nmbc-academy.org'")
    .get();
  if (!primaryAdmin) return;

  const legacyAccounts = db
    .prepare(`
      SELECT id FROM users
      WHERE lower(email) IN ('admin@meridian-lms.edu', 'teacher@nmbc-lms.edu')
         OR upper(student_code) IN ('ADM-0001', 'TCH-2026-001')
    `)
    .all();

  for (const old of legacyAccounts) {
    if (old.id === primaryAdmin.id) continue;
    db.prepare('UPDATE academic_level_history SET changed_by = ? WHERE changed_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('UPDATE course_enrollments SET reviewed_by = ? WHERE reviewed_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('UPDATE assignment_submissions SET graded_by = ? WHERE graded_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('UPDATE course_materials SET created_by = ? WHERE created_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('UPDATE lesson_progress SET in_person_marked_by = ? WHERE in_person_marked_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('UPDATE student_bachelor_courses SET marked_by = ? WHERE marked_by = ?').run(primaryAdmin.id, old.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(old.id);
  }
}

function runSafeMigrations() {
  // Safely widen users.role CHECK constraint to include 'teacher' on existing databases
  const usersTableDef = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  // Preserve existing user IDs, login/archival guards and the autoincrement high-water mark.
  const emailRequired = db.prepare("PRAGMA table_info(users)").all().some(c=>c.name==='email' && c.notnull);
  if (emailRequired || !usersTableDef.sql.includes("'teacher'")) {
    const objects=db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='users' AND type IN ('trigger','index') AND sql IS NOT NULL").all();
    const seq=db.prepare("SELECT seq FROM sqlite_sequence WHERE name='users'").get()?.seq || 0;
    const existingCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const colList = existingCols.join(', ');
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_code TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'teacher', 'student')),
          academic_level_id INTEGER REFERENCES academic_levels(id),
          country_code TEXT NOT NULL DEFAULT 'TW',
          timezone TEXT NOT NULL DEFAULT 'Asia/Taipei',
          preferred_lang TEXT NOT NULL DEFAULT 'zh-TW',
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'on_leave', 'graduated', 'suspended')),
          notes TEXT DEFAULT '',
          active_session_id TEXT NOT NULL DEFAULT '',
          custom_required_credits REAL,
          credit_adjustment REAL NOT NULL DEFAULT 0,
          credit_adjustment_note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      db.exec(`INSERT INTO users_new (${colList}) SELECT ${colList} FROM users;`);
      db.exec('DROP TABLE users;');
      db.exec('ALTER TABLE users_new RENAME TO users;');
      for (const obj of objects) db.exec(obj.sql);
      db.prepare("UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name='users'").run(seq);
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('User migration failed integrity check');
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('require_setup')) {
    db.exec('ALTER TABLE users ADD COLUMN require_setup INTEGER NOT NULL DEFAULT 0 CHECK(require_setup IN (0,1))');
  }
  if (!userCols.includes('email_pending')) {
    db.exec('ALTER TABLE users ADD COLUMN email_pending INTEGER NOT NULL DEFAULT 0 CHECK(email_pending IN (0,1))');
  }
  if (!userCols.includes('active_session_id')) {
    db.exec("ALTER TABLE users ADD COLUMN active_session_id TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.includes('custom_required_credits')) {
    db.exec('ALTER TABLE users ADD COLUMN custom_required_credits REAL');
  }
  if (!userCols.includes('credit_adjustment')) {
    db.exec('ALTER TABLE users ADD COLUMN credit_adjustment REAL NOT NULL DEFAULT 0');
  }
  if (!userCols.includes('credit_adjustment_note')) {
    db.exec("ALTER TABLE users ADD COLUMN credit_adjustment_note TEXT NOT NULL DEFAULT ''");
  }

  const lessonCols = db.prepare('PRAGMA table_info(lessons)').all().map((c) => c.name);
  if (!lessonCols.includes('hls_status')) {
    db.exec("ALTER TABLE lessons ADD COLUMN hls_status TEXT NOT NULL DEFAULT 'none'");
  }
  if (!lessonCols.includes('hls_error')) {
    db.exec("ALTER TABLE lessons ADD COLUMN hls_error TEXT NOT NULL DEFAULT ''");
  }

  const lpCols = db.prepare('PRAGMA table_info(lesson_progress)').all().map((c) => c.name);
  if (!lpCols.includes('live_attended')) {
    db.exec('ALTER TABLE lesson_progress ADD COLUMN live_attended INTEGER NOT NULL DEFAULT 0 CHECK(live_attended IN (0,1))');
  }
  if (!lpCols.includes('in_person_attended')) {
    db.exec('ALTER TABLE lesson_progress ADD COLUMN in_person_attended INTEGER NOT NULL DEFAULT 0');
  }
  if (!lpCols.includes('in_person_marked_by')) {
    db.exec('ALTER TABLE lesson_progress ADD COLUMN in_person_marked_by INTEGER');
  }
  if (!lpCols.includes('in_person_marked_at')) {
    db.exec("ALTER TABLE lesson_progress ADD COLUMN in_person_marked_at TEXT NOT NULL DEFAULT ''");
  }

  const enrollCols = db.prepare('PRAGMA table_info(course_enrollments)').all().map((c) => c.name);
  if (!enrollCols.includes('custom_credits')) {
    db.exec('ALTER TABLE course_enrollments ADD COLUMN custom_credits REAL');
  }
  if (!enrollCols.includes('study_mode')) {
    db.exec("ALTER TABLE course_enrollments ADD COLUMN study_mode TEXT NOT NULL DEFAULT 'online'");
  }

  const levelCols = db.prepare('PRAGMA table_info(academic_levels)').all().map((c) => c.name);
  if (!levelCols.includes('min_completed_courses')) {
    db.exec('ALTER TABLE academic_levels ADD COLUMN min_completed_courses INTEGER NOT NULL DEFAULT 0');
  }
  if (!levelCols.includes('min_study_hours')) {
    db.exec('ALTER TABLE academic_levels ADD COLUMN min_study_hours REAL NOT NULL DEFAULT 0');
  }
  if (!levelCols.includes('require_assignment_pass')) {
    db.exec('ALTER TABLE academic_levels ADD COLUMN require_assignment_pass INTEGER NOT NULL DEFAULT 1');
  }
  if (!levelCols.includes('allow_credit_award')) {
    db.exec('ALTER TABLE academic_levels ADD COLUMN allow_credit_award INTEGER NOT NULL DEFAULT 1');
  }
  if (!levelCols.includes('graduation_note')) {
    db.exec("ALTER TABLE academic_levels ADD COLUMN graduation_note TEXT NOT NULL DEFAULT ''");
  }

  const courseCols = db.prepare('PRAGMA table_info(courses)').all().map((c) => c.name);
  if (!courseCols.includes('allowed_level_codes')) {
    db.exec(`ALTER TABLE courses ADD COLUMN allowed_level_codes TEXT NOT NULL DEFAULT '["BACH","MAST","AUD"]'`);
  }
  if (!courseCols.includes('allow_self_apply')) {
    db.exec('ALTER TABLE courses ADD COLUMN allow_self_apply INTEGER NOT NULL DEFAULT 1');
  }
  if (!courseCols.includes('category')) {
    db.exec("ALTER TABLE courses ADD COLUMN category TEXT NOT NULL DEFAULT '聖經研究'");
  }

  const subCols = db.prepare('PRAGMA table_info(assignment_submissions)').all().map((c) => c.name);
  if (!subCols.includes('gdrive_file_id')) {
    db.exec("ALTER TABLE assignment_submissions ADD COLUMN gdrive_file_id TEXT NOT NULL DEFAULT ''");
  }
  if (!subCols.includes('gdrive_web_url')) {
    db.exec("ALTER TABLE assignment_submissions ADD COLUMN gdrive_web_url TEXT NOT NULL DEFAULT ''");
  }
  if (!subCols.includes('gdrive_sync_status')) {
    db.exec("ALTER TABLE assignment_submissions ADD COLUMN gdrive_sync_status TEXT NOT NULL DEFAULT ''");
  }
  if (!subCols.includes('gdrive_sync_error')) {
    db.exec("ALTER TABLE assignment_submissions ADD COLUMN gdrive_sync_error TEXT NOT NULL DEFAULT ''");
  }
}

/**
 * Ensures the 4 canonical NMBC student tracks exist:
 * - 旁聽生 (AUD, 0 學分)
 * - 學士生 (BACH, 40 學分)
 * - 碩士生 (MAST, 60 學分)
 * - 博士生 (DOC, 80 學分)
 * Graduation eligibility is purely credit-based (滿足學分即可), while preserving full admin adjustability.
 */
function ensureThreeDegreeTracks() {
  const upsertTrack = db.prepare(`
    INSERT INTO academic_levels (
      code, name_zh_tw, name_zh_cn, name_en, sort_order,
      required_credits, min_completed_courses, min_study_hours,
      require_assignment_pass, allow_credit_award, graduation_note, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const hasBach = db.prepare("SELECT id FROM academic_levels WHERE code = 'BACH'").get();
  if (!hasBach) {
    upsertTrack.run(
      'AUD', '旁聽生', '旁听生', 'Audit Student', 1,
      0, 0, 0, 0, 0,
      '旁聽裝備學習（預設不計學位學分，後台可調整）。',
      '開放職場與海外弟兄姊妹旁聽裝備，系統仍紀錄上課時數。'
    );
    upsertTrack.run(
      'BACH', '學士生', '学士生', 'Bachelor Student', 2,
      40, 0, 0, 1, 1,
      '須修滿 40 學分（滿足學分即可畢業，後台可自由調整）。',
      '正式學士學位修業學籍，完整修課並通過考核取得學分。'
    );
    upsertTrack.run(
      'MAST', '碩士生', '硕士生', 'Master Student', 3,
      60, 0, 0, 1, 1,
      '須修滿 60 學分（滿足學分即可畢業；學士已修課程將自動比對排除，後台可自由調整）。',
      '正式碩士學位修業學籍，可修讀高階研究與治理課程。'
    );
    upsertTrack.run(
      'DOC', '博士生', '博士生', 'Doctor Student', 4,
      80, 0, 0, 1, 1,
      '須修滿 80 學分（滿足學分即可畢業，後台可自由調整）。',
      '正式博士學位修業學籍，深入裝備國度治理與聖經神學研究。'
    );

    const bachId = db.prepare("SELECT id FROM academic_levels WHERE code = 'BACH'").get().id;
    const mastId = db.prepare("SELECT id FROM academic_levels WHERE code = 'MAST'").get().id;
    const audId = db.prepare("SELECT id FROM academic_levels WHERE code = 'AUD'").get().id;
    const docId = db.prepare("SELECT id FROM academic_levels WHERE code = 'DOC'").get().id;

    // Map any legacy L1-L5 students cleanly onto BACH / MAST / AUD
    const students = db.prepare("SELECT id, student_code, academic_level_id FROM users WHERE role = 'student'").all();
    for (const s of students) {
      let targetId = bachId;
      if (s.student_code === 'STD-2026-002' || s.student_code === 'STD-2026-004') targetId = mastId;
      else if (s.student_code === 'STD-2026-005' || s.student_code === 'STD-2026-007') targetId = audId;
      db.prepare('UPDATE users SET academic_level_id = ? WHERE id = ?').run(targetId, s.id);
    }

    // Clear target_level_id references to legacy L1-L5 before removing unused legacy rows
    db.prepare('UPDATE courses SET target_level_id = NULL WHERE target_level_id NOT IN (?, ?, ?, ?)').run(audId, bachId, mastId, docId);
    db.prepare('UPDATE academic_level_history SET from_level_id = ? WHERE from_level_id IS NOT NULL AND from_level_id NOT IN (?, ?, ?, ?)').run(bachId, audId, bachId, mastId, docId);
    db.prepare('UPDATE academic_level_history SET to_level_id = ? WHERE to_level_id IS NOT NULL AND to_level_id NOT IN (?, ?, ?, ?)').run(mastId, audId, bachId, mastId, docId);
    db.prepare("DELETE FROM academic_levels WHERE code NOT IN ('AUD', 'BACH', 'MAST', 'DOC')").run();
  }

  // Ensure DOC track exists on existing databases
  const hasDoc = db.prepare("SELECT id FROM academic_levels WHERE code = 'DOC'").get();
  if (!hasDoc) {
    upsertTrack.run(
      'DOC', '博士生', '博士生', 'Doctor Student', 4,
      80, 0, 0, 1, 1,
      '須修滿 80 學分（滿足學分即可畢業，後台可自由調整）。',
      '正式博士學位修業學籍，深入裝備國度治理與聖經神學研究。'
    );
  }

  // One-time safe migration on existing DBs: upgrade BACH->40, MAST->60, DOC->80, clear min_courses/min_hours,
  // and include DOC in course allowed_level_codes — afterwards admin edits to required_credits are preserved!
  const migrated = db.prepare("SELECT value FROM system_settings WHERE key = 'tracks_four_tier_v1'").get();
  if (!migrated) {
    db.prepare(`
      UPDATE academic_levels
      SET sort_order = 1, min_completed_courses = 0, min_study_hours = 0,
          graduation_note = '旁聽裝備學習（預設不計學位學分，後台可調整）。'
      WHERE code = 'AUD'
    `).run();
    db.prepare(`
      UPDATE academic_levels
      SET sort_order = 2, required_credits = 40, min_completed_courses = 0, min_study_hours = 0,
          graduation_note = '須修滿 40 學分（滿足學分即可畢業，後台可自由調整）。'
      WHERE code = 'BACH'
    `).run();
    db.prepare(`
      UPDATE academic_levels
      SET sort_order = 3, required_credits = 60, min_completed_courses = 0, min_study_hours = 0,
          graduation_note = '須修滿 60 學分（滿足學分即可畢業；學士已修課程將自動比對排除，後台可自由調整）。'
      WHERE code = 'MAST'
    `).run();
    db.prepare(`
      UPDATE academic_levels
      SET sort_order = 4, required_credits = 80, min_completed_courses = 0, min_study_hours = 0,
          graduation_note = '須修滿 80 學分（滿足學分即可畢業，後台可自由調整）。'
      WHERE code = 'DOC'
    `).run();

    // Ensure all courses that allow MAST also allow DOC
    const allCourses = db.prepare('SELECT id, allowed_level_codes FROM courses').all();
    const updAllowed = db.prepare('UPDATE courses SET allowed_level_codes = ? WHERE id = ?');
    for (const c of allCourses) {
      try {
        const arr = JSON.parse(c.allowed_level_codes || '[]');
        if (Array.isArray(arr) && arr.includes('MAST') && !arr.includes('DOC')) {
          arr.push('DOC');
          updAllowed.run(JSON.stringify(arr), c.id);
        }
      } catch {
        updAllowed.run('["AUD","BACH","MAST","DOC"]', c.id);
      }
    }

    db.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('tracks_four_tier_v1', '1')").run();
  }
}

function ensureInitialEnrollments() {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM course_enrollments').get().cnt;
  if (cnt > 0) return;

  const getUserId = (code) => db.prepare('SELECT id FROM users WHERE student_code = ?').get(code)?.id;
  const getCourseId = (code) => db.prepare('SELECT id FROM courses WHERE code = ?').get(code)?.id;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO course_enrollments (
      course_id, user_id, status, source, apply_reason, review_note, reviewed_by, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const nowIso = new Date().toISOString();
  const pairs = [
    // 林佳穎 (BACH 學士生): enrolled in COR-101 & GLB-101; can apply for DIG-305 in Course Hall; RES-202 is MAST-only!
    ['COR-101', 'STD-2026-001', 'ENROLLED', 'admin_assigned', '', '教務處開學統一配課', 1, nowIso],
    ['GLB-101', 'STD-2026-001', 'ENROLLED', 'admin_assigned', '', '學士班核心必修', 1, nowIso],
    // Emily Chen (MAST 碩士生): enrolled in COR-101, GLB-101, RES-202; pending application for DIG-305!
    ['COR-101', 'STD-2026-002', 'ENROLLED', 'admin_assigned', '', '碩士班必修配課', 1, nowIso],
    ['GLB-101', 'STD-2026-002', 'ENROLLED', 'admin_assigned', '', '教務處配課', 1, nowIso],
    ['RES-202', 'STD-2026-002', 'ENROLLED', 'admin_assigned', '', '碩士研究必修', 1, nowIso],
    ['DIG-305', 'STD-2026-002', 'PENDING', 'student_apply', '希望學習跨時區數位協作，協助紐約教會與亞洲團隊連線服事。', '', null, ''],
    // Marcus Wu (BACH 學士生): enrolled in COR-101; pending application for GLB-101!
    ['COR-101', 'STD-2026-003', 'ENROLLED', 'admin_assigned', '', '溫哥華遠距班配課', 1, nowIso],
    ['GLB-101', 'STD-2026-003', 'PENDING', 'student_apply', '目前在北美職場帶領跨國專案，希望能選修跨文化領導力課程。', '', null, ''],
    // Layla (MAST 碩士生)
    ['COR-101', 'STD-2026-004', 'ENROLLED', 'admin_assigned', '', '杜拜分部碩士配課', 1, nowIso],
    ['GLB-101', 'STD-2026-004', 'ENROLLED', 'admin_assigned', '', '杜拜分部碩士配課', 1, nowIso],
    ['DIG-305', 'STD-2026-004', 'ENROLLED', 'admin_assigned', '', '杜拜分部碩士配課', 1, nowIso],
    // Oliver (AUD 旁聽生)
    ['COR-101', 'STD-2026-005', 'ENROLLED', 'admin_assigned', '', '倫敦旁聽學員配課', 1, nowIso],
    // 佐藤健太 (BACH 學士生)
    ['GLB-101', 'STD-2026-006', 'ENROLLED', 'admin_assigned', '', '東京學士學員配課', 1, nowIso],
    ['COR-101', 'STD-2026-006', 'PENDING', 'student_apply', '希望能透過哥林多前書學習教會建造與同工配搭。', '', null, ''],
    // 张明远 (AUD 旁聽生)
    ['COR-101', 'STD-2026-007', 'ENROLLED', 'admin_assigned', '', '上海旁聽學員配課', 1, nowIso],
    ['DIG-305', 'STD-2026-007', 'ENROLLED', 'admin_assigned', '', '上海旁聽學員配課', 1, nowIso],
  ];

  for (const [cCode, uCode, status, source, reason, note, reviewer, revAt] of pairs) {
    const cid = getCourseId(cCode);
    const uid = getUserId(uCode);
    if (cid && uid) {
      insert.run(cid, uid, status, source, reason, note, reviewer, revAt);
    }
  }
}

const REAL_COR101_DRIVE_IDS = [
  '1kaZ6RcrF-Aw6D6--pieg8ZJcEonIzG1y', // 從哥林多前書看教會運作 (一) 1.mp4 (849.7 MB)
  '14HuNd8rtsasTVjiI0hkB-3Dgt32CiArs', // 從哥林多前書看教會運作 (一) 2.mp4 (750.0 MB)
  '1b8pi5TGwm8DEkhElu_f9HZfuzOoR9QCZ', // 從哥林多前書看教會運作 (一) 3.mp4 (1.00 GB)
];

function ensureNmbcCorinthiansCourse() {
  const existing = db.prepare("SELECT id FROM courses WHERE code = 'COR-101'").get();
  if (existing) {
    const lessons = db
      .prepare('SELECT id, sort_order, gdrive_file_id FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
      .all(existing.id);
    const updateLesson = db.prepare(
      "UPDATE lessons SET gdrive_file_id = ?, video_source_type = 'gdrive_embed', hls_status = 'none' WHERE id = ?"
    );
    lessons.forEach((l, idx) => {
      const realId = REAL_COR101_DRIVE_IDS[idx];
      if (realId && !l.gdrive_file_id) {
        updateLesson.run(realId, l.id);
      }
    });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO courses (
        code, title_zh_tw, title_zh_cn, title_en,
        description_zh_tw, description_zh_cn, description_en,
        instructor_name, category, credits, target_level_id, allowed_level_codes, allow_self_apply, cover_image,
        required_watch_percent, assignment_required, assignment_title,
        assignment_prompt, assignment_due_at, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `)
    .run(
      'COR-101',
      '2025_09 哥林多前書 (一)：從哥林多前書看教會運作',
      '2025_09 哥林多前书 (一)：从哥林多前书看教会运作',
      '2025_09 1 Corinthians (Part 1): Church Operations from 1 Corinthians',
      'NMBC 職場聖經學院核心課程：從哥林多前書探討教會建造、屬靈恩賜配搭與職場門徒治理。本課程已直接綁定 Google Drive 原始課堂錄影（2025_09_哥林多前書1），搭配上方置中半透明學號浮水印與時數追蹤。',
      'NMBC 职场圣经学院核心课程：从哥林多前书探讨教会建造、属灵恩赐配搭与职场门徒治理。本课程已直接绑定 Google Drive 原始课堂录像（2025_09_哥林多前书1），搭配上方居中半透明学号水印与时数追踪。',
      'NMBC Marketplace Bible College Core Course: Exploring church governance, spiritual gifts, and marketplace leadership through 1 Corinthians.',
      'NMBC 職場聖經學院 講師團',
      '聖經研究',
      3.0,
      null,
      '["AUD","BACH","MAST","DOC"]',
      1,
      '/covers/cover-1.svg',
      80,
      1,
      '哥林多前書 教會運作與職場應用反思報告',
      '請在完整觀看「從哥林多前書看教會運作」課程影片後，結合您目前所在的教會或職場處境，撰寫實踐反思報告（可附上 PDF 或 Word 筆記）。觀看達 80% 且作業批改通過後，系統將自動核發 3 學分。',
      '2027-01-31T15:59:00.000Z'
    );

  const courseId = info.lastInsertRowid;
  const insertLesson = db.prepare(`
    INSERT INTO lessons (
      course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
      video_source_type, gdrive_file_id, video_url, duration_seconds,
      reading_content, required_reading_seconds
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const units = [
    {
      num: 1,
      titleTw: '從哥林多前書看教會運作 第 1 堂',
      titleCn: '从哥林多前书看教会运作 第 1 堂',
      titleEn: '從哥林多前書看教會運作 — Session 1',
      gdriveId: REAL_COR101_DRIVE_IDS[0],
      url: '/api/videos/demo/corinthians-1-part1.mp4',
      reading: `### 從哥林多前書看教會運作 第 1 堂\n\n本單元已綁定 Google Drive 原始課堂錄影：\`從哥林多前書看教會運作1.mp4\`。\n\n#### 重點整理\n- **教會的核心身分**：蒙召作聖徒的群體，跨越地域、語言與文化隔閡。\n- **防側錄與學分保護**：畫面正上方置中套用半透明學號浮水印，並自動累計觀看與閱讀時數。`,
    },
    {
      num: 2,
      titleTw: '從哥林多前書看教會運作 第 2 堂',
      titleCn: '从哥林多前书看教会运作 第 2 堂',
      titleEn: '從哥林多前書看教會運作 — Session 2',
      gdriveId: REAL_COR101_DRIVE_IDS[1],
      url: '/api/videos/demo/corinthians-1-part2.mp4',
      reading: `### 從哥林多前書看教會運作 第 2 堂\n\n本單元已綁定 Google Drive 原始課堂錄影：\`從哥林多前書看教會運作2.mp4\`。\n\n#### 思考問題\n1. 保羅如何處理哥林多教會中的分黨與領袖認同危機？\n2. 團隊治理中如何建立彼此成全的屬靈秩序？`,
    },
    {
      num: 3,
      titleTw: '從哥林多前書看教會運作 第 3 堂',
      titleCn: '从哥林多前书看教会运作 第 3 堂',
      titleEn: '從哥林多前書看教會運作 — Session 3',
      gdriveId: REAL_COR101_DRIVE_IDS[2],
      url: '/api/videos/demo/corinthians-1-part3.mp4',
      reading: `### 從哥林多前書看教會運作 第 3 堂\n\n本單元已綁定 Google Drive 原始課堂錄影：\`從哥林多前書看教會運作3.mp4\`。\n\n#### 課後實踐\n- 盤點自己在教會與職場中的核心恩賜，並於本課程「繳交課程作業」分頁提交反思報告。`,
    },
  ];

  for (const u of units) {
    insertLesson.run(courseId, u.num, u.titleTw, u.titleCn, u.titleEn, 'gdrive_api', u.gdriveId, u.url, 3600, u.reading, 20);
  }
}

function seedInitialData() {
  const prod = process.env.NODE_ENV === 'production';
  const initial = prod ? process.env.NMBC_BOOTSTRAP_PASSWORD : 'admin123';
  if (prod && (!initial || initial.length < 16 || Buffer.byteLength(initial)>72)) {
    throw new Error('Empty production database requires a one-time NMBC_BOOTSTRAP_PASSWORD (16+ chars)');
  }
  ensureThreeDegreeTracks();
  const bachId = db.prepare("SELECT id FROM academic_levels WHERE code = 'BACH'").get().id;
  const mastId = db.prepare("SELECT id FROM academic_levels WHERE code = 'MAST'").get().id;
  const audId = db.prepare("SELECT id FROM academic_levels WHERE code = 'AUD'").get().id;

  const adminHash = bcrypt.hashSync(initial, 10);
  const studentHash = bcrypt.hashSync(prod ? randomBytes(32).toString('hex') : 'student123', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (student_code, email, password_hash, full_name, role, academic_level_id, country_code, timezone, preferred_lang, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('micpu', 'micpu@nmbc-academy.org', adminHash, '濮誌慶', 'admin', null, 'TW', 'Asia/Taipei', 'zh-TW', 'active', '管理員');

  const students = [
    ['STD-2026-001', 'jiaying.lin@student.edu', '林佳穎', bachId, 'TW', 'Asia/Taipei', 'zh-TW', 'active', '台北分部學士班'],
    ['STD-2026-002', 'emily.chen@student.edu', 'Emily Chen', mastId, 'US', 'America/New_York', 'en', 'active', 'New York Master cohort'],
    ['STD-2026-003', 'marcus.wu@student.edu', '吳致遠 (Marcus Wu)', bachId, 'CA', 'America/Vancouver', 'zh-TW', 'active', '溫哥華遠距學士班'],
    ['STD-2026-004', 'layla.mansoor@student.edu', 'Layla Al-Mansoor', mastId, 'AE', 'Asia/Dubai', 'en', 'active', 'Dubai Master cohort'],
    ['STD-2026-005', 'oliver.bennett@student.edu', 'Oliver Bennett', audId, 'GB', 'Europe/London', 'en', 'active', 'London Audit cohort'],
    ['STD-2026-006', 'kenta.sato@student.edu', '佐藤健太', bachId, 'JP', 'Asia/Tokyo', 'zh-TW', 'active', '東京學士班'],
    ['STD-2026-007', 'mingyuan.zhang@student.edu', '张明远', audId, 'CN', 'Asia/Shanghai', 'zh-CN', 'active', '上海旁听学员'],
  ];

  for (const s of students) {
    insertUser.run(s[0], s[1], studentHash, s[2], 'student', s[3], s[4], s[5], s[6], s[7], s[8]);
  }

  const insertCourse = db.prepare(`
    INSERT INTO courses (
      code, title_zh_tw, title_zh_cn, title_en,
      description_zh_tw, description_zh_cn, description_en,
      instructor_name, category, credits, target_level_id, allowed_level_codes, allow_self_apply, cover_image,
      required_watch_percent, assignment_required, assignment_title, assignment_prompt, assignment_due_at, is_published
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertCourse.run(
    'GLB-101',
    '全球跨文化領導力與治理',
    '全球跨文化领导力与治理',
    'Global Cross-Cultural Leadership & Governance',
    '深入探討亞太、歐美與中東地區的跨文化溝通框架、國際組織協作與遠距團隊治理策略。',
    '深入探讨亚太、欧美与中东地区的跨文化沟通框架、国际组织协作与远程团队治理策略。',
    'Explore cross-cultural communication frameworks and distributed governance across global regions.',
    'Prof. Wen-Hao Chang', '職場領導', 3.0, null, '["BACH","MAST","AUD"]', 1, '/covers/cover-2.svg',
    80, 1, '跨文化組織案例分析報告', '結合高／低語境溝通模型撰寫跨國團隊案例分析。', '2026-12-20T15:59:00.000Z'
  );

  insertCourse.run(
    'RES-202',
    '現代研究方法與文獻評析（碩士班專題）',
    '现代研究方法与文献评析（硕士班专题）',
    'Modern Research Methodology (Master Seminar)',
    '碩士學籍限定課程：系統性訓練質化與量化研究設計、學術文獻評述與論文架構撰寫。',
    '硕士学籍限定课程：系统性训练质化与量化研究设计、学术文献评述与论文架构撰写。',
    'Master-level seminar on qualitative and quantitative research design and academic writing.',
    'Dr. Eleanor Vance', '碩士研究', 2.5, mastId, '["MAST"]', 1, '/covers/cover-2.svg',
    80, 1, '研究提案摘要與文獻綜述', '擬定具體研究問題、研究方法設計與三篇文獻評述摘要。', '2026-12-28T23:59:00.000Z'
  );

  insertCourse.run(
    'DIG-305',
    '數位時代的國際知識系統與協作',
    '数字时代的国际知识系统与协作',
    'Global Knowledge Systems & Digital Collaboration',
    '涵蓋分散式知識管理、多時區非同步工作流與全球數位宣教協作架構。全學籍開放申請選修。',
    '涵盖分布式知识管理、多时区异步工作流与全球数字协作架构。全学籍开放申请选修。',
    'Covers distributed knowledge management and asynchronous multi-timezone workflows.',
    'Prof. Kenji Takahashi', '數位協作', 2.0, null, '["BACH","MAST","AUD"]', 1, '/covers/cover-3.svg',
    80, 1, '多時區團隊非同步協作藍圖', '設計橫跨台北、杜拜、倫敦與紐約的非同步協作制度。', '2027-01-10T12:00:00.000Z'
  );

  const insertLesson = db.prepare(`
    INSERT INTO lessons (
      course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
      video_source_type, gdrive_file_id, video_url, duration_seconds, reading_content, required_reading_seconds
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertLesson.run(1, 1, '第一講：跨文化語境與全球視野導論', '第一讲：跨文化语境与全球视野导论', 'Lecture 1: Cross-Cultural Contexts', 'demo_local', '', '/api/videos/demo/lecture-1.mp4', 30, '### 核心閱讀教材\n高語境與低語境溝通模型。', 20);
  insertLesson.run(1, 2, '第二講：多時區領導力與信任建立實務', '第二讲：多时区领导力与信任建立实务', 'Lecture 2: Multi-Timezone Leadership', 'demo_local', '', '/api/videos/demo/lecture-2.mp4', 30, '### 核心閱讀教材\n跨時區非同步團隊信任建立。', 20);
  insertLesson.run(2, 1, '第一講：提出具國際價值的研究問題', '第一讲：提出具国际价值的研究问题', 'Lecture 1: Framing Research Questions', 'demo_local', '', '/api/videos/demo/lecture-1.mp4', 30, '### 核心閱讀教材\nFINER 研究問題檢核法。', 20);
  insertLesson.run(3, 1, '第一講：全球內容分發與跨區域學習系統', '第一讲：全球内容分发与跨区域学习系统', 'Lecture 1: Global Content Delivery', 'demo_local', '', '/api/videos/demo/lecture-2.mp4', 30, '### 核心閱讀教材\n面向全球與中國地區的平台架構思考。', 20);

  const insertSetting = db.prepare(`INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`);
  insertSetting.run('institution_name_zh_tw', 'NMBC 職場聖經學院');
  insertSetting.run('institution_name_zh_cn', 'NMBC 职场圣经学院');
  insertSetting.run('institution_name_en', 'NMBC Marketplace Bible College');
}
