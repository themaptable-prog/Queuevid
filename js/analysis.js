import { folderThumbs } from './bridge.js'
import { frameTimes } from './frame-times.js'
import { difference } from './scene-worker.js'
import { waveform } from './waveform.js'

export { frameTimes }

const scope = new URL('../', import.meta.url).pathname
let cache
let deferUntil = 0
const workers = new Set()

// Let the main decoder and audio output catch up after a launch or seek.
export function prioritizePlayback(milliseconds = 250) {
  deferUntil = performance.now() + milliseconds
  for (const worker of workers) worker.postMessage({ pause: milliseconds })
}
async function yieldToPlayback(signal) {
  while (deferUntil > performance.now()) {
    signal?.throwIfAborted()
    await new Promise((resolve) => setTimeout(resolve, deferUntil - performance.now()))
  }
}
function openCache() {
  return (cache ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open('queuevid-analysis:' + scope, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('results')
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close()
          cache = null
        }
        resolve(request.result)
      }
      request.onerror = request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  }))
}

async function cachedResult(key, result) {
  const db = await openCache()
  if (!db) return
  try {
    const store = db.transaction('results', result ? 'readwrite' : 'readonly').objectStore('results')
    if (result) {
      store.put(result, key)
      return
    }
    return await new Promise((resolve) => {
      const request = store.get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve()
    })
  } catch {
    // Cache storage is optional in private browsing and on low-space devices.
  }
}

function cacheKey(item, mode) {
  const { file } = item
  return [
    1,
    mode,
    String(item.id),
    item.name || file?.name || '',
    item.modified ?? file?.lastModified ?? 0,
    item.size ?? file?.size ?? 0,
  ]
}

export function readAnalysis(item, mode = 'thumbs') {
  return cachedResult(cacheKey(item, mode))
}

function waitMedia(video, event, signal, trigger) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => done(Error('Timed out preparing a preview')), 15000)
    const onAbort = () => done(signal.reason)
    const onError = () => done(Error(video.error?.message || 'This file could not be decoded'))
    const ready = () => done()
    function done(error) {
      clearTimeout(timeout)
      video.removeEventListener(event, ready)
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    video.addEventListener(event, ready)
    video.addEventListener('error', onError)
    try {
      trigger()
    } catch (error) {
      done(error)
    }
  })
}

async function withMedia(file, signal, job) {
  signal?.throwIfAborted()
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  const url = file.queuevidURL || URL.createObjectURL(file)
  try {
    await waitMedia(video, 'loadeddata', signal, () => {
      video.src = url
    })
    if (video.duration === Infinity) {
      // MediaRecorder files can omit duration metadata. Seek to the end once.
      await waitMedia(video, 'seeked', signal, () => {
        video.currentTime = Number.MAX_SAFE_INTEGER
      })
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) throw Error('Unknown media duration')
    return await job(video)
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}

async function seek(video, time, signal) {
  signal?.throwIfAborted()
  const target = Math.max(0, Math.min(time, video.duration - 0.0005))
  if (Math.abs(video.currentTime - target) < 0.00001 && !video.seeking) return
  await waitMedia(video, 'seeked', signal, () => {
    video.currentTime = target
  })
}

function thumbnailer(video, maxWidth, maxHeight) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, maxWidth / video.videoWidth, maxHeight / video.videoHeight)
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d', { alpha: false })
  return () => {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.75)
  }
}

export function preview(item, time, signal) {
  return withMedia(item.file, signal, async (video) => {
    if (!video.videoWidth) return ''
    await seek(video, time, signal)
    return thumbnailer(video, 360, 216)()
  })
}

async function contactSheet(video, signal, emit) {
  const thumbs = []
  const capture = thumbnailer(video, 184, 112)
  let lastUpdate = 0
  for (let time = 0; time < video.duration; time += 15) {
    await yieldToPlayback(signal)
    await seek(video, time, signal)
    thumbs.push({ time, url: capture() })
    if (time + 15 < video.duration && (!time || performance.now() - lastUpdate > 180)) {
      emit({ thumbs: thumbs.slice(), progress: time / video.duration })
      lastUpdate = performance.now()
    }
  }
  emit({ thumbs, progress: 1 })
}

function typicalFrameDuration(times) {
  const intervals = []
  for (let i = 1; i < Math.min(times.length, 151); i++) intervals.push(times[i] - times[i - 1])
  intervals.sort((a, b) => a - b)
  return intervals[Math.floor(intervals.length / 2)]
}

function estimateFrameDuration(video, signal) {
  if (!video.requestVideoFrameCallback) return
  signal?.throwIfAborted()
  return new Promise((resolve) => {
    let id
    const times = []
    const timeout = setTimeout(finish, 600)
    function finish() {
      video.pause()
      video.cancelVideoFrameCallback(id)
      clearTimeout(timeout)
      signal?.removeEventListener('abort', finish)
      resolve(typicalFrameDuration(times))
    }
    function sample(now, info) {
      times.push(info.mediaTime)
      if (times.length >= 7) return finish()
      id = video.requestVideoFrameCallback(sample)
    }
    signal?.addEventListener('abort', finish, { once: true })
    id = video.requestVideoFrameCallback(sample)
    video.play().catch(finish)
  })
}

async function scanEveryFrame(file, duration, signal, update) {
  signal?.throwIfAborted()
  let worker
  try {
    worker = new Worker(new URL('./scene-worker.js', import.meta.url), { type: 'module' })
  } catch {
    return
  }
  return new Promise((resolve, reject) => {
    let timer
    const abort = () => done(null, signal.reason)
    function done(cuts, error) {
      clearTimeout(timer)
      workers.delete(worker)
      worker.terminate()
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(cuts)
    }
    function watch() {
      clearTimeout(timer)
      timer = setTimeout(() => done(), 15000)
    }
    worker.onerror = () => done()
    worker.onmessage = ({ data }) => {
      if (data.failed || data.progress === 1) return done(data.cuts)
      watch()
      update(data.cuts, data.progress)
    }
    signal?.addEventListener('abort', abort, { once: true })
    watch()
    workers.add(worker)
    worker.postMessage({ file, duration })
  })
}

function atOrBefore(times, time) {
  let low = 0,
    high = times.length
  while (high > low + 1) {
    const mid = (low + high) >>> 1
    if (times[mid] > time) high = mid
    else low = mid
  }
  return low
}

async function scanScenes(video, times, signal, update) {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 18
  const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
  // Search the sample index where possible, or milliseconds for other containers.
  async function sample(index) {
    const time = times.length ? times[index] : index / 1000
    await yieldToPlayback(signal)
    await seek(video, time + (times.length ? 0.0005 : 0), signal)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    return { index, time, pixels: context.getImageData(0, 0, canvas.width, canvas.height).data }
  }
  // Locate the discontinuity, then check adjacent frames to reject slow fades and pans.
  async function refine(left, right) {
    while (right.index > left.index + 1) {
      const center = await sample(Math.floor((left.index + right.index) / 2))
      if (difference(left.pixels, center.pixels) < difference(center.pixels, right.pixels)) left = center
      else right = center
    }
    if (difference(left.pixels, right.pixels) > 0.1) return right.time
  }

  const cuts = []
  const duration = video.duration
  const samples = Math.min(1536, Math.ceil(duration * 3))
  let previous = await sample(0)
  let lastUpdate = performance.now()
  for (let i = 1; i <= samples; i++) {
    const time = Math.min((duration * i) / samples, duration - 0.001)
    const index = times.length ? atOrBefore(times, time) : Math.round(time * 1000)
    if (previous.index >= index) continue
    const next = await sample(index)
    if (difference(previous.pixels, next.pixels) > 0.14) {
      const cut = await refine(previous, next)
      if (cut && cut - (cuts.at(-1) ?? -1) > 0.15) cuts.push(cut)
    }
    previous = next
    if (performance.now() - lastUpdate > 350) {
      update(cuts.slice(), time / duration)
      lastUpdate = performance.now()
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }
  return cuts
}

async function details(video, file, signal, emit) {
  const audioWeight = video.videoWidth ? 0.3 : 1
  const peaks = await waveform(file, video.duration, signal, (peaks, progress) => {
    emit({ peaks, progress: progress * audioWeight })
  })
  emit({ peaks, progress: audioWeight })
  if (!video.videoWidth) return
  if (video.duration < 180) {
    const capture = thumbnailer(video, 200, 120)
    const film = []
    for (let i = 0; i < 12; i++) {
      await yieldToPlayback(signal)
      const time = (i * video.duration) / 12
      await seek(video, time, signal)
      film.push({ time, url: capture() })
    }
    emit({ film })
  }
  const times = await frameTimes(file, signal)
  const frameDuration = typicalFrameDuration(times) || (await estimateFrameDuration(video, signal))
  if (frameDuration) emit({ frameDuration })
  const update = (cuts, progress) => {
    emit({ cuts, progress: audioWeight + (1 - audioWeight) * progress })
  }
  // Bound the total decode work. For longer or higher-resolution recordings,
  // compare a sparser set of samples and refine likely cuts to adjacent frames.
  const pixels = video.videoWidth * video.videoHeight * times.length
  let cuts
  if (
    times.length &&
    times.length <= 10000 &&
    pixels < 4e9 &&
    window.VideoDecoder &&
    window.OffscreenCanvas
  ) {
    cuts = await scanEveryFrame(file, video.duration, signal, update)
  }
  cuts ??= await scanScenes(video, times, signal, update)
  emit({ cuts, progress: 1 })
}

export async function analyze(item, { signal, onUpdate, mode = 'thumbs' } = {}) {
  signal?.throwIfAborted()
  const file = item.file
  const saved = await readAnalysis(item, mode)
  signal?.throwIfAborted()
  if (saved) {
    onUpdate?.(saved)
    return saved
  }

  await yieldToPlayback(signal)
  const result = {}
  function emit(patch) {
    signal?.throwIfAborted()
    Object.assign(result, patch)
    onUpdate?.(patch)
  }
  if (!file && item.linkedPath && mode === 'thumbs') {
    await folderThumbs(item, signal, emit)
    await cachedResult(cacheKey(item, mode), result)
    return result
  }
  await withMedia(file, signal, async (video) => {
    emit({ duration: video.duration, progress: 0 })
    if (!video.videoWidth) emit({ thumbs: [] })
    if (mode === 'detail' || !video.videoWidth) await details(video, file, signal, emit)
    else await contactSheet(video, signal, emit)
  })
  signal?.throwIfAborted()
  await cachedResult(cacheKey(item, mode), result)
  if (result.thumbs?.length === 0) {
    await cachedResult(cacheKey(item, mode === 'detail' ? 'thumbs' : 'detail'), result)
  }
  return result
}

export async function writeAnalysis(item,mode,result) {
  const db=await openCache()
  if(!db)throw Error('Storage unavailable for the imported analysis.')
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('results','readwrite')
    tx.objectStore('results').put(result,cacheKey(item,mode))
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error || Error('Analysis import interrupted.'))
  })
}
