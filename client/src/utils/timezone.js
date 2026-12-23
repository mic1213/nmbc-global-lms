export const GLOBAL_REGIONS = [
  { code: 'TW', name_zh_tw: '台灣', name_zh_cn: '台湾', name_en: 'Taiwan', defaultTz: 'Asia/Taipei', flag: '🇹🇼' },
  { code: 'US', name_zh_tw: '美國（美東）', name_zh_cn: '美国（美东）', name_en: 'United States (East)', defaultTz: 'America/New_York', flag: '🇺🇸' },
  { code: 'US_W', name_zh_tw: '美國（美西）', name_zh_cn: '美国（美西）', name_en: 'United States (West)', defaultTz: 'America/Los_Angeles', flag: '🇺🇸' },
  { code: 'CA', name_zh_tw: '加拿大（溫哥華）', name_zh_cn: '加拿大（温哥华）', name_en: 'Canada (Vancouver)', defaultTz: 'America/Vancouver', flag: '🇨🇦' },
  { code: 'CA_E', name_zh_tw: '加拿大（多倫多）', name_zh_cn: '加拿大（多伦多）', name_en: 'Canada (Toronto)', defaultTz: 'America/Toronto', flag: '🇨🇦' },
  { code: 'AE', name_zh_tw: '杜拜 / 阿聯酋', name_zh_cn: '迪拜 / 阿联酋', name_en: 'Dubai / UAE', defaultTz: 'Asia/Dubai', flag: '🇦🇪' },
  { code: 'GB', name_zh_tw: '英國', name_zh_cn: '英国', name_en: 'United Kingdom', defaultTz: 'Europe/London', flag: '🇬🇧' },
  { code: 'JP', name_zh_tw: '日本', name_zh_cn: '日本', name_en: 'Japan', defaultTz: 'Asia/Tokyo', flag: '🇯🇵' },
  { code: 'CN', name_zh_tw: '中國大陸', name_zh_cn: '中国大陆', name_en: 'China Mainland', defaultTz: 'Asia/Shanghai', flag: '🇨🇳' },
  { code: 'SG', name_zh_tw: '新加坡', name_zh_cn: '新加坡', name_en: 'Singapore', defaultTz: 'Asia/Singapore', flag: '🇸🇬' },
  { code: 'AU', name_zh_tw: '澳洲', name_zh_cn: '澳大利亚', name_en: 'Australia', defaultTz: 'Australia/Sydney', flag: '🇦🇺' },
];

export function getCountryMeta(code) {
  return (
    GLOBAL_REGIONS.find((r) => r.code === code) || {
      code: code || 'INTL',
      name_zh_tw: code || '國際',
      name_zh_cn: code || '国际',
      name_en: code || 'International',
      defaultTz: 'UTC',
      flag: '🌐',
    }
  );
}

export function getCountryName(code, lang = 'zh-TW') {
  const m = getCountryMeta(code);
  if (lang === 'zh-CN') return m.name_zh_cn;
  if (lang === 'en') return m.name_en;
  return m.name_zh_tw;
}

export function formatDateTimeInTz(isoString, timeZone = 'Asia/Taipei', lang = 'zh-TW') {
  if (!isoString) return '—';
  // SQLite datetime('now') produces 'YYYY-MM-DD HH:MM:SS' in UTC without trailing Z
  const normalized =
    isoString.includes('T') || isoString.endsWith('Z')
      ? isoString
      : isoString.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoString;

  const locale = lang === 'en' ? 'en-US' : lang === 'zh-CN' ? 'zh-CN' : 'zh-TW';
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

export function formatLocalClock(timeZone = 'Asia/Taipei', lang = 'zh-TW') {
  const locale = lang === 'en' ? 'en-US' : lang === 'zh-CN' ? 'zh-CN' : 'zh-TW';
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date());
  } catch {
    return timeZone;
  }
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatVideoClock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
