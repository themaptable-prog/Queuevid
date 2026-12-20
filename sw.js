const version = 'c612fdb2ca0f'
const manifest = {
  "./index.html": "kow6CX+Qsxwp8Zh/Uo1HJNuawRO26I/uhRIX/3D+vxE=",
  "./favicon.ico": "ZEzkw4JGxHyXg7lX09dQmWK1hNPSy1XY7jhffiehG1o=",
  "./app.webmanifest": "JLNOl8OyE/M5CiFnNMAw1ItwdqlCpAvhEJIQVBO0gcc=",
  "./js/scene-worker.js": "fhOpwgEFAWAJm43O5nD6PLUiXO69Nb+hYZI5q7dQHx8=",
  "./js/codec-worker.js": "JkVbhH/2bTxAFbkcsUxmjTc/VWCxOJyTexhlGa89x8A=",
  "./js/mediabunny.mjs": "43kr21j26o3j10ows4AFdmGnYhRHpU3yEJCgs8jajYs=",
  "./js/MediaBunny-LICENSE.txt": "xzCLhgdwNZVk5D/Pe5Dbx9qFk3NTC4DgCaH0QBLdxTc=",
  "./assets/0.jpg": "G89kSI73xw0wiXbCyzlBD6hGV7icxdPsqeqqJbeZJOI=",
  "./assets/1.jpg": "AaBzSX5jU5wEckWNzd1Lo0lbIxag4AxbMn8SpDuK89U=",
  "./assets/10.jpg": "7Nsz2Q0WpuBfrbkp1+Rl6bUq9qBRfRBE8E0r/Y05oCQ=",
  "./assets/2.jpg": "/DeWqF/TXHZ7/FxsHQ8SZQXURPk+N6xh3/99hlJ3gmo=",
  "./assets/3.jpg": "3tH2V7Nj3L8gJ0gzZUY72i74SBSKkXHMiuHIFbDJuO8=",
  "./assets/4.jpg": "0pvQFKDFlffZdQkK4NvA2KufUJcXLGg7GpK3hw/O1sg=",
  "./assets/5.jpg": "KFKG5SaDa6IzCaqwjjc0FL68SIQGBnEsPspWkNLIs+M=",
  "./assets/6.jpg": "RMyu4V5Yle86Su23x3JzJWJm8En/Owd5hlVrW/VfeME=",
  "./assets/7.jpg": "lkcnj1KkGvF8xOarVulwtT753Uk6/v5OKJyxoreAFdY=",
  "./assets/8.jpg": "bPwIQH26EcnRCpj7E0CPN9rseK1//pwSActMYc2MH0A=",
  "./assets/9.jpg": "HpMb+LjQ1FmdRY4cMepnfQzTD+aDoggdEntHFIcG0Uw=",
  "./assets/Companion-Setup.txt": "oHqVayGHl38WjCcSO8SDc8iaYAhmR2byl5RrJRDMzq0=",
  "./assets/cover.jpg": "6imzsChsrg3SmCSlRIHPfROGUGlABxVjCcDU7W0mwOc=",
  "./assets/icon-180.png": "WZYtKOwY2UpOmQzJfKolgU/xSyxXUzow97XyVVRqGGE=",
  "./assets/icon-192.png": "vjgg5VTGACsBdQ6mtnBfWfnlmjphlif5/4mUDpl2ezA=",
  "./assets/icon-512.png": "GaCtO8Xr088XpyvPUBbxTdlhweyR20c2o94X3nCEWgA=",
  "./assets/icon-96.png": "uNoAVQAhd0oMnUq4JQ7FwvLvEf22GfK/07wqSUMVrj8=",
  "./assets/inter-LICENSE.txt": "GKq/GQhIcl4ldu77XCm6BqrBAp0CEyJSp/MS6sLlDPM=",
  "./assets/inter.woff2": "8FLuRMNyjf0jq6ikVnFQvDFNI5AwJvu2rQiUIsLfVq8=",
  "./assets/lucide-LICENSE.txt": "HnKQs1KAoEhme78OurrBx/1Sp1MA6LKUasFlcVmX8rw=",
  "./assets/sample-0.webm": "Zv3cxyeXKRhbrEaK0KcQlzGwHy38upTME5AftB64eQk=",
  "./assets/sample-1.webm": "KP9hTtj+/d/p2XZE17pyQ5v2m8JEooAL09zclI8SoLY=",
  "./assets/sample-2.webm": "kSWJuw6Qjrd0cSOm3sWCWeYGiMAv5X0VXusWYgibefE=",
  "./assets/sample-3.webm": "/lVi5zTR0aGMCh43pd3ubKiWqd2dqoZvBxkRt8dez88=",
  "./assets/sample-4.webm": "scQPZg9xPfmTvLifZRYtTOXMYzFgz2aJZthZMT+4rI4="
}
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
