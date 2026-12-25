// sw.js of a build made with --remove-worker: takes the offline copy off every browser that has one.
const PREFIX = `bias-roulette ${new URL('./', self.location.href).pathname} `;

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX)) await caches.delete(name);
    await self.registration.unregister();
  })());
});
