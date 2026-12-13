// Shows the notifications the booking system sends ("your turn is near"),
// and opens the visitor's booking page when one is tapped.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // A notification with no readable text still has to be shown.
  }

  event.waitUntil(
    self.registration.showNotification(message.title || 'دورك قرّب', {
      body: message.body || '',
      tag: message.tag,
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [300, 150, 300, 150, 300],
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((window) => window.url.split('#')[0].split('?')[0] === url);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
