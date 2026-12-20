const TOKEN_KEY = 'rcpm_auth_token';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const RAW_WS_URL = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalized}` : normalized;
}

export function wsUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (RAW_WS_URL) return `${RAW_WS_URL}${normalized}`;
  if (RAW_API_BASE && /^https?:\/\//i.test(RAW_API_BASE)) {
    const wsBase = RAW_API_BASE.replace(/^http/i, 'ws');
    return `${wsBase}${normalized}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${normalized}`;
}

export async function parseJsonSafe<T>(res: Response): Promise<{
  data: T | null;
  parseError?: string;
}> {
  const text = await res.text();
  if (!text) {
    return { data: null, parseError: `Server returned an empty response (HTTP ${res.status}).` };
  }
  try {
    return { data: JSON.parse(text) as T };
  } catch {
    return {
      data: null,
      parseError: `API endpoint returned non-JSON (HTTP ${res.status}). Make sure the backend API is deployed and reachable.`,
    };
  }
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const target = typeof input === 'string' ? apiUrl(input) : input;
  return fetch(target, { ...init, headers });
}
