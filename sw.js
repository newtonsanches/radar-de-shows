// Service worker: funciona offline. Trocar VERSAO a cada publicação.
const VERSAO = 'radar-de-shows-1.4.0';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'js/app.js', 'js/recomendar.js', 'js/agenda.js', 'js/analise.js', 'js/ia.js', 'js/nuvem.js', 'js/spotify.js', 'js/sugestoes.js', 'js/comum/busca.js', 'js/comum/ia.js', 'data/municipios.json', 'manifest.webmanifest', 'icones/icone.svg', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png', 'icones/icone-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/__/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/oauth/')) return;
  // Dados que mudam a cada varredura: rede primeiro (dados frescos), cache se offline.
  if (/data\/(shows|relatorio-varredura|fontes)\.json$/.test(url.pathname)) {
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(VERSAO).then((k) => k.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});

// Avisos no celular (Fase 2b): a rotina de avisos manda {titulo, corpo, url, tag}.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: 'Radar de Shows', corpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Radar de Shows', {
    body: d.corpo || '', tag: d.tag, data: { url: d.url || './' }, icon: 'icones/icone.svg', badge: 'icones/icone.svg'
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || './';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const aberto = cs.find((c) => c.url.startsWith(self.registration.scope));
    if (aberto) { aberto.focus(); return aberto.navigate(url).catch(() => {}); }
    return clients.openWindow(url);
  }));
});
