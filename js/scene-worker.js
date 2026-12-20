// A tiny RGB comparison keeps the per-frame work in the worker bounded.
export function difference(first, second) {
  let sum = 0
  for (let i = 0; i < first.length; i += 4) {
    sum += Math.abs(first[i] - second[i])
    sum += Math.abs(first[i + 1] - second[i + 1])
    sum += Math.abs(first[i + 2] - second[i + 2])
  }
  return sum / (first.length * 0.75 * 255)
}

let deferUntil = 0
async function scan(file, duration) {
  const media = await import('./mediabunny.mjs')
  const { Input, ALL_FORMATS, VideoSampleSink } = media
  const input = new Input({ source: file.queuevidURL ? new media.UrlSource(file.queuevidURL, {getRetryDelay: () => null}) : new media.BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('Sequential decoding is unavailable')
    const samples = new VideoSampleSink(track)
    const canvas = new OffscreenCanvas(32, 18)
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    const cuts = []
    let lastUpdate = performance.now()
    let previous, pending
    let motion = 0
    for await (const frame of samples.samples()) {
      while (deferUntil > performance.now()) {
        await new Promise((resolve) => setTimeout(resolve, deferUntil - performance.now()))
      }
      const time = frame.timestamp
      try {
        frame.draw(context, 0, 0, canvas.width, canvas.height)
      } finally {
        frame.close()
      }
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      if (previous) {
        // A single bright frame that returns to the prior shot is a flash.
        const flash = pending && difference(pending.before, pixels) < 0.06
        if (pending && !flash) cuts.push(pending.time)
        pending = null
        const change = difference(previous, pixels)
        if (!flash && time > 0 && change > Math.max(0.105, Math.min(0.28, motion * 3.5))) {
          pending = { before: previous, time }
        } else {
          motion = 0.9 * motion + 0.1 * change
        }
      }
      previous = pixels
      if (performance.now() - lastUpdate > 350) {
        postMessage({ cuts, progress: Math.min(0.99, Math.max(0, time / duration)) })
        lastUpdate = performance.now()
      }
    }
    if (!previous) throw Error('No decoded frames')
    if (pending) cuts.push(pending.time)
    postMessage({ cuts, progress: 1 })
  } finally {
    input.dispose()
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    if (data.pause) deferUntil = performance.now() + data.pause
    else scan(data.file, data.duration).catch(() => postMessage({ failed: true }))
  }
}
