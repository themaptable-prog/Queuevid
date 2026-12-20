// One worker owns one immutable source. Read only requested ranges from the
// browser File. The output filesystem holds at most a short playback interval.
const inputPath = '/source/media'
const outputPath = '/part.webm'
let core, video, audio, duration, lastError

function run(command, args) {
  core.reset()
  lastError = ''
  const status = core[command](...args)
  // The bundled ffprobe can return -1 on success. Validate its JSON below.
  if (status !== 0 && !(command === 'ffprobe' && status === -1)) {
    throw Error(lastError || 'Cannot read this media stream.')
  }
}

// WORKERFS needs synchronous slice reads. This runs only inside the dedicated
// worker. Keep a few nearby ranges for seeks and never stage the full source.
function localRanges(file) {
  const url = new URL(file.queuevidURL)
  if (url.origin !== self.location.origin || !/^127(?:\.\d{1,3}){3}$/.test(url.hostname) ||
      !/^\/api\/local\/stream\/[\w-]{32}$/.test(url.pathname) || url.search || url.hash)
    throw Error('Reopen the selected local recording.')
  const size = file.size
  const step = 512 * 1024
  const cache = new Map()
  function block(first) {
    if (cache.has(first)) return cache.get(first)
    const last = Math.min(first + step, size) - 1
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url.href, false)
    xhr.setRequestHeader('Range', 'bytes=' + first + '-' + last)
    xhr.responseType = 'arraybuffer'
    xhr.send()
    const range = 'bytes ' + first + '-' + last + '/' + size
    if (xhr.status !== 206 || xhr.getResponseHeader('Content-Range') !== range ||
        xhr.response?.byteLength !== last - first + 1) throw Error('Reopen the selected local recording.')
    const blob = new Blob([xhr.response])
    if (cache.size >= 8) cache.delete(cache.keys().next().value)
    cache.set(first, blob)
    return blob
  }
  return {
    size,
    slice(start, end) {
      const pieces = []
      for (let i = Math.floor(start/step)*step; i < Math.min(end, size); i += step)
        pieces.push(block(i).slice(Math.max(0, start - i), Math.min(step, end - i)))
      return pieces.length === 1 ? pieces[0] : new Blob(pieces)
    }
  }
}

async function open({url, wasm, file, track}) {
  if (core) throw Error('This worker already has an open file.')
  importScripts(url)
  const config = wasm instanceof WebAssembly.Module ? {
    instantiateWasm(imports, ready) {
      const instance = new WebAssembly.Instance(wasm,imports)
      ready(instance,wasm)
      return instance.exports
    }
  } : {wasmBinary:wasm}
  core = await createFFmpegCore(config)
  core.setLogger(({type, message}) => {
    if (type === 'stderr' && message && !message.startsWith('Aborted(')) lastError = message
  })
  const fs = core.FS
  fs.mkdir('/source')
  const data = file.queuevidURL ? localRanges(file) : file
  fs.mount(fs.filesystems.WORKERFS, {blobs: [{name: 'media', data}]}, '/source')
  run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-show_entries',
    'format=duration:stream=index,duration,codec_type,width,height,avg_frame_rate,sample_aspect_ratio:stream_disposition=attached_pic:stream_side_data=rotation',
    '-of', 'json', '-o', '/info.json', inputPath])
  let details
  try {
    details = JSON.parse(fs.readFile('/info.json', {encoding:'utf8'}))
  } catch {
    throw Error(lastError || 'Cannot inspect this media file.')
  }
  fs.unlink('/info.json')
  const streams = details.streams || []
  video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const tracks = streams.filter(s => s.codec_type === 'audio')
  audio = tracks[track] || tracks[0]
  if (!video && !audio) throw Error(lastError || 'No usable audio or video stream.')
  duration = Number(details.format?.duration) || Math.max(Number(video?.duration) || 0, Number(audio?.duration) || 0)
  if (!Number.isFinite(duration) || duration <= 0) throw Error('This file has no seekable duration.')
  self.postMessage({type:'ready', duration, video:!!video, audio:!!audio,
    width:video?.width || 0, height:video?.height || 0})
}

function segment({start, end, id}) {
  if (!duration || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
      start >= duration || end - start > 30) throw Error('Invalid playback range.')
  // Start the decoder slightly early, then discard that interval. In
  // particular WMA can otherwise insert brief silences at every new segment.
  const preroll = Math.min(start, 0.25)
  const args = ['-v', 'error', '-protocol_whitelist', 'file', '-threads', '1',
    '-ss', (start - preroll).toFixed(6), '-i', inputPath,
    '-ss', preroll.toFixed(6), '-t', (end - start).toFixed(6),
    '-map_metadata', '-1', '-map_chapters', '-1', '-sn', '-dn']
  if (video) {
    const [n, d] = (video.avg_frame_rate || '').split('/').map(Number)
    const fps = n > 0 && d > 0 ? Math.min(24, Math.ceil(n / d)) : 24
    const scale = "scale=w='min(iw,768)':h='min(ih,432)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear"
    args.push('-map', '0:' + video.index, '-vf', 'fps=' + fps + ':start_time=0,' + scale,
      '-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '14',
      '-lag-in-frames', '0', '-b:v', '1200k', '-g', String(fps * 2), '-threads:v', '1')
  }
  // Short, low-complexity Opus frames avoid a stereo encoder crash in this wasm build.
  if (audio) args.push('-map', '0:' + audio.index, '-af', 'aresample=48000:async=1:first_pts=0',
    '-c:a', 'libopus', '-frame_duration', '10', '-compression_level', '0',
    '-ac', '2', '-ar', '48000', '-b:a', '112k', '-threads:a', '1')
  try {
    run('exec', [...args, '-f', 'webm', outputPath])
    const bytes = core.FS.readFile(outputPath).buffer
    self.postMessage({type:'segment', start, end, id, bytes}, [bytes])
  } finally {
    try { core.FS.unlink(outputPath) } catch {}
  }
}

// Canvas and Web Audio need no platform media decoder. Limit raw chunks to
// four seconds since even at 480x270 their frames use about 6 MiB per second.
function raw({start, end, id}) {
  if (!duration || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
      start >= duration || end - start > 4.000001) throw Error('Invalid software playback range.')
  const fps = 12
  const preroll = Math.min(start, 0.25)
  const args = ['-v', 'error', '-protocol_whitelist', 'file', '-threads', '1',
    '-ss', (start - preroll).toFixed(6), '-i', inputPath]
  // FFmpeg requires its own output time range for each mapped file.
  const range = ['-ss', preroll.toFixed(6), '-t', (end - start).toFixed(6), '-threads', '1']
  let width = 0, height = 0
  if (video) {
    const [num, den] = (video.sample_aspect_ratio || '').split(':').map(Number)
    const sar = num > 0 && den > 0 ? num / den : 1
    let w = video.width * sar, h = video.height
    // FFmpeg automatically rotates portrait phone footage for display.
    const rotation = video.side_data_list?.find(s => s.rotation != null)?.rotation || 0
    if (Math.abs(rotation) % 180 === 90) [w, h] = [h, w]
    const scale = Math.min(1, 480 / w, 270 / h)
    width = Math.max(1, Math.round(w * scale))
    height = Math.max(1, Math.round(h * scale))
    const filter = 'fps=' + fps + ':start_time=0,scale=' + width + ':' + height + ':flags=fast_bilinear'
    args.push(...range, '-map', '0:' + video.index, '-vf', filter,
      '-c:v', 'rawvideo', '-pix_fmt', 'rgba', '-f', 'rawvideo', '/part.rgba')
  }
  if (audio) args.push(...range, '-map', '0:' + audio.index, '-af', 'aresample=48000:async=1:first_pts=0',
    '-ac', '2', '-ar', '48000', '-c:a', 'pcm_f32le', '-f', 'f32le', '/part.pcm')
  try {
    run('exec', args)
    const frames = video ? core.FS.readFile('/part.rgba').buffer : new ArrayBuffer(0)
    const pcm = audio ? core.FS.readFile('/part.pcm').buffer : new ArrayBuffer(0)
    self.postMessage({type:'raw', id, start, end, frames, pcm, width, height, fps}, [frames, pcm])
  } finally {
    if (video) try { core.FS.unlink('/part.rgba') } catch {}
    if (audio) try { core.FS.unlink('/part.pcm') } catch {}
  }
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === 'open') await open(data)
    else if (data.type === 'segment') segment(data)
    else if (data.type === 'raw') raw(data)
    else throw Error('Unknown playback operation.')
  } catch (e) {
    self.postMessage({type:'error', id:data.id, error:e.message || 'Compatibility playback failed.'})
  }
}
