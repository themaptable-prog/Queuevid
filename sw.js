const version = '74bf7929a4'
const assets = [
  "./app.webmanifest",
  "./assets/0.jpg",
  "./assets/1.jpg",
  "./assets/10.jpg",
  "./assets/2.jpg",
  "./assets/3.jpg",
  "./assets/4.jpg",
  "./assets/5.jpg",
  "./assets/6.jpg",
  "./assets/7.jpg",
  "./assets/8.jpg",
  "./assets/9.jpg",
  "./assets/Companion-Setup.txt",
  "./assets/cover.jpg",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-96.png",
  "./assets/inter-LICENSE.txt",
  "./assets/inter.woff2",
  "./assets/lucide-LICENSE.txt",
  "./assets/sample-0.webm",
  "./assets/sample-1.webm",
  "./assets/sample-2.webm",
  "./assets/sample-3.webm",
  "./assets/sample-4.webm",
  "./favicon.ico",
  "./index.html",
  "./js/MediaBunny-LICENSE.txt",
  "./js/analysis.js",
  "./js/app.js",
  "./js/audio.css",
  "./js/audio.js",
  "./js/background.js",
  "./js/bridge.js",
  "./js/codec-worker.js",
  "./js/codecs.js",
  "./js/export.css",
  "./js/export.js",
  "./js/frame-times.js",
  "./js/gestures.js",
  "./js/icons.js",
  "./js/indexer.js",
  "./js/library.css",
  "./js/library.js",
  "./js/listen.js",
  "./js/mediabunny.mjs",
  "./js/player.js",
  "./js/queue.js",
  "./js/samples.js",
  "./js/scene-worker.js",
  "./js/setup.js",
  "./js/storage.js",
  "./js/timeline.js",
  "./js/ui.js",
  "./js/waveform.js",
  "./style.css"
]
const prefix='queuevid:'+self.registration.scope+':'
const cacheName=prefix+version
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName)
    await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith(prefix)&&key!==cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET'||!req.url.startsWith(self.registration.scope)||req.headers.has('range'))return
  const url=new URL(req.url)
  if(url.pathname.startsWith('/api/'))return
  if(url.pathname.endsWith('/'))url.pathname+='index.html'
  if(req.mode==='navigate')url.search=''
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(url.href))||fetch(req)))
})
