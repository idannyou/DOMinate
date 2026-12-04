const prefix = 'dominate-shell-' + new URL(self.registration.scope).pathname + '-';
const cacheName = prefix + 'v7';
const assets = [
  './', './index.html', './manifest.webmanifest', './css/to_do.css', './css/font-awesome/fonts/fontawesome-webfont.woff2',
  './images/favicon.ico', './images/daybreak.svg', './images/icon-192.png', './images/icon-512.png', './images/apple-touch-icon.png',
  './images/fluent-emoji/coffee.gif', './images/fluent-emoji/confetti.gif', './images/fluent-emoji/rocket.gif', './images/stationery.gif',
  ...['app','backup','calendar','challenges','checklist','editors','effects','gestures','image-processing','media-storage','model','photo-timeline','pictures','settings','storage','task-actions','timezone','ui','zone-list'].map(name => './js/' + name + '.js')
];
// The whole new shell is cached before taking over, so a failed download keeps the old version.
// Planner data lives in localStorage and IndexedDB, which updates never touch.
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName)
    .then(cache => cache.addAll(assets.map(path => new Request(path,{cache:'reload'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) return cached;
    try { return await fetch(request); }
    catch (error) {
      if (request.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      throw error;
    }
  })());
});
// Only used when the browser lacks Web Locks. Keep one writer across tabs.
let writes = Promise.resolve();
self.addEventListener('message', event => {
  if (event.data !== 'planner-write' || !event.ports[0] || !event.source) return;
  const port = event.ports[0];
  const clientId = event.source.id;
  let release, finished = false;
  const done = new Promise(resolve => { release = () => { finished = true; resolve(); }; });
  port.onmessage = release;
  const serve = async () => {
    if (finished || !await self.clients.get(clientId)) { port.close(); return; }
    const check = setInterval(async () => { if (!await self.clients.get(clientId)) release(); },1500);
    try { port.postMessage('granted'); await done; }
    finally { clearInterval(check); port.close(); }
  };
  writes = writes.then(serve,serve);
  event.waitUntil(writes);
});
