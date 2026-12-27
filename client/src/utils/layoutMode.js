const LAYOUT_KEY = 'nmbc_lms_layout_mode';
let cachedBreakpoints = null;

function getBreakpoints() {
  if (cachedBreakpoints) return cachedBreakpoints;
  const list = [];
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const r of Array.from(rules)) {
        if (r.media && r.media.mediaText && r.media.mediaText.includes('max-width')) {
          list.push([r.media, r.media.mediaText]);
        }
      }
    }
  } catch {
    // ignore stylesheet inspection errors
  }
  cachedBreakpoints = list;
  return list;
}

export function getSavedLayoutMode() {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === 'auto' || v === 'desktop' || v === 'mobile') return v;
  } catch {
    // ignore
  }
  return 'auto';
}

export function applyLayoutMode(mode) {
  const next = mode === 'desktop' || mode === 'mobile' ? mode : 'auto';
  document.documentElement.dataset.layout = next;
  const bps = getBreakpoints();
  for (const [media, original] of bps) {
    if (next === 'auto') {
      media.mediaText = original;
    } else if (next === 'desktop') {
      media.mediaText = 'not all';
    } else {
      media.mediaText = original.includes('360px') ? original : 'all';
    }
  }
  try {
    localStorage.setItem(LAYOUT_KEY, next);
  } catch {
    // ignore
  }
  return next;
}
