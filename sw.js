/* Service worker: gör appen offline, sköter uppdateringar och visar push-notiser.
   VID NY VERSION: ändra VERSION nedan (och APP_VERSION i app.js). */
const VERSION = '4.0.0';
const CACHE = 'hembudget-' + VERSION;
const FILER = [
  './', './index.html', './app.js', './styles.css', './config.js', './manifest.webmanifest',
  './qrcode.js', './jsQR.js',
  './ikon-192.png', './ikon-512.png', './ikon-maskable-512.png',
  './apple-touch-icon.png', './favicon.png',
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

/* ---- Notiser: servern skickar bara ett id, texten finns i telefonens databas ---- */
function lasMeta(nyckel) {
  return new Promise(res => {
    const r = indexedDB.open('hembudget', 1);
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try { const g = r.result.transaction('meta').objectStore('meta').get(nyckel); g.onsuccess = () => res(g.result); g.onerror = () => res(null); }
      catch { res(null); }
    };
  });
}
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = {}; }
  e.waitUntil((async () => {
    let titel = 'Hembudget', text = 'Du har en påminnelse i Hembudget.';
    if (data.id === 'test') { titel = 'Hembudget'; text = 'Notiser fungerar! 🎉'; }
    else { const n = ((await lasMeta('notiser')) || []).find(x => x.id === data.id); if (n) { titel = n.titel; text = n.text; } }
    await self.registration.showNotification(titel, { body: text, icon: 'ikon-192.png', badge: 'ikon-192.png', tag: data.id || 'hembudget', data: { url: './#/utgifter' } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of lista) { if ('focus' in c) { await c.focus(); if ('navigate' in c) c.navigate(url).catch(() => {}); return; } }
    await self.clients.openWindow(url);
  })());
});
