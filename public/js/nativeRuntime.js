// Capacitor injects this bridge only inside the installed Android app.
export function isNativeApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

export const DEFAULT_API_ORIGIN = 'https://i-tutor-alpha.vercel.app';
const apiOrigin = typeof __ITUTOR_API_ORIGIN__ === 'string' ? __ITUTOR_API_ORIGIN__ : DEFAULT_API_ORIGIN;
const AUTH_TOKEN_KEY = 'itutor_secure_session_v1';

export function getAuthToken() {
  try { return localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch { return ''; }
}

export function setAuthToken(token) {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, String(token));
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch { /* Private browsing may block storage. */ }
}

export function resolveApiUrl(value, native = isNativeApp()) {
  // Keep packaged assets local, and never redirect signed uploads/external URLs.
  if (!native || typeof value !== 'string' || !value.startsWith('/api/')) return value;
  return `${apiOrigin}${value}`;
}

export function apiFetch(value, options = {}) {
  const resolved = resolveApiUrl(value);
  const isAppApi = typeof value === 'string' && value.startsWith('/api/');
  if (!isAppApi) return fetch(resolved, options);
  const token = getAuthToken();
  if (!token) return fetch(resolved, options);
  const headers = new Headers(options.headers || {});
  if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  return fetch(resolved, { ...options, headers });
}

export async function initializeNativeApp({ onBack, onResume } = {}) {
  if (!isNativeApp()) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => onBack?.(() => App.minimizeApp()));
  await App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) onResume?.();
  });
}
