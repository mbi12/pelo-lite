const CACHE_NAME = 'itutor-standalone-v106';
const OFFLINE_ASSETS = [
  '/',
  '/index.html',
  '/css/styles.css?v=100',
  '/js/helpers.js',
  '/css/styles.css',
  '/js/app.js?v=93',
  '/js/app.js',
  '/js/audioCall.js',
  '/js/attendanceClient.js',
  '/js/emblem.js',
  '/js/mediaViewer.js',
  '/js/chatMenu.js',
  '/js/offlineStore.js',
  '/js/progressUtils.js',
  '/js/notifications.js',
  '/js/readReceipts.js',
  '/js/fetchWithTimeout.js',
  '/js/messageDelivery.js',
  '/js/chatPerformance.js',
  '/js/buttonFeedback.js',
  '/js/liquidGlass.js',
  '/js/liquidDock.js',
  '/js/liquidHoverLens.js',
  '/js/navigationLayout.js',
  '/js/nativeRuntime.js',
  '/js/appUpdates.js',
  '/js/appUpdateController.js',
  '/js/teacherDashboard.js',
  '/js/studyBackup.js',
  '/js/contactUtils.js',
  '/js/defaultSeed.js',
  '/vendor/pdfjs/pdf.min.js',
  '/vendor/pdfjs/pdf.worker.min.js',
  '/vendor/zxing/qr-reader.js',
  '/samples/trig-identities-worksheet.pdf',
  '/samples/newton-pulley-diagram.svg',
  '/assets/itutor-official-flyer.jpg?v=2',
  '/icon.svg',
  '/assets/icon-180.png',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/manifest.webmanifest',
  '/assets/itutor-logo.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          OFFLINE_ASSETS.map((assetUrl) =>
            fetch(assetUrl, { cache: 'reload' }).then((res) => {
              if (res && res.ok) return cache.put(assetUrl, res);
              return null;
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Leave third-party network requests alone. Returning our offline app shell
  // for a failed GitHub/API request breaks JSON-based update checks.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  const isCodeOrDoc =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js');

  event.respondWith(
    fetch(request, isCodeOrDoc ? { cache: 'no-cache' } : undefined)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request, { ignoreSearch: true })
          .then((cached) => cached || caches.match('/index.html'))
      )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) {
      await client.focus();
      client.postMessage({ type: 'OPEN_MESSAGES' });
    } else {
      await self.clients.openWindow('/?view=messages');
    }
  })());
});

// Push wakes this service worker even when there is no open page or polling.
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data?.json() || {}; } catch { /* Generic safe alert. */ }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = windows.some((client) => client.visibilityState === 'visible');
    if (payload.type === 'call') {
      await self.registration.showNotification('i-tutor · Incoming call', {
        body: `${payload.from || 'Someone'} is calling you — tap to open i-tutor.`,
        icon: '/assets/icon-192.png', badge: '/icon.svg',
        tag: `itutor-call-${payload.call_id || 'live'}`,
        requireInteraction: true, silent: false,
        data: { view: 'messages', call: true }
      });
      // Wake open tabs immediately — the 5s sync cadence is too slow to ring.
      await Promise.all(windows.map((client) => client.postMessage({
        type: 'itutor-call-offer', room: payload.room, call_id: payload.call_id
      })));
      return;
    }
    await self.registration.showNotification('i-tutor · New message', {
      body: 'Open i-tutor to read your new message.',
      icon: '/assets/icon-192.png', badge: '/icon.svg', tag: 'itutor-messages',
      silent: payload.sound === false || visible,
      data: { view: 'messages' }
    });
  })());
});
