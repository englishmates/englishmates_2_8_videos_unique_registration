importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCFuF2PBq09cKOHBuoLDoypEgrI1gSmm4c",
  authDomain: "englishmates-ratangarh-933f1.firebaseapp.com",
  projectId: "englishmates-ratangarh-933f1",
  storageBucket: "englishmates-ratangarh-933f1.firebasestorage.app",
  messagingSenderId: "501474121790",
  appId: "1:501474121790:web:5097a43a6be4e7bc07996f6"
});

const messaging = firebase.messaging();
const SHELL_CACHE = 'englishmates-pwa-shell-v2';
const SHELL_FILES = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/assets/app-icon.svg',
  '/assets/app-icon-192.png',
  '/assets/app-icon-512.png',
  '/assets/app-icon-maskable-512.png',
  '/assets/apple-touch-icon.png',
  '/assets/englishmates-logo.jpg',
  '/assets/site-config.js',
  '/assets/lms.js',
  '/assets/ui-feedback.js',
  '/courses.html',
  '/calling-community.html',
  '/community-profile.html'
];
const OFFLINE_NAVIGATION_CACHE = new Set(['/', '/index.html', '/courses.html', '/calling-community.html', '/community-profile.html']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_FILES.map(async path => {
      try { await cache.add(new Request(new URL(path, self.location.origin), { cache: 'reload' })); }
      catch (_) { /* A failed optional precache must not block the app install. */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('englishmates-pwa-shell-') && key !== SHELL_CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isCacheableStaticAsset(request, url) {
  if (url.origin !== self.location.origin || request.method !== 'GET' || request.headers.has('range')) return false;
  if (url.pathname.startsWith('/.netlify/functions/') || url.pathname === '/firebase-messaging-sw.js') return false;
  return ['style', 'script', 'image', 'font'].includes(request.destination);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/.netlify/functions/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && OFFLINE_NAVIGATION_CACHE.has(url.pathname)) {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(new URL(url.pathname, self.location.origin), response.clone());
        }
        return response;
      } catch (_) {
        const cached = OFFLINE_NAVIGATION_CACHE.has(url.pathname)
          ? await caches.match(new URL(url.pathname, self.location.origin))
          : null;
        return cached || await caches.match('/offline.html');
      }
    })());
    return;
  }

  if (!isCacheableStaticAsset(request, url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    } catch (_) {
      const cached = await cache.match(request);
      if (cached) return cached;
      return Response.error();
    }
  })());
});

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || "New Englishmates Admission";
  const icon = '/assets/app-icon-192.png';
  const options = {
    body: payload.notification?.body || payload.data?.body || "A student has registered on Englishmates.",
    icon,
    badge: icon,
    data: { url: payload.data?.url || '/' }
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.matchAll({type:'window', includeUncontrolled:true}).then((clientList)=>{
    const raw = event.notification.data?.url || '/';
    let destination = new URL('/', self.location.origin);
    try {
      const candidate = new URL(raw, self.location.origin);
      if (candidate.origin === self.location.origin) destination = candidate;
    } catch (_) {}
    for (const client of clientList) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        if ('navigate' in client) client.navigate(destination.href);
        return client.focus();
      }
    }
    if (clients.openWindow) return clients.openWindow(destination.href);
  }));
});
