/* İnternetsiz açılış için uygulama dosyalarını saklar. Herhangi bir dosya değişince SURUM artırılmalı. */
const SURUM = 'muhasebeci-4';
const DOSYALAR = ['./', 'index.html', 'style.css', 'mobile.css', 'store.js', 'detail.js', 'app.js', 'vendor/chart.umd.min.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(SURUM).then((c) => c.addAll(DOSYALAR.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('muhasebeci-') && k !== SURUM).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(SURUM).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
