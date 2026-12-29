const LEGACY_TOKEN_KEY = 'meridian_lms_token';
const STUDENT_TOKEN_KEY = 'meridian_lms_student_token';
const STAFF_TOKEN_KEY = 'meridian_lms_staff_token';

export function getPortalScope(explicitPortal) {
  if (explicitPortal === 'staff' || explicitPortal === 'student') return explicitPortal;
  const p = typeof window !== 'undefined' ? window.location.pathname || '/' : '/';
  return p === '/staff-cms' || p.startsWith('/staff-cms/') ? 'staff' : 'student';
}

function keyForPortal(portal) {
  return getPortalScope(portal) === 'staff' ? STAFF_TOKEN_KEY : STUDENT_TOKEN_KEY;
}

function decodeJwtRole(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return '';
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
    return JSON.parse(json)?.role || '';
  } catch {
    return '';
  }
}

export function getStoredToken(portal) {
  const scope = getPortalScope(portal);
  const key = keyForPortal(scope);
  const existing = localStorage.getItem(key);
  if (existing) return existing;

  // One-time seamless migration from legacy shared key without cross-portal leakage
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
  if (legacy) {
    const role = decodeJwtRole(legacy);
    const isLegacyStaff = role === 'admin' || role === 'teacher';
    if ((scope === 'staff' && isLegacyStaff) || (scope === 'student' && role === 'student')) {
      localStorage.setItem(key, legacy);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      return legacy;
    }
  }
  return '';
}

export function setStoredToken(token, portal) {
  const scope = getPortalScope(portal);
  const key = keyForPortal(scope);
  if (token) {
    localStorage.setItem(key, token);
  } else {
    localStorage.removeItem(key);
    const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (legacy) {
      const role = decodeJwtRole(legacy);
      const isLegacyStaff = role === 'admin' || role === 'teacher';
      if ((scope === 'staff' && isLegacyStaff) || (scope === 'student' && role === 'student')) {
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      }
    }
  }
}

export async function apiFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && typeof options.body === 'object') {
    headers.set('Content-Type', 'application/json');
    options = { ...options, body: JSON.stringify(options.body) };
  }

  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && typeof data === 'object' && data?.code === 'SESSION_REPLACED') {
      setStoredToken('');
      window.dispatchEvent(new CustomEvent('lms:session-replaced', { detail: data.error }));
    }
    const errMsg = typeof data === 'object' && data?.error ? data.error : `HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.code = typeof data === 'object' ? data?.code : undefined;
    throw err;
  }
  return data;
}

export function withAuthQuery(url) {
  const token = getStoredToken();
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}
