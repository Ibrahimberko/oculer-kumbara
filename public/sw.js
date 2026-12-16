/* Öcüler Kumbara — Service Worker for Web Push Notifications (Android & iOS PWA) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: '👻 Öcüler Kumbara',
    body: 'Yeni bir doğum günü kutlama hatırlatması var!',
    url: '/',
    tag: 'oculer-celebration',
    icon: '/icon-192.png',
    badge: '/badge-ghost-96.png'
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch (_) {
      try {
        payload.body = event.data.text() || payload.body;
      } catch (_) {}
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || '/icon-192.png',
    badge: payload.badge || '/badge-ghost-96.png',
    tag: payload.tag || 'oculer-celebration',
    renotify: true,
    vibrate: [120, 60, 120],
    data: {
      url: payload.url || '/'
    }
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (targetUrl && 'navigate' in client && !client.url.endsWith(targetUrl)) {
            return client.navigate(targetUrl).catch(() => client);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
