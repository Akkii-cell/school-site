// 閉じていても届く通知を表示する
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json().data || {}; } catch (_) {}
  // アイコンのバッジ：閉じている間に届いた分を、数に足す（画面を開くと、正しい数に直る）
  const badge = (async () => {
    try {
      if (!('setAppBadge' in self.navigator)) return;
      const c = await caches.open('badge'), r = await c.match('count'), n = r ? parseInt(await r.text(), 10) : 0;
      if (n < 0) return;
      await c.put('count', new Response(String(n + 1)));
      await self.navigator.setAppBadge(n + 1);
    } catch (_) {}
  })();
  e.waitUntil(Promise.all([badge, self.registration.showNotification(d.title || '共有サイト', {
    body: d.body || '新しいお知らせがあります', icon: 'icon-192.png', data: { postId: /^[A-Za-z0-9_-]{1,40}$/.test(String(d.postId || '')) ? String(d.postId) : '' }
  })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.postId;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) { await open.focus(); if (id) open.postMessage({ postId: id }); return; }
    await self.clients.openWindow(self.registration.scope + (id ? '#post=' + encodeURIComponent(id) : ''));
  })());
});
