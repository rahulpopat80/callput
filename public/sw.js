/* Service Worker for Rahul's Call-Put Module — Background Web Push Alerts */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: "Rahul's Call-Put Module",
    body: 'New live trading update available.',
    tag: `rcpm-${Date.now()}`,
    url: '/tips',
    icon: '/logo.jpg',
    badge: '/logo.jpg',
    data: {},
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || '/logo.jpg',
    badge: payload.badge || '/logo.jpg',
    tag: payload.tag || `rcpm-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200, 100, 300],
    timestamp: payload.timestamp || Date.now(),
    data: {
      url: payload.url || '/tips',
      ...(payload.data || {}),
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/tips';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (targetUrl && targetUrl !== '/' && 'navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

/* Automatically re-subscribe when Chrome/Safari rotates a device push endpoint */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const oldEndpoint = event.oldSubscription && event.oldSubscription.endpoint;
        if (!oldEndpoint) return;
        const cfgRes = await fetch('/api/push/config');
        if (!cfgRes.ok) return;
        const cfg = await cfgRes.json();
        if (!cfg || !cfg.publicKey) return;

        const base64 = cfg.publicKey
          .padEnd(cfg.publicKey.length + ((4 - (cfg.publicKey.length % 4)) % 4), '=')
          .replace(/-/g, '+')
          .replace(/_/g, '/');
        const raw = atob(base64);
        const appServerKey = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) appServerKey[i] = raw.charCodeAt(i);

        const nextSub =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          }));
        if (!nextSub) return;

        const json = nextSub.toJSON();
        await fetch('/api/push/resubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            oldEndpoint,
            subscription: {
              endpoint: nextSub.endpoint,
              expirationTime: nextSub.expirationTime,
              keys: {
                p256dh: (json.keys && json.keys.p256dh) || '',
                auth: (json.keys && json.keys.auth) || '',
              },
            },
          }),
        });
      } catch {
        // retry on next app open via syncExistingPushSubscription
      }
    })()
  );
});
