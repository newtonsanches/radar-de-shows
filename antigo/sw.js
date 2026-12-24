// Endereço antigo do Radar de Shows: este service worker substitui o do app, apaga o cache,
// se desliga e leva as abas abertas para o endereço novo.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) {
      const u = new URL(c.url);
      c.navigate('https://radardeshows.web.app' + u.pathname + u.search + u.hash);
    }
  })());
});
