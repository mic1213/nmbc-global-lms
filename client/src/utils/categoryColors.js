// Consistent color mapping by course category (used on Home -> My Courses & Course Hall)
const CATEGORY_PALETTE = {
  聖經研究: {
    bg: '#1e3a6d',
    fg: '#ffe5ad',
    accent: '#edc886',
    badgeBg: '#e7eef9',
    badgeFg: '#1e3a6d',
  },
  圣经研究: {
    bg: '#1e3a6d',
    fg: '#ffe5ad',
    accent: '#edc886',
    badgeBg: '#e7eef9',
    badgeFg: '#1e3a6d',
  },
  聖靈與恩賜: {
    bg: '#8c3b36',
    fg: '#ffe7c4',
    accent: '#f5be78',
    badgeBg: '#fbece9',
    badgeFg: '#8c3b36',
  },
  圣灵与恩赐: {
    bg: '#8c3b36',
    fg: '#ffe7c4',
    accent: '#f5be78',
    badgeBg: '#fbece9',
    badgeFg: '#8c3b36',
  },
  門徒建造: {
    bg: '#1f6357',
    fg: '#f6ecc9',
    accent: '#9bd8c8',
    badgeBg: '#e4f4f0',
    badgeFg: '#1f6357',
  },
  门徒建造: {
    bg: '#1f6357',
    fg: '#f6ecc9',
    accent: '#9bd8c8',
    badgeBg: '#e4f4f0',
    badgeFg: '#1f6357',
  },
  國度治理: {
    bg: '#52387d',
    fg: '#ffe3aa',
    accent: '#ccb7f2',
    badgeBg: '#efeafa',
    badgeFg: '#52387d',
  },
  国度治理: {
    bg: '#52387d',
    fg: '#ffe3aa',
    accent: '#ccb7f2',
    badgeBg: '#efeafa',
    badgeFg: '#52387d',
  },
  神學研究: {
    bg: '#2c536d',
    fg: '#e8f1fa',
    accent: '#9ac6e3',
    badgeBg: '#e7f1f7',
    badgeFg: '#2c536d',
  },
  神学研究: {
    bg: '#2c536d',
    fg: '#e8f1fa',
    accent: '#9ac6e3',
    badgeBg: '#e7f1f7',
    badgeFg: '#2c536d',
  },
  實踐神學: {
    bg: '#8c5a1f',
    fg: '#fff0cc',
    accent: '#f4ce85',
    badgeBg: '#f9f1e1',
    badgeFg: '#8c5a1f',
  },
  实践神学: {
    bg: '#8c5a1f',
    fg: '#fff0cc',
    accent: '#f4ce85',
    badgeBg: '#f9f1e1',
    badgeFg: '#8c5a1f',
  },
  牧會宣教: {
    bg: '#7a2f52',
    fg: '#ffe2ee',
    accent: '#e8a6c4',
    badgeBg: '#f8e9f0',
    badgeFg: '#7a2f52',
  },
  牧会宣教: {
    bg: '#7a2f52',
    fg: '#ffe2ee',
    accent: '#e8a6c4',
    badgeBg: '#f8e9f0',
    badgeFg: '#7a2f52',
  },
  實習實踐: {
    bg: '#486634',
    fg: '#eef5d3',
    accent: '#b8d49c',
    badgeBg: '#ebf3e5',
    badgeFg: '#486634',
  },
  实习实践: {
    bg: '#486634',
    fg: '#eef5d3',
    accent: '#b8d49c',
    badgeBg: '#ebf3e5',
    badgeFg: '#486634',
  },
};

const FALLBACK_SWATCHES = [
  { bg: '#1e3a6d', fg: '#ffe5ad', accent: '#edc886', badgeBg: '#e7eef9', badgeFg: '#1e3a6d' },
  { bg: '#1f6357', fg: '#f6ecc9', accent: '#9bd8c8', badgeBg: '#e4f4f0', badgeFg: '#1f6357' },
  { bg: '#52387d', fg: '#ffe3aa', accent: '#ccb7f2', badgeBg: '#efeafa', badgeFg: '#52387d' },
  { bg: '#8c3b36', fg: '#ffe7c4', accent: '#f5be78', badgeBg: '#fbece9', badgeFg: '#8c3b36' },
  { bg: '#8c5a1f', fg: '#fff0cc', accent: '#f4ce85', badgeBg: '#f9f1e1', badgeFg: '#8c5a1f' },
  { bg: '#2c536d', fg: '#e8f1fa', accent: '#9ac6e3', badgeBg: '#e7f1f7', badgeFg: '#2c536d' },
  { bg: '#7a2f52', fg: '#ffe2ee', accent: '#e8a6c4', badgeBg: '#f8e9f0', badgeFg: '#7a2f52' },
  { bg: '#486634', fg: '#eef5d3', accent: '#b8d49c', badgeBg: '#ebf3e5', badgeFg: '#486634' },
];

export function getCategoryColor(category) {
  const key = String(category || '').trim();
  if (!key) return FALLBACK_SWATCHES[0];
  if (CATEGORY_PALETTE[key]) return CATEGORY_PALETTE[key];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_SWATCHES[hash % FALLBACK_SWATCHES.length];
}

/**
 * Strips auto-generated internal/admin/technical boilerplate from student-facing course descriptions
 * while keeping genuine instructor/admin-authored course introductions intact.
 */
export function cleanStudentCourseDescription(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';

  // Pure system-seeded catalog/Drive boilerplate -> hide from student cards
  const isSystemSeedBoilerplate =
    (text.includes('《國度生命力職場聖經學院課程學分表》') ||
      text.includes('《国度生命力职场圣经学院课程学分表》') ||
      text.includes('NMBC Official Curriculum #')) &&
    (text.includes('共用雲端硬碟') ||
      text.includes('共享云端硬盘') ||
      text.includes('防快轉') ||
      text.includes('防快进') ||
      text.includes('浮水印') ||
      text.includes('水印') ||
      text.includes('影片候補中') ||
      text.includes('视频候补中') ||
      text.includes('管理員可隨時於後台綁定') ||
      text.includes('管理员可随时于后台绑定') ||
      text.includes('Course videos pending upload') ||
      text.includes('Google Drive'));

  if (isSystemSeedBoilerplate) return '';

  // Strip trailing technical sentence from seeded COR-101 description
  const stripped = text
    .replace(/本課程已直接綁定\s*Google Drive[\s\S]*$/u, '')
    .replace(/本课程已直接绑定\s*Google Drive[\s\S]*$/u, '')
    .trim();

  return stripped;
}

/**
 * Detects auto-generated technical placeholder reading_content (Drive Service Account / anti-skip / pending notes)
 * so students don't see irrelevant system explanations below the video player.
 */
export function isSystemBoilerplateReading(raw) {
  const text = String(raw || '').trim();
  if (!text) return true;
  return (
    text.includes('Google Drive Service Account') ||
    text.includes('本單元已串接共用雲端硬碟') ||
    text.includes('本單元已綁定 Google Drive 原始課堂錄影') ||
    text.includes('管理員可於後台綁定 Google Drive') ||
    text.includes('本單元依據《國度生命力職場聖經學院課程學分表》') ||
    text.includes('防側錄與學分保護')
  );
}
