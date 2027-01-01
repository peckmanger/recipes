// Keeps the app available offline. "npm run stamp" fills in VERSION and FILES; a changed version
// makes phones fetch the new files. Other projects on this address have their own caches, so only
// caches with this prefix are ever touched.
const PREFIX = 'peckmanger-recipe-book-';
const VERSION = 'fe312952264d';
const FILES = ["./","app.css","manifest.webmanifest","js/app.js","js/editor.js","js/export.js","js/format.js","js/grabber.js","js/import.js","js/parts.js","js/recipe.js","js/schedule.js","js/store.js","js/ui.js","fonts/barlow-400.woff2","fonts/barlow-500.woff2","fonts/barlow-600.woff2","fonts/barlow-semi-condensed-500.woff2","fonts/barlow-semi-condensed-600.woff2","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","icons/icon.svg"];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(PREFIX + VERSION);
    await cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== PREFIX + VERSION) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(PREFIX + VERSION);
    const request = event.request.mode === 'navigate' ? './' : event.request;
    return (await cache.match(request, { ignoreSearch: true })) || fetch(event.request);
  })());
});
