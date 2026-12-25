/* تطبيق المحادثات: يستقبل الإشعارات حتى لو التطبيق مسكّر */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || 'رسالة جديدة', {
    body: d.body || '', tag: d.tag || 'chat', renotify: true, dir: 'rtl', lang: 'ar',
    icon: 'chat-icon-192.png', badge: 'chat-icon-192.png', vibrate: [200, 100, 200],
    data: {url: d.url || './chat.html'},
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './chat.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const w = all.find(c => c.url.includes('chat.html'));
    if (w) { await w.focus(); w.postMessage({open: url}); return; }
    await self.clients.openWindow(url);
  })());
});
