/* Service worker del mando: recibe los avisos push y abre el mando al tocarlos. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Calendario familiar', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Calendario familiar', {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: '/shared/icon-192.png',
    badge: '/shared/badge-72.png',
    timestamp: d.ts || Date.now(),
    actions: Array.isArray(d.actions) ? d.actions.slice(0, 2) : undefined, // Android; el iPhone no enseña botones
    requireInteraction: d.kind === 'arrive' || undefined,
    data: { url: d.url || '/remote/', kind: d.kind || '', stop: d.stop || '' }
  }));
});

// Llegada a casa: tocar la notificación o «Parar el aviso» para el saludo de la pantalla
function stopGreeting(k) {
  return fetch('/api/greet/stop?k=' + encodeURIComponent(k), { method: 'POST', credentials: 'same-origin' }).catch(() => {});
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  if (data.kind === 'arrive' && data.stop) {
    e.waitUntil(stopGreeting(data.stop).then(() => self.registration.showNotification('🔕 Aviso parado', { body: 'Ya no suena en la pantalla', tag: 'arrive', icon: '/shared/icon-192.png', badge: '/shared/badge-72.png', silent: true })).then(() => setTimeout(() => self.registration.getNotifications({ tag: 'arrive' }).then(l => l.forEach(n => n.close())), 3000)));
    return;
  }
  const url = (e.notification.data && e.notification.data.url) || '/remote/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.includes('/remote/')) return c.focus();
    return self.clients.openWindow(url);
  }));
});
