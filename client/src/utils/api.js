const TOKEN_KEY = 'meridian_lms_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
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
