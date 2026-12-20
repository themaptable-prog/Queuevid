const prefix = 'queuevid:' + self.registration.scope + ':'
const cacheName = prefix + version
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    // Install a complete player before switching an existing offline installation.
    await cache.addAll(Object.keys(manifest).map(url => new Request(url, {cache:'reload'})))
    const page = await cache.match('./index.html')
    if (!page || !(await page.clone().text()).includes('queuevidModuleURL')) {
      throw new Error('Incomplete Queuevid site')
    }
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope) || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.pathname.endsWith('/')) url.pathname += 'index.html'
  const key = './' + url.href.slice(self.registration.scope.length).split('?')[0]
  if (!Object.hasOwn(manifest, key)) return
  url.search = ''
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.href)) || fetch(request)))
})
