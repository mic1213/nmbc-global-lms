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
  const portal = getPortalScope();
  const token = getStoredToken(portal);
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
    if (res.status === 401 && path !== '/api/auth/login' && token && token === getStoredToken(portal) && portal === getPortalScope()) {
      setStoredToken('', portal);
      window.dispatchEvent(new CustomEvent('lms:session-replaced', { detail: data?.code === 'SESSION_REPLACED' ? data.error : '登入已逾期，請重新登入。' }));
    }
    const errMsg = typeof data === 'object' && data?.error ? data.error : `HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.code = typeof data === 'object' ? data?.code : undefined;
    throw err;
  }
  return data;
}

export async function openAttachment(sub, action) {
  const tab = action === 'preview' ? window.open('about:blank', '_blank') : null;
  if (tab) tab.opener = null;
  try {
    const res = await fetch(`/api/assignments/${sub.id}/${action}`, {
      headers: { Authorization: 'Bearer ' + getStoredToken() },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('無法取得附件，請確認登入狀態與檔案權限。');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    if (tab && /^(application\/pdf|image\/(png|jpeg|webp|gif)|text\/plain)(;|$)/i.test(blob.type)) {
      tab.location.replace(url);
    } else {
      tab?.close();
      const link = document.createElement('a');
      link.href = url;
      link.download = sub.file_name || 'attachment';
      document.body.append(link);
      link.click();
      link.remove();
    }
  } catch (err) {
    tab?.close();
    window.alert(err.message);
  }
}
