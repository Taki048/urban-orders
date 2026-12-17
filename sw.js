// Service worker: only shows notifications for managers (new lists and requests) and opens the app when one is tapped.
// It caches nothing, so the site still always loads fresh from GitHub Pages.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find(w => w.url.startsWith(self.registration.scope));
    if (c) { await c.focus(); return c.navigate ? c.navigate(url).catch(() => { }) : undefined }
    return self.clients.openWindow(url);
  })());
});
