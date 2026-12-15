import { apiFetch } from './nativeRuntime.js';

let qrReaderClass = null;
async function getQrReaderClass() {
  if (!qrReaderClass) {
    const module = await import('/vendor/zxing/qr-reader.js');
    qrReaderClass = module.BrowserQRCodeReader;
  }
  return qrReaderClass;
}

async function attendanceRequest(path, options = {}) {
  const response = await apiFetch(path, {
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  let payload = null;
  try { payload = await response.json(); } catch { /* A gateway may return plain text. */ }
  if (!response.ok) {
    const error = new Error(payload?.error || `Attendance request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export const attendanceApi = {
  status: () => attendanceRequest('/api/attendance/status'),
  createSession: (input) => attendanceRequest('/api/attendance/sessions', {
    method: 'POST', body: JSON.stringify(input)
  }),
  challenge: (sessionId) => attendanceRequest(`/api/attendance/sessions/${encodeURIComponent(sessionId)}/challenge`, {
    method: 'POST', body: '{}'
  }),
  closeSession: (sessionId) => attendanceRequest(`/api/attendance/sessions/${encodeURIComponent(sessionId)}/close`, {
    method: 'POST', body: '{}'
  }),
  scan: (qrValue) => attendanceRequest('/api/attendance/scan', {
    method: 'POST', body: JSON.stringify({ qrValue })
  }),
  decide: (checkinId, decision, note = '') => attendanceRequest(`/api/attendance/checkins/${encodeURIComponent(checkinId)}/decision`, {
    method: 'POST', body: JSON.stringify({ decision, note })
  })
};

let cameraControls = null;
let cameraReader = null;
let cameraRequestId = 0;

export function stopAttendanceCamera() {
  cameraRequestId += 1;
  try { cameraControls?.stop?.(); } catch { /* Camera may already be stopped. */ }
  cameraControls = null;
  cameraReader = null;
}

export async function startAttendanceCamera(videoElement, onResult) {
  stopAttendanceCamera();
  const requestId = cameraRequestId;
  if (!videoElement || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera scanning is not supported on this device. Use “Choose QR photo” instead.');
  }
  const BrowserQRCodeReader = await getQrReaderClass();
  if (requestId !== cameraRequestId) return null;
  const reader = new BrowserQRCodeReader(undefined, {
    delayBetweenScanAttempts: 180,
    delayBetweenScanSuccess: 700
  });
  cameraReader = reader;
  let resolved = false;
  const controls = await reader.decodeFromConstraints(
    { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
    videoElement,
    (result) => {
      if (!result || resolved || requestId !== cameraRequestId) return;
      resolved = true;
      const value = result.getText();
      stopAttendanceCamera();
      onResult?.(value);
    }
  );
  if (requestId !== cameraRequestId) {
    try { controls.stop?.(); } catch { /* View was closed before startup completed. */ }
    return null;
  }
  cameraControls = controls;
  if (resolved) {
    try { controls.stop?.(); } catch { /* Stream already stopped. */ }
    cameraControls = null;
    cameraReader = null;
  }
  return controls;
}

export async function decodeAttendanceImage(file) {
  if (!file || !String(file.type || '').startsWith('image/')) {
    throw new Error('Choose a photo containing the attendance QR code.');
  }
  const url = URL.createObjectURL(file);
  try {
    const BrowserQRCodeReader = await getQrReaderClass();
    const reader = new BrowserQRCodeReader();
    const result = await reader.decodeFromImageUrl(url);
    const value = result?.getText?.();
    if (!value) throw new Error('No QR code was found in that photo.');
    return value;
  } catch (err) {
    if (String(err?.message || '').includes('No QR code')) throw err;
    throw new Error('No readable QR code was found. Move closer and take a clear photo of the current code.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
