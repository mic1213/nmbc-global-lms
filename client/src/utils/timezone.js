/**
 * Complete global countries & territories registry (~200+ ISO 3166-1 regions)
 * with flag emojis, localized Traditional/Simplified Chinese & English names
 * (via native Intl.DisplayNames with clean fallbacks), and accurate IANA timezones.
 */

// Frequently used NMBC regions pinned at the top for fast selection
const PINNED_REGIONS = [
  { code: 'TW', name_zh_tw: '台灣', name_zh_cn: '台湾', name_en: 'Taiwan', defaultTz: 'Asia/Taipei' },
  { code: 'US', name_zh_tw: '美國（美東）', name_zh_cn: '美国（美东）', name_en: 'United States (East)', defaultTz: 'America/New_York' },
  { code: 'US_W', iso: 'US', name_zh_tw: '美國（美西）', name_zh_cn: '美国（美西）', name_en: 'United States (West)', defaultTz: 'America/Los_Angeles' },
  { code: 'CA', name_zh_tw: '加拿大（溫哥華）', name_zh_cn: '加拿大（温哥华）', name_en: 'Canada (Vancouver)', defaultTz: 'America/Vancouver' },
  { code: 'CA_E', iso: 'CA', name_zh_tw: '加拿大（多倫多）', name_zh_cn: '加拿大（多伦多）', name_en: 'Canada (Toronto)', defaultTz: 'America/Toronto' },
  { code: 'CN', name_zh_tw: '中國大陸', name_zh_cn: '中国大陆', name_en: 'China Mainland', defaultTz: 'Asia/Shanghai' },
  { code: 'HK', name_zh_tw: '香港', name_zh_cn: '香港', name_en: 'Hong Kong', defaultTz: 'Asia/Hong_Kong' },
  { code: 'MO', name_zh_tw: '澳門', name_zh_cn: '澳门', name_en: 'Macau', defaultTz: 'Asia/Macau' },
  { code: 'JP', name_zh_tw: '日本', name_zh_cn: '日本', name_en: 'Japan', defaultTz: 'Asia/Tokyo' },
  { code: 'KR', name_zh_tw: '韓國', name_zh_cn: '韩国', name_en: 'South Korea', defaultTz: 'Asia/Seoul' },
  { code: 'SG', name_zh_tw: '新加坡', name_zh_cn: '新加坡', name_en: 'Singapore', defaultTz: 'Asia/Singapore' },
  { code: 'MY', name_zh_tw: '馬來西亞', name_zh_cn: '马来西亚', name_en: 'Malaysia', defaultTz: 'Asia/Kuala_Lumpur' },
  { code: 'AU', name_zh_tw: '澳洲', name_zh_cn: '澳大利亚', name_en: 'Australia', defaultTz: 'Australia/Sydney' },
  { code: 'NZ', name_zh_tw: '紐西蘭', name_zh_cn: '新西兰', name_en: 'New Zealand', defaultTz: 'Pacific/Auckland' },
  { code: 'GB', name_zh_tw: '英國', name_zh_cn: '英国', name_en: 'United Kingdom', defaultTz: 'Europe/London' },
  { code: 'AE', name_zh_tw: '杜拜 / 阿聯酋', name_zh_cn: '迪拜 / 阿联酋', name_en: 'Dubai / UAE', defaultTz: 'Asia/Dubai' },
];

// Complete world ISO 3166-1 alpha-2 country codes mapped to primary IANA timezone
const WORLD_COUNTRY_TZ = [
  ['AF', 'Asia/Kabul'], ['AL', 'Europe/Tirane'], ['DZ', 'Africa/Algiers'], ['AD', 'Europe/Andorra'],
  ['AO', 'Africa/Luanda'], ['AG', 'America/Antigua'], ['AR', 'America/Argentina/Buenos_Aires'], ['AM', 'Asia/Yerevan'],
  ['AT', 'Europe/Vienna'], ['AZ', 'Asia/Baku'], ['BS', 'America/Nassau'], ['BH', 'Asia/Bahrain'],
  ['BD', 'Asia/Dhaka'], ['BB', 'America/Barbados'], ['BY', 'Europe/Minsk'], ['BE', 'Europe/Brussels'],
  ['BZ', 'America/Belize'], ['BJ', 'Africa/Porto-Novo'], ['BT', 'Asia/Thimphu'], ['BO', 'America/La_Paz'],
  ['BA', 'Europe/Sarajevo'], ['BW', 'Africa/Gaborone'], ['BR', 'America/Sao_Paulo'], ['BN', 'Asia/Brunei'],
  ['BG', 'Europe/Sofia'], ['BF', 'Africa/Ouagadougou'], ['BI', 'Africa/Bujumbura'], ['CV', 'Atlantic/Cape_Verde'],
  ['KH', 'Asia/Phnom_Penh'], ['CM', 'Africa/Douala'], ['CF', 'Africa/Bangui'], ['TD', 'Africa/Ndjamena'],
  ['CL', 'America/Santiago'], ['CO', 'America/Bogota'], ['KM', 'Indian/Comoro'], ['CG', 'Africa/Brazzaville'],
  ['CD', 'Africa/Kinshasa'], ['CR', 'America/Costa_Rica'], ['CI', 'Africa/Abidjan'], ['HR', 'Europe/Zagreb'],
  ['CU', 'America/Havana'], ['CY', 'Asia/Nicosia'], ['CZ', 'Europe/Prague'], ['DK', 'Europe/Copenhagen'],
  ['DJ', 'Africa/Djibouti'], ['DM', 'America/Dominica'], ['DO', 'America/Santo_Domingo'], ['EC', 'America/Guayaquil'],
  ['EG', 'Africa/Cairo'], ['SV', 'America/El_Salvador'], ['GQ', 'Africa/Malabo'], ['ER', 'Africa/Asmara'],
  ['EE', 'Europe/Tallinn'], ['SZ', 'Africa/Mbabane'], ['ET', 'Africa/Addis_Ababa'], ['FJ', 'Pacific/Fiji'],
  ['FI', 'Europe/Helsinki'], ['FR', 'Europe/Paris'], ['GA', 'Africa/Libreville'], ['GM', 'Africa/Banjul'],
  ['GE', 'Asia/Tbilisi'], ['DE', 'Europe/Berlin'], ['GH', 'Africa/Accra'], ['GR', 'Europe/Athens'],
  ['GD', 'America/Grenada'], ['GT', 'America/Guatemala'], ['GN', 'Africa/Conakry'], ['GW', 'Africa/Bissau'],
  ['GY', 'America/Guyana'], ['HT', 'America/Port-au-Prince'], ['HN', 'America/Tegucigalpa'], ['HU', 'Europe/Budapest'],
  ['IS', 'Atlantic/Reykjavik'], ['IN', 'Asia/Kolkata'], ['ID', 'Asia/Jakarta'], ['IR', 'Asia/Tehran'],
  ['IQ', 'Asia/Baghdad'], ['IE', 'Europe/Dublin'], ['IL', 'Asia/Jerusalem'], ['IT', 'Europe/Rome'],
  ['JM', 'America/Jamaica'], ['JO', 'Asia/Amman'], ['KZ', 'Asia/Almaty'], ['KE', 'Africa/Nairobi'],
  ['KI', 'Pacific/Tarawa'], ['KP', 'Asia/Pyongyang'], ['KW', 'Asia/Kuwait'], ['KG', 'Asia/Bishkek'],
  ['LA', 'Asia/Vientiane'], ['LV', 'Europe/Riga'], ['LB', 'Asia/Beirut'], ['LS', 'Africa/Maseru'],
  ['LR', 'Africa/Monrovia'], ['LY', 'Africa/Tripoli'], ['LI', 'Europe/Vaduz'], ['LT', 'Europe/Vilnius'],
  ['LU', 'Europe/Luxembourg'], ['MG', 'Indian/Antananarivo'], ['MW', 'Africa/Blantyre'], ['MV', 'Indian/Maldives'],
  ['ML', 'Africa/Bamako'], ['MT', 'Europe/Malta'], ['MH', 'Pacific/Majuro'], ['MR', 'Africa/Nouakchott'],
  ['MU', 'Indian/Mauritius'], ['MX', 'America/Mexico_City'], ['FM', 'Pacific/Pohnpei'], ['MD', 'Europe/Chisinau'],
  ['MC', 'Europe/Monaco'], ['MN', 'Asia/Ulaanbaatar'], ['ME', 'Europe/Podgorica'], ['MA', 'Africa/Casablanca'],
  ['MZ', 'Africa/Maputo'], ['MM', 'Asia/Yangon'], ['NA', 'Africa/Windhoek'], ['NR', 'Pacific/Nauru'],
  ['NP', 'Asia/Kathmandu'], ['NL', 'Europe/Amsterdam'], ['NI', 'America/Managua'], ['NE', 'Africa/Niamey'],
  ['NG', 'Africa/Lagos'], ['MK', 'Europe/Skopje'], ['NO', 'Europe/Oslo'], ['OM', 'Asia/Muscat'],
  ['PK', 'Asia/Karachi'], ['PW', 'Pacific/Palau'], ['PS', 'Asia/Hebron'], ['PA', 'America/Panama'],
  ['PG', 'Pacific/Port_Moresby'], ['PY', 'America/Asuncion'], ['PE', 'America/Lima'], ['PH', 'Asia/Manila'],
  ['PL', 'Europe/Warsaw'], ['PT', 'Europe/Lisbon'], ['PR', 'America/Puerto_Rico'], ['QA', 'Asia/Qatar'],
  ['RO', 'Europe/Bucharest'], ['RU', 'Europe/Moscow'], ['RW', 'Africa/Kigali'], ['KN', 'America/St_Kitts'],
  ['LC', 'America/St_Lucia'], ['VC', 'America/St_Vincent'], ['WS', 'Pacific/Apia'], ['SM', 'Europe/San_Marino'],
  ['ST', 'Africa/Sao_Tome'], ['SA', 'Asia/Riyadh'], ['SN', 'Africa/Dakar'], ['RS', 'Europe/Belgrade'],
  ['SC', 'Indian/Mahe'], ['SL', 'Africa/Freetown'], ['SK', 'Europe/Bratislava'], ['SI', 'Europe/Ljubljana'],
  ['SB', 'Pacific/Guadalcanal'], ['SO', 'Africa/Mogadishu'], ['ZA', 'Africa/Johannesburg'], ['SS', 'Africa/Juba'],
  ['ES', 'Europe/Madrid'], ['LK', 'Asia/Colombo'], ['SD', 'Africa/Khartoum'], ['SR', 'America/Paramaribo'],
  ['SE', 'Europe/Stockholm'], ['CH', 'Europe/Zurich'], ['SY', 'Asia/Damascus'], ['TJ', 'Asia/Dushanbe'],
  ['TZ', 'Africa/Dar_es_Salaam'], ['TH', 'Asia/Bangkok'], ['TL', 'Asia/Dili'], ['TG', 'Africa/Lome'],
  ['TO', 'Pacific/Tongatapu'], ['TT', 'America/Port_of_Spain'], ['TN', 'Africa/Tunis'], ['TR', 'Europe/Istanbul'],
  ['TM', 'Asia/Ashgabat'], ['TV', 'Pacific/Funafuti'], ['UG', 'Africa/Kampala'], ['UA', 'Europe/Kyiv'],
  ['UY', 'America/Montevideo'], ['UZ', 'Asia/Tashkent'], ['VU', 'Pacific/Efate'], ['VA', 'Europe/Vatican'],
  ['VE', 'America/Caracas'], ['VN', 'Asia/Ho_Chi_Minh'], ['YE', 'Asia/Aden'], ['ZM', 'Africa/Lusaka'],
  ['ZW', 'Africa/Harare'], ['GU', 'Pacific/Guam'],
];

function isoToFlag(iso2) {
  const clean = String(iso2 || '').slice(0, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return '🌐';
  return String.fromCodePoint(0x1f1e6 + clean.charCodeAt(0) - 65, 0x1f1e6 + clean.charCodeAt(1) - 65);
}

function makeRegionDisplay(locale) {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      return new Intl.DisplayNames([locale], { type: 'region' });
    }
  } catch {
    // fallback to code
  }
  return null;
}

const dnTw = makeRegionDisplay('zh-Hant-TW');
const dnCn = makeRegionDisplay('zh-Hans-CN');
const dnEn = makeRegionDisplay('en');

const pinnedCodes = new Set(PINNED_REGIONS.map((r) => r.code));

const ALL_WORLD_REGIONS = WORLD_COUNTRY_TZ.filter(([code]) => !pinnedCodes.has(code))
  .map(([code, defaultTz]) => {
    const name_zh_tw = dnTw?.of(code) || code;
    const name_zh_cn = dnCn?.of(code) || name_zh_tw;
    const name_en = dnEn?.of(code) || code;
    return {
      code,
      name_zh_tw,
      name_zh_cn,
      name_en,
      name: name_zh_tw,
      defaultTz,
      flag: isoToFlag(code),
    };
  })
  .sort((a, b) => a.name_zh_tw.localeCompare(b.name_zh_tw, 'zh-Hant'));

export const GLOBAL_REGIONS = [
  ...PINNED_REGIONS.map((r) => ({
    ...r,
    name: r.name_zh_tw,
    flag: isoToFlag(r.iso || r.code),
  })),
  ...ALL_WORLD_REGIONS,
];

export function getCountryMeta(code) {
  const found = GLOBAL_REGIONS.find((r) => r.code === code);
  if (found) return found;
  const iso = String(code || '').slice(0, 2).toUpperCase();
  if (/^[A-Z]{2}$/.test(iso)) {
    const tw = dnTw?.of(iso) || iso;
    const cn = dnCn?.of(iso) || tw;
    const en = dnEn?.of(iso) || iso;
    return {
      code: iso,
      name_zh_tw: tw,
      name_zh_cn: cn,
      name_en: en,
      name: tw,
      defaultTz: 'UTC',
      flag: isoToFlag(iso),
    };
  }
  return {
    code: code || 'INTL',
    name_zh_tw: code || '國際',
    name_zh_cn: code || '国际',
    name_en: code || 'International',
    name: code || '國際',
    defaultTz: 'UTC',
    flag: '🌐',
  };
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

function getTzOffsetLabel(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const off = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    return off.replace('GMT', 'UTC');
  } catch {
    return 'UTC';
  }
}

const PINNED_TZ_LABELS = [
  ['Asia/Taipei', '台灣 · 台北'],
  ['Asia/Shanghai', '中國大陸 · 上海／北京'],
  ['Asia/Hong_Kong', '香港'],
  ['Asia/Tokyo', '日本 · 東京'],
  ['Asia/Seoul', '韓國 · 首爾'],
  ['Asia/Singapore', '新加坡'],
  ['Asia/Kuala_Lumpur', '馬來西亞 · 吉隆坡'],
  ['Australia/Sydney', '澳洲 · 雪梨'],
  ['Pacific/Auckland', '紐西蘭 · 奧克蘭'],
  ['America/Los_Angeles', '美國（美西）· 洛杉磯'],
  ['America/Vancouver', '加拿大（加西）· 溫哥華'],
  ['America/Chicago', '美國（美中）· 芝加哥'],
  ['America/New_York', '美國（美東）· 紐約'],
  ['America/Toronto', '加拿大（加東）· 多倫多'],
  ['Europe/London', '英國 · 倫敦'],
  ['Europe/Paris', '歐洲中部 · 巴黎／柏林'],
  ['Asia/Dubai', '杜拜 / 阿聯酋'],
  ['UTC', '世界協調時間 (UTC)'],
];

let cachedTzOptions = null;

export function getTimezoneOptions(currentTz = '') {
  if (!cachedTzOptions) {
    const seen = new Set();
    const list = [];
    for (const [tz, label] of PINNED_TZ_LABELS) {
      seen.add(tz);
      list.push({ tz, label: `(${getTzOffsetLabel(tz)}) ${label} · ${tz}` });
    }
    const extraTzs = new Set();
    for (const r of GLOBAL_REGIONS) {
      if (r.defaultTz && !seen.has(r.defaultTz)) extraTzs.add(r.defaultTz);
    }
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
        for (const tz of Intl.supportedValuesOf('timeZone')) {
          if (!seen.has(tz)) extraTzs.add(tz);
        }
      }
    } catch {
      // ignore on older runtimes
    }
    const sortedExtra = [...extraTzs].sort((a, b) => a.localeCompare(b));
    for (const tz of sortedExtra) {
      list.push({ tz, label: `(${getTzOffsetLabel(tz)}) ${tz}` });
    }
    cachedTzOptions = list;
  }
  if (currentTz && !cachedTzOptions.some((o) => o.tz === currentTz)) {
    return [{ tz: currentTz, label: `(${getTzOffsetLabel(currentTz)}) ${currentTz}` }, ...cachedTzOptions];
  }
  return cachedTzOptions;
}
