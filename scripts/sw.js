/* global self, caches, fetch, URL, Request */
const prefix = 'meallife-shell:' + self.registration.scope + ':'
const cacheName = prefix + '__CACHE_VERSION__'
const urls = ["__PRECACHE__"].map((path) => new URL(path, self.registration.scope).href)
const shell = urls[0]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  if (request.mode === 'navigate' && [new URL(self.registration.scope).pathname, new URL(shell).pathname].includes(new URL(request.url).pathname)) {
    event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(shell, { ignoreVary: true })) ?? fetch(request)))
  } else if (urls.includes(request.url)) {
    event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(request, { ignoreVary: true })) ?? fetch(request)))
  }
})
