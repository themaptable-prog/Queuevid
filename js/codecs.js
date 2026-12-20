// The upstream UMD files are part of every distribution. Verification runs
// only on a compatibility request, leaving native playback on its fast path.
const desktop = location.protocol === 'queuevid:'
const folder = location.protocol === 'file:'
let local
function loadLocal() {
  if (!local) local = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = new URL('./local-decoder.js', import.meta.url)
    script.onload = () => { script.remove(); resolve(window.queuevidLocalDecoder) }
    script.onerror = () => { script.remove(); local = null; reject(Error('Reopen the complete extracted folder.')) }
    document.head.append(script)
  })
  return local
}
export function decoderWorker(name) {
  if (!folder) return new Worker(new URL('./' + name, import.meta.url))
  const script = new Blob([window.queuevidLocalDecoder[name]], {type:'text/javascript'})
  const workerURL = URL.createObjectURL(script)
  try { return new Worker(workerURL) }
  finally { URL.revokeObjectURL(workerURL) }
}
const files = [
  ['ffmpeg-core.js', 'ffmpeg-core-0.12.10.js', 'b266ab5b952555881dd6310663986994a182acb2b7ff25cf10a25f7a37ac2b21'],
  ['ffmpeg-core.wasm', 'ffmpeg-core-0.12.10.bin', '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7'],
]

// No dependency on Cache Storage access. Directly served local copies also work.
export async function installed() {
  return !!globalThis.crypto?.subtle && typeof Worker === 'function' &&
    (desktop || typeof DecompressionStream === 'function')
}

async function readVerified([raw, compressed, expected], signal) {
  const name = desktop ? raw : compressed
  const url = new URL('../codecs/' + name, import.meta.url)
  let bytes
  try {
    let response
    if (folder) {
      const assets = await loadLocal()
      signal?.throwIfAborted()
      const data = atob(assets[name])
      const bytes = new Uint8Array(data.length)
      for (let i=0; i<data.length; i++) bytes[i] = data.charCodeAt(i)
      response = new Response(bytes)
    } else response = await fetch(url, { signal })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const data = name.endsWith('.bin')
      ? new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
      : response
    bytes = await data.arrayBuffer()
  } catch (error) {
    signal?.throwIfAborted()
    throw Error('Cannot open the built-in decoder (' + name + '). Reopen the complete app or refresh the site online.')
  }
  signal?.throwIfAborted()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const actual = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('')
  if (actual !== expected) throw Error('The built-in decoder failed verification. Refresh the site or reinstall the complete app.')
  return bytes
}

// The caller owns the script URL and can transfer the WASM buffer to a worker.
export async function decoderAssets(signal) {
  signal?.throwIfAborted()
  if (!await installed()) throw Error('Open Queuevid in a recent browser over HTTPS or localhost, or use the desktop app.')
  const [js, wasm] = await Promise.all(files.map(file => readVerified(file, signal)))
  signal?.throwIfAborted()
  const url = folder ? 'data:text/javascript;base64,' + window.queuevidLocalDecoder[files[0][1]] : URL.createObjectURL(new Blob([js], { type: 'text/javascript' }))
  return { url, wasm }
}

// Explicit full-file conversion is independent of incremental playback.
export async function decode(item, signal, webm) {
  if (item.file.size > 512 * 1024 * 1024) throw Error('Use the Debian companion for full conversion over 512 MiB.')
  const { url, wasm } = await decoderAssets(signal)
  let worker
  let abort
  try {
    signal?.throwIfAborted()
    worker = decoderWorker('codec-worker.js')
    return await new Promise((resolve, reject) => {
      abort = () => reject(new DOMException('Cancelled', 'AbortError'))
      signal?.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data.file)
      worker.onerror = () => reject(Error('The built-in decoder stopped. Try another file or the Debian companion.'))
      worker.postMessage({ url, wasm, file: item.file, webm, track: item.track || 0 }, [wasm])
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    worker?.terminate()
    URL.revokeObjectURL(url)
  }
}

// file:// cannot fetch neighbouring assets. The optional local script also
// carries the five demo files for machines without a working media element.
export async function localSample(index,signal) {
  const name = 'sample-' + index + '.webm'
  if (!folder) return (await fetch(new URL('../assets/' + name,import.meta.url),{signal})).blob()
  const data = atob((await loadLocal())[name])
  return new File([Uint8Array.from(data, c => c.charCodeAt(0))], name, {type:'video/webm'})
}
