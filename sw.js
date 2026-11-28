/* Service worker: gör appen offline och sköter uppdateringar.
   VID NY VERSION: ändra VERSION nedan (och APP_VERSION i app.js). */
const VERSION = '1.0.0';
const CACHE = 'hembudget-' + VERSION;
const FILER = [
  './', './index.html', './app.js', './styles.css', './config.js', './manifest.webmanifest',
  './lib/qrcode.js', './lib/jsQR.js',
  './icons/ikon-192.png', './icons/ikon-512.png', './icons/ikon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILER.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // synk-anrop går direkt till nätet
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || fetch(req);
    return (await cache.match(req, { ignoreSearch: true })) || fetch(req);
  })());
});
