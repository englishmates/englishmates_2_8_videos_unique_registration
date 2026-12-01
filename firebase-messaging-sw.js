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

const PWA_CACHE = 'englishmates-pwa-shell-v1';
const OFFLINE_URL = new URL('offline.html', self.registration.scope).toString();

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PWA_CACHE).then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('englishmates-pwa-') && key !== PWA_CACHE)
        .map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

// Keep authenticated pages and API requests network-only. Only show a safe
// offline screen when a page navigation cannot reach the network.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  event.respondWith(fetch(request).catch(async () => {
    const cached = await caches.match(OFFLINE_URL);
    return cached || new Response('You are offline. Please reconnect and try again.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }));
});

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || "New Englishmates Admission";
  const options = {
    body: payload.notification?.body || payload.data?.body || "A student has registered on Englishmates.",
    icon: new URL('assets/pwa-icon.svg', self.registration.scope).toString(),
    badge: new URL('assets/pwa-icon.svg', self.registration.scope).toString(),
    data: { url: self.registration.scope }
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.matchAll({type:'window', includeUncontrolled:true}).then((clientList)=>{
    for (const client of clientList) {
      if ('focus' in client) return client.focus();
    }
    if (clients.openWindow) return clients.openWindow(event.notification.data?.url || self.registration.scope);
  }));
});
