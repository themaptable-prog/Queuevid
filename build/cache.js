const prefix = 'queuevid:' + self.registration.scope + ':'
const cacheName = prefix + version
// Reuse verified offline assets on upgrades, especially the built-in decoder.
// Populate a separate cache so a failed or incomplete deployment cannot
// replace the working player. User media lives outside these app caches.
async function installPlayer() {
  const keys = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName)
  const previous = keys.length ? await caches.open(keys.at(-1)) : null
  const cache = await caches.open(cacheName)
  const missing = []
  try {
    for (const [path,hash] of Object.entries(manifest)) {
      if (previous) {
        const response = await previous.match(path)
        if (response?.ok) {
          const bytes = await response.clone().arrayBuffer()
          const digest = await crypto.subtle.digest('SHA-256',bytes)
          if (btoa(String.fromCharCode(...new Uint8Array(digest))) === hash) {
            await cache.put(path,response)
            continue
          }
        }
      }
      missing.push(new Request(path,{cache:'reload', mode:'same-origin', redirect:'error', integrity:'sha256-' + hash}))
    }
    if (missing.length) await cache.addAll(missing)
  } catch (error) {
    await caches.delete(cacheName)
    throw error
  }
  await self.skipWaiting()
}
self.addEventListener('install', event => event.waitUntil(installPlayer()))
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('message', event => {
  if (event.data === 'queuevid-version') event.ports[0]?.postMessage({ version, release })
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope) || request.headers.has('range')) return
  const url = new URL(request.url)
  url.hash = ''
  if (url.pathname.endsWith('/')) url.pathname += 'index.html'
  const key = './' + url.href.slice(self.registration.scope.length).split('?')[0]
  if (!Object.hasOwn(manifest, key)) return
  url.search = ''
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.href)) || fetch(request)))
})
