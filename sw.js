// Service worker: funciona offline. Trocar VERSAO a cada publicação.
const VERSAO = 'radar-de-shows-0.3.0';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'js/app.js', 'js/recomendar.js', 'js/agenda.js', 'js/analise.js', 'js/ia.js', 'manifest.webmanifest', 'icones/icone.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Lista de shows: rede primeiro (dados frescos), cache se offline.
  if (url.pathname.endsWith('data/shows.json')) {
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(VERSAO).then((k) => k.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
