import { mediaSource } from './bridge.js'
// Put every channel on the same timeline. Preserve short transients by
// measuring the greatest amplitude per bin instead of sampling one point.
function envelope(duration) {
  const bins = new Float32Array(Math.max(256, Math.min(8192, Math.ceil(duration * 20))))
  function add(buffer, start) {
    const binsPerSample = bins.length / duration / buffer.sampleRate
    const first = (start * bins.length) / duration
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const samples = buffer.getChannelData(ch)
      for (let i = 0; i < samples.length; i++) {
        const index = Math.floor(first + i * binsPerSample)
        const amplitude = Math.abs(samples[i])
        if (amplitude > bins[index]) bins[index] = amplitude
      }
    }
  }
  function values() {
    const maximum = Math.max(...bins) || 1
    return Array.from(bins, (amplitude) => Math.round((1000 * amplitude) / maximum) / 1000)
  }
  return { add, values }
}

async function streamAudio(file, duration, signal, update) {
  const media = await import('./mediabunny.mjs')
  const { Input, ALL_FORMATS, AudioBufferSink } = media
  const input = new Input({ source: mediaSource(file, media), formats: ALL_FORMATS })
  try {
    signal?.throwIfAborted()
    const track = await input.getPrimaryAudioTrack()
    if (!track) return []
    if (!(await track.canDecode())) return
    const sink = new AudioBufferSink(track)
    const peaks = envelope(duration)
    let lastYield = performance.now(),
      lastUpdate = lastYield
    for await (const { buffer, timestamp } of sink.buffers()) {
      signal?.throwIfAborted()
      peaks.add(buffer, timestamp)
      const now = performance.now()
      if (now - lastUpdate > 450) {
        update(peaks.values(), Math.max(0, Math.min(1, timestamp / duration)))
        lastUpdate = now
      }
      if (now - lastYield > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        lastYield = performance.now()
      }
    }
    return peaks.values()
  } finally {
    input.dispose()
  }
}

export async function waveform(file, duration, signal, update) {
  try {
    const result = await streamAudio(file, duration, signal, update)
    if (result) return result
  } catch {
    signal?.throwIfAborted()
  }

  // Whole-file fallback for browsers that play a format without WebCodecs.
  // Keep memory bounded if the only decoder needs the complete file at once.
  if (file.queuevidURL || duration > 480 || file.size > 48 * 1024 * 1024) return []
  try {
    const context = new OfflineAudioContext(1, 1, 12000)
    const data = await file.arrayBuffer()
    signal?.throwIfAborted()
    const buffer = await context.decodeAudioData(data)
    const peaks = envelope(duration)
    peaks.add(buffer, 0)
    return peaks.values()
  } catch {
    signal?.throwIfAborted()
    return []
  }
}
