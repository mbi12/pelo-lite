// 1:1 WebRTC audio calls.
//
// Signaling rides the existing sync pipeline: every signal is POSTed to
// /api/calls/signals, mirrored into the shared snapshot for the sync cadence,
// and fast-polled via /api/calls/peek while a call is live (≤1.2s answers).
// STUN only — no TURN — so most sessions connect directly.

import { apiFetch } from './nativeRuntime.js';
import { playNotificationSound } from './notifications.js';

const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];
const PEEK_INTERVAL_MS = 1100;
const RING_TIMEOUT_MS = 60000;
const DISMISS_AFTER_MS = 2500;
const FAILED_DISMISS_MS = 5000;

let call = null;
let pc = null;
let localStream = null;
let remoteStream = null;
let audioEl = null;
let processedIds = new Set();
let onStateChange = () => {};

function emit() {
  try { onStateChange(); } catch (err) { console.error('[call] state-change failed', err); }
}

function makeCallId() {
  const raw = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return String(raw).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function parsePayload(signal) {
  try { return JSON.parse(signal.payload || '{}'); } catch { return {}; }
}

function ensureAudioEl() {
  if (!audioEl) {
    audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.setAttribute('aria-hidden', 'true');
    audioEl.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(audioEl);
  }
  return audioEl;
}

function teardownMedia() {
  try { pc && pc.close(); } catch { /* already closed */ }
  pc = null;
  try { localStream && localStream.getTracks().forEach((track) => track.stop()); } catch { /* noop */ }
  localStream = null;
  remoteStream = null;
  if (audioEl) {
    try { audioEl.pause(); } catch { /* noop */ }
    audioEl.srcObject = null;
  }
}

function stopRing() {
  if (call?.ringAudioTimer) clearInterval(call.ringAudioTimer);
  if (call) call.ringAudioTimer = null;
}

function stopPolling() {
  if (call?.pollTimer) clearInterval(call.pollTimer);
  if (call) call.pollTimer = null;
}

function stopTicker() {
  if (call?.ticker) clearInterval(call.ticker);
  if (call) call.ticker = null;
}

function clearTimers() {
  stopRing();
  stopPolling();
  stopTicker();
  if (call?.ringTimeout) clearTimeout(call.ringTimeout);
  if (call) call.ringTimeout = null;
}

function finishCall(phase) {
  if (!call) return;
  clearTimers();
  teardownMedia();
  call.phase = phase;
  call.finishedAt = Date.now();
  emit();
  const dismissAfter = phase === 'failed' ? FAILED_DISMISS_MS : DISMISS_AFTER_MS;
  const finished = call;
  finished.dismissTimer = setTimeout(() => {
    if (call === finished) {
      call = null;
      emit();
    }
  }, dismissAfter);
}

async function sendRaw(toUser, callId, kind, payload = '') {
  try {
    await apiFetch('/api/calls/signals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ call_id: callId, room_id: call?.roomId || '', to_user: toUser, kind, payload }),
    });
  } catch { /* transient — timeouts and later signals cover the gap */ }
}

function sendSignal(kind, payload = '') {
  if (!call) return Promise.resolve();
  return sendRaw(call.peerId, call.callId, kind, payload);
}

function queueIce(payload) {
  if (!payload || !payload.candidate) return;
  const candidate = {
    candidate: payload.candidate,
    sdpMid: payload.sdpMid ?? undefined,
    sdpMLineIndex: payload.sdpMLineIndex ?? undefined,
  };
  if (pc && pc.remoteDescription) {
    pc.addIceCandidate(candidate).catch(() => {});
  } else if (call) {
    (call.iceQueue ||= []).push(candidate);
  }
}

function flushIce() {
  if (!pc || !call) return;
  const queued = call.iceQueue || [];
  call.iceQueue = [];
  queued.forEach((candidate) => pc.addIceCandidate(candidate).catch(() => {}));
}

function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function startTicker() {
  stopTicker();
  if (!call) return;
  call.ticker = setInterval(() => {
    const el = document.querySelector('[data-call-timer]');
    if (!el || !call) return;
    if (call.phase === 'active' && call.connectedAt) {
      el.textContent = fmtDuration(Date.now() - call.connectedAt);
    }
  }, 500);
}

function startPolling() {
  stopPolling();
  if (!call) return;
  if (!call.pollSince) call.pollSince = new Date(Date.now() - 30000).toISOString();
  call.pollTimer = setInterval(async () => {
    if (!call) { stopPolling(); return; }
    const since = call.pollSince;
    try {
      const res = await apiFetch(`/api/calls/peek?after=${encodeURIComponent(since || '')}`);
      if (!res.ok) return;
      const data = await res.json();
      call.pollSince = new Date(Date.now() - 2000).toISOString();
      ingest(Array.isArray(data?.signals) ? data.signals : []);
    } catch { /* next tick retries */ }
  }, PEEK_INTERVAL_MS);
}

function startIncomingRing() {
  stopRing();
  if (!call) return;
  const chime = () => { try { playNotificationSound(); } catch { /* autoplay may be locked */ } };
  chime();
  call.ringAudioTimer = setInterval(chime, 2600);
}

function createPeerConnection() {
  const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  conn.onicecandidate = (event) => {
    if (!event.candidate || !call) return;
    sendSignal('ice', JSON.stringify({
      candidate: event.candidate.candidate,
      sdpMid: event.candidate.sdpMid,
      sdpMLineIndex: event.candidate.sdpMLineIndex,
    }));
  };
  conn.ontrack = (event) => {
    remoteStream = event.streams[0] || new MediaStream([event.track]);
    const el = ensureAudioEl();
    el.srcObject = remoteStream;
    el.play().catch(() => {});
  };
  conn.onconnectionstatechange = () => {
    if (!call) return;
    const state = conn.connectionState;
    if (state === 'connected') {
      if (call.phase !== 'active') {
        call.phase = 'active';
        call.connectedAt = call.connectedAt || Date.now();
        emit();
      }
    } else if (state === 'failed') {
      finishCall('failed');
    } else if (state === 'disconnected' && !call.disconnectWatch) {
      call.disconnectWatch = setTimeout(() => {
        if (call && conn.connectionState === 'disconnected') finishCall('failed');
        if (call) call.disconnectWatch = null;
      }, 8000);
    } else if (state === 'connected' && call.disconnectWatch) {
      clearTimeout(call.disconnectWatch);
      call.disconnectWatch = null;
    }
  };
  return conn;
}

async function startCall({ roomId, peerId, peerName, myName } = {}) {
  if (call || !roomId || !peerId) return false;
  processedIds = new Set();
  call = {
    callId: makeCallId(),
    roomId,
    peerId,
    peerName: peerName || 'i-tutor',
    role: 'caller',
    phase: 'calling',
    startedAt: Date.now(),
    muted: false,
    iceQueue: [],
  };
  emit();
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    call = null;
    emit();
    return false;
  }
  pc = createPeerConnection();
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal('offer', JSON.stringify({ sdp: offer.sdp, type: offer.type, from_name: myName || '' }));
  } catch {
    finishCall('failed');
    return false;
  }
  startPolling();
  startTicker();
  call.ringTimeout = setTimeout(() => {
    if (call && call.phase === 'calling') {
      void sendSignal('cancel');
      finishCall('missed');
    }
  }, RING_TIMEOUT_MS);
  emit();
  return true;
}

async function answerCall() {
  if (!call || call.role !== 'callee' || !call.pendingOffer) return false;
  const offer = call.pendingOffer;
  call.pendingOffer = null;
  call.phase = 'connecting';
  stopRing();
  if (call.ringTimeout) { clearTimeout(call.ringTimeout); call.ringTimeout = null; }
  emit();
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    void sendSignal('decline');
    clearTimers();
    call = null;
    emit();
    return false;
  }
  pc = createPeerConnection();
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  try {
    await pc.setRemoteDescription({ type: offer.type || 'offer', sdp: offer.sdp });
    flushIce();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await sendSignal('answer', JSON.stringify({ sdp: answer.sdp, type: answer.type }));
  } catch {
    finishCall('failed');
    return false;
  }
  startPolling();
  startTicker();
  emit();
  return true;
}

async function declineCall() {
  if (!call || call.role !== 'callee') return;
  const target = call;
  clearTimers();
  teardownMedia();
  void sendRaw(target.peerId, target.callId, 'decline');
  call = null;
  emit();
}

async function hangupCall() {
  if (!call) return;
  const wasIncoming = call.phase === 'incoming';
  void sendSignal(wasIncoming ? 'decline' : 'hangup');
  finishCall(wasIncoming ? 'declined' : 'ended');
}

async function cancelCall() {
  if (!call) return;
  void sendSignal('cancel');
  finishCall('cancelled');
}

function toggleMute() {
  if (!call || !localStream) return;
  call.muted = !call.muted;
  localStream.getAudioTracks().forEach((track) => { track.enabled = !call.muted; });
  emit();
}

function dismiss() {
  if (!call) return;
  clearTimers();
  if (call.dismissTimer) clearTimeout(call.dismissTimer);
  teardownMedia();
  call = null;
  emit();
}

function ingest(signals) {
  if (!Array.isArray(signals) || !signals.length) return;
  const ordered = [...signals].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  let changed = false;
  for (const signal of ordered) {
    if (!signal || !signal.id || processedIds.has(signal.id)) continue;
    processedIds.add(signal.id);
    if (processedIds.size > 400) processedIds = new Set([...processedIds].slice(-200));
    const payload = parsePayload(signal);
    const sameCall = Boolean(call && signal.call_id === call.callId);

    if (signal.kind === 'offer' && !sameCall) {
      const busy = call && ['calling', 'connecting', 'active', 'incoming'].includes(call.phase);
      if (busy) {
        // Busy with another call (or a duplicate offer): decline politely.
        void sendRaw(signal.from_user, signal.call_id, 'decline');
        continue;
      }
      if (call?.dismissTimer) clearTimeout(call.dismissTimer);
      call = {
        callId: signal.call_id,
        roomId: signal.room_id,
        peerId: signal.from_user,
        peerName: payload.from_name || 'i-tutor',
        role: 'callee',
        phase: 'incoming',
        startedAt: Date.parse(signal.created_at || '') || Date.now(),
        pendingOffer: { sdp: payload.sdp, type: payload.type },
        muted: false,
        iceQueue: [],
      };
      startIncomingRing();
      startPolling();
      startTicker();
      call.ringTimeout = setTimeout(() => {
        if (call && call.phase === 'incoming') finishCall('missed');
      }, RING_TIMEOUT_MS);
      changed = true;
      continue;
    }
    if (!sameCall) continue;

    if (signal.kind === 'answer' && call.role === 'caller' && pc) {
      (async () => {
        try {
          await pc.setRemoteDescription({ type: payload.type || 'answer', sdp: payload.sdp });
          flushIce();
          if (call && call.phase === 'calling') {
            call.phase = 'connecting';
            emit();
          }
        } catch { /* ICE or renegotiation failure surfaces via connectionState */ }
      })();
      changed = true;
    } else if (signal.kind === 'ice') {
      queueIce(payload);
      changed = true;
    } else if (signal.kind === 'hangup') {
      if (call.phase !== 'ended' && call.phase !== 'declined') { finishCall('ended'); changed = true; }
    } else if (signal.kind === 'decline') {
      if (call.phase !== 'ended' && call.phase !== 'declined') { finishCall('declined'); changed = true; }
    } else if (signal.kind === 'cancel') {
      if (call.phase !== 'ended' && call.phase !== 'declined' && call.phase !== 'missed') {
        finishCall(call.phase === 'incoming' ? 'missed' : 'ended');
        changed = true;
      }
    }
  }
  if (changed) emit();
}

export function getCallState() {
  return call;
}

// Read-only introspection for tests and manual debugging.
export function getCallDebug() {
  return { call, pc, localStream, remoteStream };
}

export function createAudioCallController(options = {}) {
  // Assign the MODULE-level handler (a destructured param would shadow it and
  // leave every emit() calling the default no-op — updates then only landed on
  // the next unrelated 5s sync render).
  onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : () => {};
  if (typeof window !== 'undefined' && !window.__itutorCallHooks) {
    window.__itutorCallHooks = true;
    window.addEventListener('pagehide', () => {
      if (call && (call.phase === 'active' || call.phase === 'connecting' || call.phase === 'calling')) {
        const target = call;
        void sendRaw(target.peerId, target.callId, 'hangup');
      }
    });
  }
  return { startCall, answerCall, declineCall, hangupCall, cancelCall, toggleMute, dismiss, ingest, getState: () => call };
}
