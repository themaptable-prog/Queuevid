import { mediaSource } from './bridge.js'
import { available, exportClip } from './bridge.js'

const AudioEngine = window.AudioContext || window.webkitAudioContext
const canRecord = Boolean(AudioEngine && window.MediaRecorder && HTMLCanvasElement.prototype.captureStream)
const modes = {
  exact: ['Exact clip', 'Re-encode the selected frames with FFmpeg. The original file stays intact.'],
  fast: [
    'Fast copy',
    'Copy the streams into Matroska. Playback may begin at an earlier keyframe and end on a nearby packet.',
  ],
  encode: [
    'Precise trim',
    'Encode the marked range locally. Uses MP4 or WebM depending on browser support, and WAV for audio-only files.',
  ],
  copy: [
    'Fast copy',
    'Keep the original quality. The saved file can contain extra footage before and after the marked range.',
  ],
  browser: [
    'Browser recording',
    'Record at normal speed in this tab with stereo sound. Keep the app visible. Timing is approximate.',
  ],
}

function timecode(seconds) {
  const ms = Math.round(seconds * 1000)
  const fields = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
  return fields.map((n) => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0')
}

function fileName(source, name, index, file) {
  const base = source.replace(/\.[^.]+$/, '').slice(0, 90)
  const stem = [base, String(index + 1).padStart(2, '0'), name.slice(0, 64)].join(' - ')
  return stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() + '.' + file.name.split('.').pop()
}

function waitFor(media, event, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const cleanup = new AbortController()
    const options = { signal: cleanup.signal }
    const timeout = setTimeout(() => finish(new Error('Timed out while reading the file.')), 30000)
    function finish(error) {
      clearTimeout(timeout)
      cleanup.abort()
      if (error) reject(error)
      else resolve()
    }
    media.addEventListener(event, () => finish(), options)
    media.addEventListener(
      'error',
      () => finish(new Error('This browser could not decode the source.')),
      options,
    )
    signal.addEventListener('abort', () => finish(signal.reason), options)
  })
}

function makeRecorder(stream, video) {
  const types = video
    ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
  const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw new Error('No compatible recording format. Open Queuevid through the companion.')
  const options = { mimeType, audioBitsPerSecond: 192000 }
  if (video)
    options.videoBitsPerSecond = Math.min(32000000, Math.max(2500000, video.width * video.height * 5))
  return new MediaRecorder(stream, options)
}

async function inspectCopyRanges(file, rows, signal) {
  const media = await import('./mediabunny.mjs')
  const input = new media.Input({ formats: media.ALL_FORMATS, source: mediaSource(file, media) })
  try {
    const stream = await input.getPrimaryVideoTrack()
    if (!stream) return
    const packets = new media.EncodedPacketSink(stream)
    for (const entry of rows) {
      signal.throwIfAborted()
      const { start, end } = entry.range
      const first = await packets.getKeyPacket(start, { verifyKeyPackets: true })
      const last = await packets.getPacket(end - 0.000001, { metadataOnly: true })
      if (!first || !last) continue
      // Keep sound present even during footage added for decoder preroll.
      entry.copyRange = { start: Math.max(0, first.timestamp), end }
      const finish = Math.max(end, last.timestamp + last.duration)
      entry.estimate = 'Approx. ' + timecode(entry.copyRange.start) + ' – ' + timecode(finish)
    }
  } finally {
    input.dispose()
  }
}

// Avoid full-file reads. The browser only needs the container index and the selected packets.
async function convert({ file, range, track, signal, onProgress, copy }) {
  const media = await import('./mediabunny.mjs')
  const input = new media.Input({ formats: media.ALL_FORMATS, source: mediaSource(file, media) })
  try {
    const hasVideo = Boolean(await input.getPrimaryVideoTrack())
    const formats = []
    if (copy) {
      if (/\.webm$/i.test(file.name)) formats.push(new media.WebMOutputFormat())
      else if (/\.wav$/i.test(file.name)) formats.push(new media.WavOutputFormat())
      else if (/\.(mp4|mov|m4a|m4v)$/i.test(file.name)) formats.push(new media.Mp4OutputFormat())
      else formats.push(new media.MkvOutputFormat())
    } else if (hasVideo) {
      formats.push(new media.Mp4OutputFormat(), new media.WebMOutputFormat())
    } else formats.push(new media.WavOutputFormat())

    for (const format of formats) {
      signal.throwIfAborted()
      const output = new media.Output({ format, target: new media.BufferTarget() })
      const mp4 = !copy && format.fileExtension === '.mp4'
      // The in-point was already snapped to a keyframe. Avoid pulling Opus
      // preroll into the visible start of a Matroska or WebM clip.
      const trimPreroll = range && format.negativeTimestampSupport === 'prefer-non-negative'
      const conversion = await media.Conversion.init({
        input,
        output,
        trim: range && { start: range.start, end: range.end },
        copy: copy
          ? { mode: 'forced', shiftTolerance: Infinity, boundaryPolicy: trimPreroll ? 'shrink' : 'expand' }
          : false,
        video: (stream) => ({ discard: stream.number !== 1, codec: mp4 ? 'avc' : undefined }),
        audio: (stream) => ({ discard: stream.number !== track + 1, codec: mp4 ? 'aac' : undefined }),
        showWarnings: false,
      })
      // A conversion can be valid even if it silently drops the only audio track.
      if (
        !conversion.isValid ||
        conversion.discardedTracks.some((entry) => entry.reason !== 'discarded_by_user')
      ) {
        await conversion.cancel()
        continue
      }
      signal.throwIfAborted()
      const abort = () => conversion.cancel().catch(() => {})
      signal.addEventListener('abort', abort, { once: true })
      try {
        if (onProgress) conversion.onProgress = onProgress
        await conversion.execute()
        const type = hasVideo ? format.mimeType : format.mimeType.replace('video/', 'audio/')
        const suffix = !hasVideo && format.fileExtension === '.mp4' ? '.m4a' : format.fileExtension
        return new File([output.target.buffer], 'clip' + suffix, { type })
      } finally {
        signal.removeEventListener('abort', abort)
      }
    }
    throw new Error(
      'This codec is unavailable for the selected method. Try browser recording or the companion.',
    )
  } finally {
    input.dispose()
  }
}

// Decode independently so the user's playback speed, mute and position never affect the clip.
async function record({ item, range, preview, context, mix, track, signal, onProgress }) {
  const media = document.createElement('video')
  media.playsInline = true
  media.preload = 'auto'
  let file = item.file
  if (track > 0 && !media.audioTracks) {
    // Chromium exposes only the first audio track of a video. Remux the
    // requested track and nearby frames before passing them through Web Audio.
    const entry = { range }
    await inspectCopyRanges(file, [entry], signal)
    const clip = entry.copyRange || range
    file = await convert({ file, range: clip, track, signal, copy: true })
    range = { start: range.start - clip.start, end: range.end - clip.start }
  }
  media.disablePictureInPicture = true
  preview.replaceChildren(media)
  const url = file.queuevidURL || URL.createObjectURL(file)
  const output = context.createMediaStreamDestination()
  const source = context.createMediaElementSource(media)
  const stream = output.stream
  let disconnect
  let recorder
  let animation
  const events = new AbortController()
  try {
    if (mix) disconnect = mix.connectExport(context, source, output)
    else source.connect(output)
    const metadata = waitFor(media, 'loadedmetadata', signal)
    media.src = url
    await metadata
    if (media.audioTracks?.[track]) {
      Array.from(media.audioTracks).forEach((audioTrack, i) => {
        audioTrack.enabled = i === track
      })
    }
    if (range.start > 0) {
      const seek = waitFor(media, 'seeked', signal)
      media.currentTime = range.start
      await seek
    }
    if (media.readyState < 2) await waitFor(media, 'loadeddata', signal)
    signal.throwIfAborted()
    const end = Math.min(range.end, media.duration)
    if (!(end > range.start)) throw new Error('The selected range is outside the file.')
    const canvas = media.videoWidth ? document.createElement('canvas') : null
    let draw
    if (canvas) {
      canvas.width = media.videoWidth
      canvas.height = media.videoHeight
      const graphics = canvas.getContext('2d', { alpha: false })
      draw = () => graphics.drawImage(media, 0, 0)
      draw()
      stream.addTrack(canvas.captureStream(60).getVideoTracks()[0])
    } else media.hidden = true
    recorder = makeRecorder(stream, canvas)
    const chunks = []
    await new Promise((resolve, reject) => {
      const options = { signal: events.signal }
      function stop() {
        media.pause()
        if (recorder.state !== 'inactive') recorder.stop()
      }
      function tick() {
        if (recorder.state === 'inactive') return
        if (media.currentTime >= end) return stop()
        if (draw && !media.requestVideoFrameCallback) draw()
        onProgress((media.currentTime - range.start) / (end - range.start))
        animation = requestAnimationFrame(tick)
      }
      function paint(_, frame) {
        if (recorder.state === 'inactive' || frame.mediaTime >= end) return
        draw()
        media.requestVideoFrameCallback(paint)
      }
      media.addEventListener('ended', stop, options)
      media.addEventListener('error', () => reject(new Error('Source playback failed.')), options)
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden)
            reject(new Error('Recording stopped when the app was hidden. Keep this tab visible and retry.'))
        },
        options,
      )
      signal.addEventListener('abort', () => reject(signal.reason), options)
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = (event) => reject(event.error || new Error('Recording failed.'))
      recorder.onstop = resolve
      recorder.start(1000)
      if (draw) {
        draw()
        media.requestVideoFrameCallback?.(paint)
      }
      media.play().then(tick, reject)
    })
    signal.throwIfAborted()
    if (!chunks.length) throw new Error('No media captured. Try a longer clip or use the companion.')
    const type = chunks[0].type || recorder.mimeType
    const suffix = type.includes('mp4') ? (canvas ? 'mp4' : 'm4a') : type.includes('ogg') ? 'ogg' : 'webm'
    const recording = new File(chunks, 'clip.' + suffix, { type })
    // A MediaRecorder WebM is a live stream with no duration or seek index.
    if (suffix === 'webm') {
      return await convert({ file: recording, track: 0, signal, copy: true }).catch((error) => {
        if (signal.aborted) throw error
        return recording
      })
    }
    return recording
  } finally {
    events.abort()
    cancelAnimationFrame(animation)
    media.pause()
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((t) => t.stop())
    disconnect?.()
    source.disconnect()
    media.removeAttribute('src')
    media.load()
    media.remove()
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}

function rangeRow(range, index) {
  const row = document.createElement('li')
  row.innerHTML = `
    <label>
      <input type="checkbox" checked>
      <span><strong></strong><small></small><small class="qe-hint" hidden></small></span>
    </label>
    <a hidden>Download</a>`
  const check = row.querySelector('input')
  const link = row.querySelector('a')
  const name = range.name || 'Clip ' + (index + 1)
  row.querySelector('strong').textContent = name
  row.querySelector('small').textContent = timecode(range.start) + ' – ' + timecode(range.end)
  function clear() {
    if (link.hasAttribute('href')) URL.revokeObjectURL(link.href)
    link.removeAttribute('href')
    link.hidden = true
  }
  function ready(file, item) {
    clear()
    link.href = URL.createObjectURL(file)
    link.download = fileName(item.name, name, index, file)
    link.title = link.download
    link.hidden = false
    check.checked = false
  }
  return { row, check, range, ready, clear, hint: row.querySelector('.qe-hint') }
}

export async function openExport({ item, ranges, video, audio, toast }) {
  const valid = ranges.filter(
    ({ start, end }) => Number.isFinite(start) && start >= 0 && Number.isFinite(end) && end > start,
  )
  if (!item?.file || !valid.length) return toast('Open a file and mark a range first.')
  const track = Math.max(0, item.track ?? Array.from(video?.audioTracks || []).findIndex((t) => t.enabled))
  const dialog = document.createElement('dialog')
  dialog.className = 'qv-export'
  dialog.setAttribute('aria-labelledby', 'qv-export-title')
  dialog.innerHTML = `
    <header><h2 id="qv-export-title">Export clips</h2><button type="button" aria-label="Close">×</button></header>
    <p class="qe-source"></p>
    <ul></ul>
    <label class="qe-mode">Method <select disabled aria-label="Export method"></select></label>
    <p class="qe-help"></p>
    <label class="qe-mix" hidden><input type="checkbox"> Apply EQ and channel mix via browser recording</label>
    <div class="qe-preview"></div>
    <progress hidden aria-label="Export progress"></progress>
    <p class="qe-status" role="status"></p>
    <footer><button type="button">Done</button><button type="button" class="primary" disabled>Export</button></footer>`
  const get = (selector) => dialog.querySelector(selector)
  const rows = valid.map(rangeRow)
  get('.qe-source').textContent = item.name
  get('ul').append(...rows.map((entry) => entry.row))
  const mode = get('select')
  const mix = get('.qe-mix input')
  const progress = get('progress')
  const status = get('.qe-status')
  const done = get('footer button')
  const action = get('.primary')
  let controller
  const inspection = new AbortController()
  let inspecting = false
  let inspected = false
  let previousMethod
  const selected = () => rows.filter((entry) => entry.check.checked)

  function sync() {
    const busy = Boolean(controller)
    const count = selected().length
    const fast = mode.value === 'copy' || mode.value === 'fast'
    if (fast && !inspected && !inspecting) {
      inspecting = true
      inspectCopyRanges(item.file, rows, inspection.signal)
        .catch(() => {}) // The companion can still handle files this browser cannot inspect.
        .finally(() => {
          inspecting = false
          inspected = true
          if (dialog.open) sync()
        })
    }
    mode.disabled = busy || mode.options.length < 2
    mix.disabled = busy
    get('.qe-mix').hidden = !canRecord || !audio?.connectExport
    get('.qe-help').textContent = modes[mode.value]?.[1] || ''
    for (const entry of rows) {
      entry.check.disabled = busy
      entry.hint.textContent = entry.estimate || ''
      entry.hint.hidden = !fast || !entry.copyRange
    }
    done.textContent = busy ? 'Cancel export' : 'Done'
    action.textContent = count > 1 ? 'Export ' + count + ' clips' : 'Export'
    action.disabled = busy || !mode.value || !count || (fast && inspecting)
    if (fast && inspecting) action.textContent = 'Finding keyframes…'
    progress.hidden = !busy
  }
  async function run() {
    const entries = selected()
    if (!entries.length || controller) return
    controller = new AbortController()
    const { signal } = controller
    const method = mode.value
    let context
    progress.removeAttribute('value')
    sync()
    try {
      if (method === 'browser') {
        context = new AudioEngine()
        await context.resume()
      }
      for (const [i, entry] of entries.entries()) {
        signal.throwIfAborted()
        status.textContent = 'Exporting clip ' + (i + 1) + ' of ' + entries.length + '…'
        const onProgress = (fraction) => {
          progress.value = (i + fraction) / entries.length
        }
        const range = method === 'copy' && entry.copyRange ? entry.copyRange : entry.range
        let file
        if (method === 'browser') {
          file = await record({
            item,
            range,
            context,
            track,
            signal,
            onProgress,
            preview: get('.qe-preview'),
            mix: mix.checked ? audio : null,
          })
        } else if (method === 'encode' || method === 'copy') {
          file = await convert({ file: item.file, range, track, signal, onProgress, copy: method === 'copy' })
        } else {
          file = await exportClip(item, {
            start: range.start,
            end: range.end,
            fast: method === 'fast',
            audioTrack: track,
            signal,
          })
        }
        signal.throwIfAborted()
        entry.ready(file, item)
      }
      status.textContent = 'Download the finished clips before closing.'
    } catch (error) {
      status.textContent = signal.aborted
        ? 'Export cancelled.'
        : error.message || 'Export failed. Try a different method.'
    } finally {
      context?.close().catch(() => {})
      controller = null
      sync()
    }
  }
  dialog.addEventListener('change', (event) => {
    if (event.target === mix) {
      if (mix.checked) {
        previousMethod = mode.value
        mode.value = 'browser'
      } else if (previousMethod) mode.value = previousMethod
    }
    if (event.target === mode) mix.checked = false
    sync()
  })
  dialog.addEventListener(
    'close',
    () => {
      inspection.abort()
      controller?.abort()
      rows.forEach((entry) => entry.clear())
      dialog.remove()
    },
    { once: true },
  )
  get('header button').onclick = () => dialog.close()
  done.onclick = () => (controller ? controller.abort() : dialog.close())
  action.onclick = run
  document.body.append(dialog)
  dialog.showModal()
  const companion = await available().catch(() => false)
  if (!dialog.open) return
  const canEncode = window.VideoEncoder && window.AudioEncoder
  const choices = companion ? ['exact', 'fast'] : ['copy']
  if (!companion && canEncode) choices.unshift('encode')
  if (canRecord) {
    if (companion || canEncode) choices.push('browser')
    else choices.unshift('browser')
  }
  for (const key of choices) mode.add(new Option(modes[key][0], key))
  sync()
}
