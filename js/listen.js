import { mediaSource } from './bridge.js'
// Local audio proxies are transient. The source used for clips remains the original File.
const MAX_BYTES = 192 * 1024 * 1024
const CHUNK_SIZE = 512 * 1024

export async function tracks(item) {
  if (!item?.file) return []
  const media = await import('./mediabunny.mjs')
  const { Input, ALL_FORMATS } = media
  const input = new Input({ formats: ALL_FORMATS, source: mediaSource(item.file, media) })
  try {
    const audio = await input.getAudioTracks()
    return await Promise.all(
      audio.map(async (track, index) => {
        const [name, lang, codec, channels] = await Promise.all([
          track.getName(),
          track.getLanguageCode(),
          track.getCodec(),
          track.getNumberOfChannels(),
        ])
        const label = ['Track ' + (index + 1)]
        if (name && name !== 'SoundHandler') label.push(name.trim().slice(0, 60))
        if (lang && lang !== 'und') label.push(lang.toUpperCase())
        if (codec) label.push(codec.toUpperCase())
        if (channels) label.push(channels + ' ch')
        return { index, name: label.join(' · ') }
      }),
    )
  } catch {
    return []
  } finally {
    input.dispose()
  }
}

// Stream packets into browser-managed Blobs. Concatenation and header patches
// reuse Blob slices instead of copying a full recording into a JS ArrayBuffer.
function proxyTarget(media, signal) {
  let parts = []
  let size = 0
  const writable = new WritableStream({
    write({ position, data }) {
      signal?.throwIfAborted()
      const end = position + data.length
      if (end > MAX_BYTES) throw new RangeError('Audio preview exceeds the 192 MiB limit.')
      const chunk = new Blob([data])
      if (position < size) {
        const current = new Blob(parts)
        parts = [current.slice(0, position), chunk, current.slice(end)]
      } else {
        if (position > size) parts.push(new Blob([new Uint8Array(position - size)]))
        parts.push(chunk)
      }
      size = Math.max(size, end)
    },
  })
  return {
    target: new media.StreamTarget(writable, { chunked: true, chunkSize: CHUNK_SIZE }),
    file(format) {
      const extension = format.fileExtension === '.mp4' ? '.m4a' : format.fileExtension
      const type = format.mimeType.replace('video/', 'audio/')
      return new File(parts, 'Queuevid-audio' + extension, { type })
    },
  }
}

function copyFormat(media, codec) {
  if (['aac', 'ac3', 'eac3', 'dts', 'truehd'].includes(codec))
    return new media.Mp4OutputFormat({ fastStart: false })
  if (codec === 'opus' || codec === 'vorbis') return new media.WebMOutputFormat()
  if (codec === 'mp3') return new media.Mp3OutputFormat()
  if (codec === 'flac') return new media.FlacOutputFormat()
  if (codec?.startsWith('pcm-') || codec === 'alaw' || codec === 'ulaw') return new media.WavOutputFormat()
}

// A commentary track may start well after the first video frame. Browsers
// skip leading gaps in an audio-only file, so encode real silence there.
function padStart(media) {
  let first = true
  return (sample) => {
    if (!first) return sample
    first = false
    const { sampleRate, numberOfChannels, timestamp } = sample
    const frames = Math.round(timestamp * sampleRate)
    if (frames <= 0) return sample
    if (timestamp > 86400) throw Error('Invalid audio start time.')
    const second = new media.AudioSample({
      format: 'f32-planar',
      sampleRate,
      numberOfChannels,
      timestamp: 0,
      data: new Float32Array(sampleRate * numberOfChannels),
    })
    const prefix = []
    for (let offset = 0; offset < frames; offset += sampleRate) {
      const remaining = frames - offset
      const silent = remaining < sampleRate ? second.trim(0, remaining) : second.clone()
      silent.setTimestamp(offset / sampleRate)
      prefix.push(silent)
    }
    second.close()
    return [...prefix, sample]
  }
}

// Probe the actual output so the playing video keeps going if a browser
// recognises the container but cannot decode the selected audio profile.
function playable(file, signal) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const audio = document.createElement('audio')
    const url = file.queuevidURL || URL.createObjectURL(file)
    const timeout = setTimeout(() => done(false), 8000)
    const abort = () => done(false, signal.reason)
    function done(ok, error) {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      audio.onloadeddata = audio.onerror = null
      audio.removeAttribute('src')
      audio.load()
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
      if (error) reject(error)
      else resolve(ok)
    }
    signal?.addEventListener('abort', abort, { once: true })
    audio.onloadeddata = () => done(Number.isFinite(audio.duration) && audio.duration > 0)
    audio.onerror = () => done(false)
    audio.preload = 'auto'
    audio.src = url
  })
}

async function makeProxy(media, input, track, format, encode, signal) {
  const proxy = proxyTarget(media, signal)
  const output = new media.Output({ format, target: proxy.target })
  const conversion = await media.Conversion.init({
    input,
    output,
    trim: { start: 0 },
    tags: {},
    showWarnings: false,
    copy: encode
      ? false
      : {
          mode: 'forced',
          boundaryPolicy: 'shrink',
          shiftTolerance: format.fileExtension === '.mp3' ? 0.05 : 0,
        },
    video: { discard: true },
    audio: (stream) => (stream.id === track.id ? encode || {} : { discard: true }),
  })
  if (!conversion.isValid || signal?.aborted) {
    await conversion.cancel()
    signal?.throwIfAborted()
    return
  }
  const abort = () => conversion.cancel().catch(() => {})
  signal?.addEventListener('abort', abort, { once: true })
  try {
    await conversion.execute()
    signal?.throwIfAborted()
    const file = proxy.file(format)
    if (file.size && (await playable(file, signal))) return file
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}

export async function listen(item, signal, { copyOnly = false } = {}) {
  signal?.throwIfAborted()
  if (!item?.file) throw Error('Reconnect the source before listening.')
  const index = Number(item.track ?? 0)
  const media = await import('./mediabunny.mjs')
  const input = new media.Input({ formats: media.ALL_FORMATS, source: mediaSource(item.file, media) })
  try {
    const audio = await input.getAudioTracks()
    signal?.throwIfAborted()
    if (!audio.length) throw Error('This file has no readable audio track.')
    const track = audio[index]
    if (!track) throw Error('Choose an available audio track.')
    if (
      audio.length === 1 &&
      item.file.type.startsWith('audio/') &&
      !(await input.getVideoTracks()).length &&
      (await playable(item.file, signal))
    )
      return item.file

    const [codec, start] = await Promise.all([track.getCodec(), track.getFirstTimestamp()])
    const delayed = start > 0.025
    // Automatic background listening must not start a software transcode or
    // change sync by dropping a delayed track's initial silence.
    const direct = [delayed ? null : copyFormat(media, codec), null]
    const choices = copyOnly ? [direct] : [
      direct,
      [new media.WebMOutputFormat(), { codec: 'opus', sampleRate: 48000, quality: media.QUALITY_HIGH }],
      [new media.Mp4OutputFormat({ fastStart: false }), { codec: 'aac', quality: media.QUALITY_HIGH }],
    ]
    let limitError
    for (const [format, encode] of choices) {
      signal?.throwIfAborted()
      if (!format) continue
      try {
        if (delayed) encode.process = padStart(media)
        const file = await makeProxy(media, input, track, format, encode, signal)
        if (file) return file
      } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof RangeError) {
          limitError = error
          if (encode) break
        }
      }
    }
    throw limitError || Error('This browser could not prepare that audio track.')
  } finally {
    input.dispose()
  }
}
