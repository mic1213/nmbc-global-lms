import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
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
      required_credits REAL NOT NULL DEFAULT 12,
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'student')),
      academic_level_id INTEGER REFERENCES academic_levels(id),
      country_code TEXT NOT NULL DEFAULT 'TW',
      timezone TEXT NOT NULL DEFAULT 'Asia/Taipei',
      preferred_lang TEXT NOT NULL DEFAULT 'zh-TW',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'on_leave', 'graduated', 'suspended')),
      notes TEXT DEFAULT '',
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
      credits REAL NOT NULL DEFAULT 2.0,
      target_level_id INTEGER REFERENCES academic_levels(id),
      cover_image TEXT DEFAULT '/covers/cover-1.svg',
      required_watch_percent INTEGER NOT NULL DEFAULT 80,
      assignment_required INTEGER NOT NULL DEFAULT 1,
      assignment_title TEXT DEFAULT '',
      assignment_prompt TEXT DEFAULT '',
      assignment_due_at TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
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

    CREATE INDEX IF NOT EXISTS idx_lesson_progress_user ON lesson_progress(user_id);
    CREATE INDEX IF NOT EXISTS idx_study_logs_user ON study_logs(user_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_submissions_course_user ON assignment_submissions(course_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_credits_user ON course_credits(user_id);
  `);

  // Safe non-destructive schema migrations for existing SQLite databases
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('active_session_id')) {
    db.exec("ALTER TABLE users ADD COLUMN active_session_id TEXT NOT NULL DEFAULT ''");
  }

  const lessonCols = db.prepare('PRAGMA table_info(lessons)').all().map((c) => c.name);
  if (!lessonCols.includes('hls_status')) {
    db.exec("ALTER TABLE lessons ADD COLUMN hls_status TEXT NOT NULL DEFAULT 'none'");
  }
  if (!lessonCols.includes('hls_error')) {
    db.exec("ALTER TABLE lessons ADD COLUMN hls_error TEXT NOT NULL DEFAULT ''");
  }

  const countLevels = db.prepare('SELECT COUNT(*) AS cnt FROM academic_levels').get().cnt;
  if (countLevels === 0) {
    seedInitialData();
  }

  ensureNmbcCorinthiansCourse();
}

function ensureNmbcCorinthiansCourse() {
  const existing = db.prepare("SELECT id FROM courses WHERE code = 'COR-101'").get();
  if (existing) return;

  const info = db
    .prepare(`
      INSERT INTO courses (
        code, title_zh_tw, title_zh_cn, title_en,
        description_zh_tw, description_zh_cn, description_en,
        instructor_name, credits, target_level_id, cover_image,
        required_watch_percent, assignment_required, assignment_title,
        assignment_prompt, assignment_due_at, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `)
    .run(
      'COR-101',
      '2025_09 哥林多前書 (一)：從哥林多前書看教會運作',
      '2025_09 哥林多前书 (一)：从哥林多前书看教会运作',
      '2025_09 1 Corinthians (Part 1): Church Operations from 1 Corinthians',
      'NMBC 職場聖經學院核心課程：從哥林多前書探討教會建造、屬靈恩賜配搭與職場門徒治理。本課程已啟用「AES-128 加密 HLS 分片防下載 ＋ 動態學號浮水印 ＋ 防快轉時數追蹤」。',
      'NMBC 职场圣经学院核心课程：从哥林多前书探讨教会建造、属灵恩赐配搭与职场门徒治理。本课程已启用「AES-128 加密 HLS 分片防下载 ＋ 动态学号水印 ＋ 防快进时数追踪」。',
      'NMBC Marketplace Bible College Core Course: Exploring church governance, spiritual gifts, and marketplace leadership through 1 Corinthians. Protected with AES-128 Encrypted HLS streaming, dynamic student watermarking, and anti-skip credit tracking.',
      'NMBC 職場聖經學院 講師團',
      3.0,
      null,
      '/covers/cover-1.svg',
      80,
      1,
      '哥林多前書 (一) 教會運作與職場應用反思報告',
      '請在完整觀看「從哥林多前書看教會運作 (一)」三堂課影片後，結合您目前所在的教會或職場處境，撰寫 500 字以上的實踐反思報告（可附上 PDF 或 Word 筆記）。觀看達 80% 且作業批改通過後，系統將自動核發 3 學分。',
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
      titleTw: '從哥林多前書看教會運作 (一) 1.mp4',
      titleCn: '从哥林多前书看教会运作 (一) 1.mp4',
      titleEn: 'Church Operations from 1 Corinthians (1) - Part 1',
      url: '/api/videos/demo/corinthians-1-part1.mp4',
      reading: `### 單元一精讀講義：哥林多教會的背景與合一基礎\n\n本單元對應 Google Drive 檔案：\`從哥林多前書看教會運作 (一) 1.mp4\`。\n\n#### 重點整理\n- **教會的核心身分**：蒙召作聖徒的群體，跨越地域、語言與文化隔閡（如同今日分散在台灣、北美、歐洲、杜拜、日本與中國大陸的全球學員）。\n- **防下載與學分保護說明**：本影片已透過伺服器 **FFmpeg AES-128 加密分片（HLS）** 串流播放，搭配畫面動態學號浮水印與防快轉保護。\n\n> **提示**：待您將共用雲端硬碟 \`2025_09_哥林多前書1\` 授權或貼上 3 支真實 Drive 檔案連結至後台後，按「一鍵轉碼加密 HLS」即可無縫替換為真實課程影片！`,
    },
    {
      num: 2,
      titleTw: '從哥林多前書看教會運作 (一) 2.mp4',
      titleCn: '从哥林多前书看教会运作 (一) 2.mp4',
      titleEn: 'Church Operations from 1 Corinthians (1) - Part 2',
      url: '/api/videos/demo/corinthians-1-part2.mp4',
      reading: `### 單元二精讀講義：權柄、秩序與同工配搭\n\n本單元對應 Google Drive 檔案：\`從哥林多前書看教會運作 (一) 2.mp4\`。\n\n#### 思考問題\n1. 保羅如何處理哥林多教會中的分黨與領袖認同危機？\n2. 「栽種的算不得什麼，澆灌的也算不得什麼，只在乎那叫他生長的神」如何應用在今日的跨區域團隊治理中？`,
    },
    {
      num: 3,
      titleTw: '從哥林多前書看教會運作 (一) 3.mp4',
      titleCn: '从哥林多前书看教会运作 (一) 3.mp4',
      titleEn: 'Church Operations from 1 Corinthians (1) - Part 3',
      url: '/api/videos/demo/corinthians-1-part3.mp4',
      reading: `### 單元三精讀講義：恩賜運作與職場見證\n\n本單元對應 Google Drive 檔案：\`從哥林多前書看教會運作 (一) 3.mp4\`。\n\n#### 課後實踐\n- 盤點自己在教會與職場中的核心恩賜，並於本課程「繳交課程作業」分頁提交反思報告。\n- 完成三堂課影片觀看（合計 ≥ 80%）且作業批改通過，系統即自動核發 **3.0 學分**。`,
    },
  ];

  for (const u of units) {
    insertLesson.run(courseId, u.num, u.titleTw, u.titleCn, u.titleEn, 'demo_local', '', u.url, 30, u.reading, 20);
  }
}

function seedInitialData() {
  const insertLevel = db.prepare(`
    INSERT INTO academic_levels (code, name_zh_tw, name_zh_cn, name_en, sort_order, required_credits, description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertLevel.run('L1', '預科學級', '预科学级', 'Foundation Level', 1, 6, '基礎通識與跨文化學習方法入門');
  insertLevel.run('L2', '初級學程', '初级学程', 'Junior Level', 2, 12, '核心理論與實務案例分析');
  insertLevel.run('L3', '中級學程', '中级学程', 'Intermediate Level', 3, 24, '專題研究、區域比較與進階實作');
  insertLevel.run('L4', '高級學程', '高级学程', 'Senior Level', 4, 36, '高階研討與獨立專題論文');
  insertLevel.run('L5', '研究學級', '研究学级', 'Fellowship Level', 5, 48, '跨國學術發表與研究指導');

  const adminHash = bcrypt.hashSync('admin123', 10);
  const studentHash = bcrypt.hashSync('student123', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (student_code, email, password_hash, full_name, role, academic_level_id, country_code, timezone, preferred_lang, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('ADM-0001', 'admin@meridian-lms.edu', adminHash, '陳教務長 (Academic Admin)', 'admin', null, 'TW', 'Asia/Taipei', 'zh-TW', 'active', '教務系統最高管理員');

  const students = [
    ['STD-2026-001', 'jiaying.lin@student.edu', '林佳穎', 2, 'TW', 'Asia/Taipei', 'zh-TW', 'active', '台北分部春季入學'],
    ['STD-2026-002', 'emily.chen@student.edu', 'Emily Chen', 2, 'US', 'America/New_York', 'en', 'active', 'New York cohort'],
    ['STD-2026-003', 'marcus.wu@student.edu', '吳致遠 (Marcus Wu)', 1, 'CA', 'America/Vancouver', 'zh-TW', 'active', '溫哥華遠距班'],
    ['STD-2026-004', 'layla.mansoor@student.edu', 'Layla Al-Mansoor', 3, 'AE', 'Asia/Dubai', 'en', 'active', 'Dubai executive cohort'],
    ['STD-2026-005', 'oliver.bennett@student.edu', 'Oliver Bennett', 3, 'GB', 'Europe/London', 'en', 'active', 'London cohort'],
    ['STD-2026-006', 'kenta.sato@student.edu', '佐藤健太', 2, 'JP', 'Asia/Tokyo', 'zh-TW', 'active', '東京研修生'],
    ['STD-2026-007', 'mingyuan.zhang@student.edu', '张明远', 1, 'CN', 'Asia/Shanghai', 'zh-CN', 'active', '上海预科生（待接入中国加速节点）'],
  ];

  for (const s of students) {
    insertUser.run(s[0], s[1], studentHash, s[2], 'student', s[3], s[4], s[5], s[6], s[7], s[8]);
  }

  const insertCourse = db.prepare(`
    INSERT INTO courses (
      code, title_zh_tw, title_zh_cn, title_en,
      description_zh_tw, description_zh_cn, description_en,
      instructor_name, credits, target_level_id, cover_image,
      required_watch_percent, assignment_required, assignment_title, assignment_prompt, assignment_due_at, is_published
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertCourse.run(
    'GLB-101',
    '全球跨文化領導力與治理',
    '全球跨文化领导力与治理',
    'Global Cross-Cultural Leadership & Governance',
    '深入探討亞太、歐美與中東地區的跨文化溝通框架、國際組織協作與遠距團隊治理策略。完成影片觀看 80% 以上並通過作業評核即可自動取得 3 學分。',
    '深入探讨亚太、欧美与中东地区的跨文化沟通框架、国际组织协作与远程团队治理策略。完成视频观看 80% 以上并通过作业评核即可自动取得 3 学分。',
    'Explore cross-cultural communication frameworks, international collaboration, and distributed governance across Asia-Pacific, Europe, North America, and the Middle East. Watch ≥80% of lectures and pass the course assignment to earn 3 credits automatically.',
    'Prof. Wen-Hao Chang',
    3.0,
    null,
    '/covers/cover-1.svg',
    80,
    1,
    '跨文化組織案例分析報告 / Cross-Cultural Case Study',
    '請挑選一組您熟悉或曾參與的跨國合作案例（例如台灣、北美、歐洲、中東或日本團隊），結合本課程的「高／低語境溝通模型」，撰寫 500 字以上的分析與改善建議，並可附上 PDF 簡報或參考文件。',
    '2026-12-20T15:59:00.000Z'
  );

  insertCourse.run(
    'RES-202',
    '現代研究方法與文獻評析',
    '现代研究方法与文献评析',
    'Modern Research Methodology & Critical Reading',
    '系統性訓練質化與量化研究設計、學術文獻閱讀策略與論文結構撰寫。本課程包含影音講授與精讀教材，系統將同步累計觀看與閱讀時數。',
    '系统性训练质化与量化研究设计、学术文献阅读策略与论文结构撰写。本课程包含影音讲授与精读教材，系统将同步累计观看与阅读时数。',
    'Systematic training in qualitative and quantitative research design, critical literature synthesis, and academic writing. Both video watch time and reading time are logged continuously toward credit verification.',
    'Dr. Eleanor Vance',
    2.5,
    2,
    '/covers/cover-2.svg',
    80,
    1,
    '研究提案摘要與文獻綜述 / Research Proposal & Literature Review',
    '請針對您所屬學級的研究興趣，擬定一個具體研究問題、研究方法設計（質化／量化／混合）及至少三篇文獻評述摘要。',
    '2026-12-28T23:59:00.000Z'
  );

  insertCourse.run(
    'DIG-305',
    '數位時代的國際知識系統與協作',
    '数字时代的国际知识系统与协作',
    'Global Knowledge Systems & Digital Collaboration',
    '涵蓋分散式知識管理、多時區非同步工作流與全球數位基礎建設架構。適合所有學級選修，完成觀看與實務作業即可獲得 2 學分。',
    '涵盖分布式知识管理、多时区异步工作流与全球数字基础设施架构。适合所有学级选修，完成观看与实务作业即可获得 2 学分。',
    'Covers distributed knowledge management, asynchronous multi-timezone workflows, and global digital infrastructure architecture. Open to all academic levels.',
    'Prof. Kenji Takahashi',
    2.0,
    null,
    '/covers/cover-3.svg',
    80,
    1,
    '多時區團隊非同步協作藍圖 / Multi-Timezone Async Workflow Blueprint',
    '假設您的專案成員分佈於台北、杜拜、倫敦與紐約，請設計一套完整的非同步會議、文件協作與進度追蹤制度。',
    '2027-01-10T12:00:00.000Z'
  );

  const insertLesson = db.prepare(`
    INSERT INTO lessons (
      course_id, sort_order, title_zh_tw, title_zh_cn, title_en,
      video_source_type, gdrive_file_id, video_url, duration_seconds, reading_content, required_reading_seconds
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Course 1 Lessons
  insertLesson.run(
    1, 1,
    '第一講：跨文化語境與全球視野導論',
    '第一讲：跨文化语境与全球视野导论',
    'Lecture 1: Cross-Cultural Contexts & Global Perspective',
    'demo_local', '', '/api/videos/demo/lecture-1.mp4', 30,
    `### 核心閱讀教材：高語境與低語境文化光譜\n\n在跨國組織與國際課堂中，來自台灣、日本、中國大陸、中東（如杜拜）與歐美（美國、加拿大、英國）的成員，往往在溝通假設與決策節奏上存在顯著差異。\n\n#### 1. 溝通清晰度與隱含脈絡\n- **高語境文化（High-Context）**：日本、台灣、中國、阿拉伯世界往往重視言外之意、人際信任基礎與長期關係維持。\n- **低語境文化（Low-Context）**：美國、加拿大、英國則傾向直接、結構化、書面化的明確表達與可驗證里程碑。\n\n#### 2. 多時區非同步共識建立\n當團隊橫跨 UTC-8（溫哥華）至 UTC+9（東京），同步會議不應成為唯一協作手段。高品質的文字紀要、錄製講授與明確的截止時間（自動換算為各地當地時間），是全球學習社群得以高效運轉的基石。\n\n> **閱讀時數說明**：您停留於本頁並保持視窗焦點閱讀教材時，系統每 10 秒會自動將閱讀時數回傳至教務紀錄資料庫。`,
    20
  );

  insertLesson.run(
    1, 2,
    '第二講：多時區領導力與信任建立實務',
    '第二讲：多时区领导力与信任建立实务',
    'Lecture 2: Multi-Timezone Leadership & Trust Building',
    'demo_local', '', '/api/videos/demo/lecture-2.mp4', 30,
    `### 核心閱讀教材：非同步組織的信任迴路\n\n遠距學習與跨國治理最常面臨的挑戰並非工具不足，而是「可見度落差（Visibility Gap）」。\n\n#### 關鍵實踐原則\n1. **透明的進度標準**：明確規範課程修業門檻（例如影片需實際觀看達 80% 且不得快轉略過，搭配實作作業審查）。\n2. **定期回饋節奏**：老師與助教在 48 小時內回覆作業評語，能大幅提升跨國學生的歸屬感與完課率。\n3. **文化敏銳度**：尊重各地區節假日（如農曆新年、齋戒月、感恩節、黃金週）並以學生所在時區顯示繳交期限。`,
    20
  );

  // Course 2 Lessons
  insertLesson.run(
    2, 1,
    '第一講：如何提出具國際價值的研究問題',
    '第一讲：如何提出具国际价值的研究问题',
    'Lecture 1: Framing Globally Relevant Research Questions',
    'demo_local', '', '/api/videos/demo/lecture-1.mp4', 30,
    `### 核心閱讀教材：從現象觀察到研究命題\n\n優秀的研究始於清晰且可驗證的問題界定。\n\n#### 三步驟檢核法（FINER）\n- **Feasible（可行性）**：在現有資料與時間範圍內可完成蒐集與驗證。\n- **Interesting & Novel（新穎性）**：能填補現有文獻或跨區域實務中的缺口。\n- **Relevant（影響力）**：對學術社群或實務現場具備清楚的應用啟發。\n\n請在閱讀完畢後，結合影片中介紹的文獻矩陣工具，開始構思本課程的作業提案。`,
    20
  );

  insertLesson.run(
    2, 2,
    '第二講：質化訪談與跨語系資料整理',
    '第二讲：质化访谈与跨语系资料整理',
    'Lecture 2: Qualitative Interviews & Multilingual Coding',
    'demo_local', '', '/api/videos/demo/lecture-2.mp4', 30,
    `### 核心閱讀教材：跨語系研究資料的信度與效度\n\n當研究對象涵蓋中文、英文、日文與阿拉伯文受訪者時，逐字稿編碼需要特別注意術語對等性與語意脈絡保留。\n\n建議採用「雙向回譯檢核（Back-Translation Check）」與「研究日誌備忘錄（Reflexive Memo）」來確保分析客觀性。`,
    20
  );

  // Course 3 Lessons
  insertLesson.run(
    3, 1,
    '第一講：全球內容分發與跨區域學習系統設計',
    '第一讲：全球内容分发与跨区域学习系统设计',
    'Lecture 1: Global Content Delivery & Cross-Region Learning Systems',
    'demo_local', '', '/api/videos/demo/lecture-2.mp4', 30,
    `### 核心閱讀教材：面向全球與中國地區的平台架構思考\n\n為全球學生提供一致的影音上課體驗，必須同時考量網路延遲、區域連線政策與播放進度追蹤精準度。\n\n- **初期階段**：可利用 Google Drive 作為影音資產庫，透過後端 API 串流代理實現精準秒數追蹤與防快轉驗證。\n- **全球擴展階段（含中國大陸）**：需消除所有 Google 網域前端依賴（如 Google Fonts），並透過全球 Geo-DNS 將中國大陸學生自動導向阿里雲 VOD／騰訊雲點播，海外學生導向 Cloudflare R2／國際 CDN。`,
    20
  );

  // Seed realistic sample progress & assignments for demo visibility
  const insertProgress = db.prepare(`
    INSERT INTO lesson_progress (
      user_id, lesson_id, watched_segments, unique_watched_seconds, total_watch_seconds,
      max_reached_position, last_position, reading_seconds, is_completed, last_heartbeat_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
  `);

  // Student 1 (林佳穎, Taiwan) - Completed GLB-101 lessons & assignment approved -> 3.0 credits awarded!
  insertProgress.run(2, 1, '[[0,30]]', 30, 1860, 30, 30, 620, 1, '-2 days');
  insertProgress.run(2, 2, '[[0,28]]', 28, 1740, 28, 28, 540, 1, '-1 days');
  // Student 1 - Partial progress in RES-202 (submitted assignment, waiting for grading)
  insertProgress.run(2, 3, '[[0,27]]', 27, 1520, 27, 27, 480, 1, '-5 hours');
  insertProgress.run(2, 4, '[[0,25]]', 25, 1380, 25, 25, 300, 1, '-3 hours');

  // Student 2 (Emily Chen, USA) - Completed GLB-101 videos, submitted assignment awaiting review!
  insertProgress.run(3, 1, '[[0,29]]', 29, 1920, 29, 29, 710, 1, '-1 days');
  insertProgress.run(3, 2, '[[0,26]]', 26, 1680, 26, 26, 490, 1, '-6 hours');

  // Student 4 (Layla Al-Mansoor, Dubai) - Completed GLB-101 & DIG-305 (5.0 credits!)
  insertProgress.run(5, 1, '[[0,30]]', 30, 2100, 30, 30, 800, 1, '-5 days');
  insertProgress.run(5, 2, '[[0,30]]', 30, 2040, 30, 30, 650, 1, '-4 days');
  insertProgress.run(5, 5, '[[0,28]]', 28, 1950, 28, 28, 720, 1, '-2 days');

  // Student 6 (佐藤健太, Japan) - In progress on GLB-101
  insertProgress.run(7, 1, '[[0,26]]', 26, 1440, 26, 26, 420, 1, '-8 hours');
  insertProgress.run(7, 2, '[[0,12]]', 12, 680, 12, 12, 180, 0, '-2 hours');

  // Student 7 (张明远, China) - Started DIG-305
  insertProgress.run(8, 5, '[[0,15]]', 15, 920, 15, 15, 360, 0, '-4 hours');

  const insertSub = db.prepare(`
    INSERT INTO assignment_submissions (
      course_id, user_id, version, content_text, file_name, file_path, file_size,
      status, score, feedback, graded_by, submitted_at, graded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), ?)
  `);

  // 林佳穎 GLB-101 approved
  insertSub.run(
    1, 2, 1,
    '本報告以台北研發團隊與倫敦產品部門的跨國協作為例，分析雙方在需求確認階段因高／低語境差異造成的時程誤差，並提出標準化非同步 RFC 模板與雙週跨區同步原則，成功將溝通延遲縮短 40%。',
    '', '', 0, 'APPROVED', 94, '案例結構嚴謹，能精準結合課程模型並提出具可操作性的治理機制，表現優異！', 1, '-2 days',
    new Date(Date.now() - 86400000).toISOString()
  );

  // 林佳穎 RES-202 submitted (pending review by admin -> great for testing instant credit approval!)
  insertSub.run(
    2, 2, 1,
    '研究主題：跨時區遠距高等教育的學習持續性與非同步互動設計。\n研究方法：採用混合研究法（量化觀看行為日誌分析 + 12 位跨國學生深度訪談），涵蓋台灣、北美與中東地區學習者。',
    '', '', 0, 'SUBMITTED', null, '', null, '-2 hours', ''
  );

  // Emily Chen GLB-101 submitted (pending review -> she already watched >80%, so approving grants 3 credits instantly!)
  insertSub.run(
    1, 3, 1,
    'Case Study: Coordinating product launches between New York, Taipei, and Dubai offices. Using Hall’s high/low-context spectrum, I documented how explicit written decision logs paired with scheduled relationship check-ins resolved alignment bottlenecks across 12-hour timezone offsets.',
    '', '', 0, 'SUBMITTED', null, '', null, '-4 hours', ''
  );

  // Layla GLB-101 & DIG-305 approved
  insertSub.run(
    1, 5, 1,
    'Executive reflection on cross-border governance in MENA and European financial partnerships, emphasizing cultural intelligence and structured decision authority.',
    '', '', 0, 'APPROVED', 96, 'Outstanding synthesis with rich regional perspective from Dubai.', 1, '-4 days',
    new Date(Date.now() - 3 * 86400000).toISOString()
  );

  insertSub.run(
    3, 5, 1,
    'Multi-Timezone Async Workflow Blueprint covering Taipei (UTC+8), Dubai (UTC+4), London (UTC+0), and New York (UTC-5) with clear handoff windows and SLA tiers.',
    '', '', 0, 'APPROVED', 92, 'Very practical handoff architecture and SLA definitions.', 1, '-2 days',
    new Date(Date.now() - 86400000).toISOString()
  );

  // Seed awarded credits for already-completed courses
  const insertCredit = db.prepare(`
    INSERT INTO course_credits (user_id, course_id, credits_earned, watch_percent_snapshot, total_study_seconds_snapshot, status, awarded_at)
    VALUES (?, ?, ?, ?, ?, 'AWARDED', datetime('now', ?))
  `);

  insertCredit.run(2, 1, 3.0, 96.7, 4760, '-1 days');
  insertCredit.run(5, 1, 3.0, 100.0, 5590, '-3 days');
  insertCredit.run(5, 3, 2.0, 93.3, 2670, '-1 days');

  // Seed initial level history
  const insertHistory = db.prepare(`
    INSERT INTO academic_level_history (user_id, from_level_id, to_level_id, reason, changed_by, changed_at)
    VALUES (?, ?, ?, ?, ?, datetime('now', ?))
  `);
  insertHistory.run(2, 1, 2, '完成預科考核，晉升初級學程', 1, '-30 days');
  insertHistory.run(5, 2, 3, '海外資深學員學分抵免與晉級審查通過', 1, '-45 days');

  // Seed default system settings
  const insertSetting = db.prepare(`INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`);
  insertSetting.run('institution_name_zh_tw', '經緯國際線上學院');
  insertSetting.run('institution_name_zh_cn', '经纬国际在线学院');
  insertSetting.run('institution_name_en', 'Meridian Global Academy');
  insertSetting.run('gdrive_api_mode', 'auto');
  insertSetting.run('max_playback_rate', '1.5');
}
