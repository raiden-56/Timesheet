const TOKEN_KEY = 'tt_token';

export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
  },
};

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

/** True in the GitHub Pages build, where the API runs inside the browser. */
export const IS_DEMO = import.meta.env.VITE_DEMO === 'true';

async function demoCall(method, url, body) {
  const { ensure, save } = await import('@demo');
  const server = await ensure();
  const r = server.handle({ method, url, body, token: tokenStore.get() });
  if (r.status >= 400) {
    if (r.status === 401 && !url.startsWith('/auth/login')) onUnauthorized();
    throw new ApiError(r.status, r.body?.error || `Request failed (${r.status})`, r.body?.details);
  }
  if (method !== 'GET') save();
  return r;
}

async function request(method, url, body) {
  if (IS_DEMO) return (await demoCall(method, url, body)).body;
  const headers = { Accept: 'application/json' };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check your connection and try again.');
  }
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/login')) onUnauthorized();
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.details);
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
  /** Download a file from an authenticated endpoint. */
  async download(url, filename) {
    let blob;
    if (IS_DEMO) {
      const r = await demoCall('GET', url);
      blob = new Blob([r.body], { type: r.headers['content-type'] || 'text/plain' });
    } else {
      const res = await fetch(`/api${url}`, { headers: { Authorization: `Bearer ${tokenStore.get()}` } });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new ApiError(res.status, data?.error || 'Download failed');
      }
      blob = await res.blob();
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
};

export const qs = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};
