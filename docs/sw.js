/* Offline shell for the Egyptian TV guide.
   Cache-first for the shell, network-first for page loads with a cached fallback. */
const CACHE = 'tvguide-v9';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './app.js',
  './app.css',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

// The page asks for this when the reader taps the update bar.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Page loads, scripts, styles, the Ramadan posters and the schedule feed go to the
// network first so a new build, a swapped poster or a fresh grid shows up immediately;
// the cache is the offline fallback. Icons stay cache-first.
const NETWORK_FIRST = /\.(js|css|webmanifest|json)$|\/ramadan\//;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  const networkFirst = req.mode === 'navigate' || NETWORK_FIRST.test(new URL(req.url).pathname);

  if (networkFirst) {
    event.respondWith(
      // cache: 'reload' so a freshly deployed build is picked up on the next open
      // instead of after the host's ten-minute asset cache expires.
      fetch(req, { cache: 'reload' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return res;
    }))
  );
});

// Reminders arrive here. Every push must show a notification: WebKit removes the
// subscription after three silent ones, so this handler always calls showNotification.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    // Tell any open page that a push arrived, so the app can confirm delivery while testing.
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) client.postMessage({ type: 'nowon-push', title: data.title, body: data.body });
    })
  );
  event.waitUntil(
    self.registration.showNotification(data.title || 'NowOn', {
      body: data.body || 'برنامج على القناة بعد شوية.',
      tag: data.tag || undefined,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      data: { url: data.url || './' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
