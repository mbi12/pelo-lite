import { apiFetch } from './nativeRuntime.js';

// AbortSignal.timeout is missing on older iPhones; keep the same timeout there.
export async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await apiFetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
