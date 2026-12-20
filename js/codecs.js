// Optional offline package. Both the loader and the WASM module must match the approved release.
const release='0.12.10'
const root='https://cdn.jsdelivr.net/npm/@ffmpeg/core@'+release+'/dist/umd/'
export const codecDownloads=['ffmpeg-core.js','ffmpeg-core.wasm'].map(name=>({name,url:root+name}))
const hashes={
  'ffmpeg-core.js':'b266ab5b952555881dd6310663986994a182acb2b7ff25cf10a25f7a37ac2b21',
  'ffmpeg-core.wasm':'9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7'
}
const cacheName='queuevid-codecs-'+release
const desktop = location.protocol === 'queuevid:'
export async function installed(){
  if (desktop) return true
  if(!window.caches)return false
  const cache=await caches.open(cacheName)
  return (await Promise.all(Object.keys(hashes).map(name=>cache.match(root+name)))).every(Boolean)
}
export async function installCodecs(files=[],signal){
  const cache=await caches.open(cacheName)
  for(const [name,expected] of Object.entries(hashes)){
    if ((await cache.match(root+name))) continue
    const file=Array.from(files).find(f=>f.name===name)
    if(files.length&&!file)throw Error('Select both ffmpeg-core.js and ffmpeg-core.wasm from the same release.')
    const response=file?new Response(file):await fetch(root+name,{signal,credentials:'omit'})
    if(!response.ok)throw Error('Codec download failed. Check the connection and retry.')
    const bytes=await response.arrayBuffer()
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
    if(actual!==expected)throw Error('Verification failed for '+name+'. Use @ffmpeg/core '+release+'.')
    signal?.throwIfAborted()
    await cache.put(root+name,new Response(bytes))
  }
}
export async function decode(item, signal, webm) {
  if (item.file.size > 512*1024*1024)throw Error('Use Debian FFmpeg for files over 512 MiB.')
  const cache = desktop ? null : await caches.open(cacheName)
  const [script,module] = await Promise.all(Object.keys(hashes).map(name =>
    desktop ? fetch('./codecs/' + name, {signal}) : cache.match(root+name)))
  if(!script||!module)throw Error('Install the browser codec pack first.')
  const [js,wasm]=await Promise.all([script.blob(),module.arrayBuffer()])
  signal.throwIfAborted()
  const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}))
  const worker=new Worker(new URL('./codec-worker.js',import.meta.url))
  try{
    const blob=await new Promise((resolve,reject)=>{
      const abort=()=>reject(new DOMException('Cancelled','AbortError'))
      signal.addEventListener('abort',abort,{once:true})
      worker.onmessage=({data})=>{
        signal.removeEventListener('abort',abort)
        if(data.error)reject(Error(data.error))
        else resolve(data.file)
      }
      worker.onerror=()=>reject(Error('Browser decoder stopped. Try Debian FFmpeg for this file.'))
      worker.postMessage({url,wasm,file:item.file,webm,track:item.track||0},[wasm])
    })
    return blob
  }finally{worker.terminate();URL.revokeObjectURL(url)}
}
