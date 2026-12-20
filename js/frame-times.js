import { mediaSource } from './bridge.js'
// Keep just the last displayed movie's timestamp table. An open library may
// contain more recordings than would comfortably fit in memory as frame indexes.
let completed = new WeakMap()

export async function frameTimes(file, signal) {
  signal?.throwIfAborted()
  const saved = completed.get(file)
  if (saved) return saved

  const media = await import('./mediabunny.mjs')
  const { Input, ALL_FORMATS, EncodedPacketSink } = media
  const input = new Input({ source: mediaSource(file, media), formats: ALL_FORMATS })
  try {
    signal?.throwIfAborted()
    const track = await input.getPrimaryVideoTrack()
    if (!track) return new Float64Array()

    // Packet order is decode order. Sorting presentation timestamps accounts
    // for B-frames and preserves variable frame spacing on phone recordings.
    const sink = new EncodedPacketSink(track)
    const times = []
    let lastYield = performance.now()
    for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
      signal?.throwIfAborted()
      if (packet.timestamp + packet.duration > 0 || packet.timestamp >= 0) {
        times.push(Math.max(0, packet.timestamp))
      }
      if (times.length > 1500000) return new Float64Array()
      if (performance.now() - lastYield > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        lastYield = performance.now()
      }
    }

    const sorted = Float64Array.from(times).sort()
    let count = 0
    for (const time of sorted) {
      if (!count || time !== sorted[count - 1]) sorted[count++] = time
    }
    const result = sorted.subarray(0, count)
    completed = new WeakMap([[file, result]])
    return result
  } catch {
    signal?.throwIfAborted()
    // Native playback may still work for an unsupported container or incomplete index.
    return new Float64Array()
  } finally {
    input.dispose()
  }
}
