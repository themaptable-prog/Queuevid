// Compatibility playback keeps the original file on disk and decodes just
// the part being viewed. Native playback never starts this worker.
import { decoderAssets, decoderWorker } from './codecs.js'

// Only retain a short opening block for a few recent files. Weak keys avoid
// retaining file handles. Reopening the same recording can start while the
// new decoder is still opening the input for the remainder.
const beginnings = new WeakMap()
const recent = new Set()
function remember(file, track, info, part) {
  if (part.start !== 0 || part.bytes.byteLength > 512 * 1024) return
  const prior = beginnings.get(file)
  if (prior) recent.delete(prior)
  const record = {info,track,part}
  beginnings.set(file,record)
  recent.add(record)
  if (recent.size > 12) {
    const oldest = recent.values().next().value
    recent.delete(oldest)
    oldest.part = null
  }
}

export async function streamFile({ video, file, track, position, signal, attach, failed }) {
  if (typeof MediaSource === 'undefined') throw Error('Streaming playback is unavailable here.')
  const {url, wasm} = await decoderAssets(signal)
  let worker, source, buffer, duration, firstTime, eager = false
  let busy = false, ticket = 0, waiting, timer, stopped = false
  const complete = new Set()
  const part = 2
  const ahead = 8
  // A half-second opening block starts playback earlier. Fold short tails
  // into the preceding block to tolerate imprecise container durations.
  const lead = .5
  const startOf = n => n ? lead + (n-1)*part : 0
  const count = () => 1 + Math.max(0, Math.ceil((duration-lead-.2)/part))
  const blockAt = time => Math.min(count()-1, time < lead ? 0 : 1 + Math.floor((time-lead)/part))
  function close() {
    if (stopped) return
    stopped = true
    worker?.terminate()
    clearTimeout(timer)
    URL.revokeObjectURL(url)
  }
  function fail(error) {
    if (stopped || signal.aborted) return
    close()
    failed(error instanceof Error ? error : Error(String(error)))
  }
  function timeout() {
    clearTimeout(timer)
    timer = setTimeout(() => fail(Error('The decoder did not respond.')), 22000)
  }
  function want(index) {
    busy = true
    const start = startOf(index)
    const end = index === count()-1 ? duration : startOf(index+1)
    timeout()
    worker.postMessage({type:'segment', start, end, id:++ticket})
  }
  function pump() {
    if (stopped || signal.aborted || !buffer || buffer.updating || source.readyState === 'closed') return
    try {
      const time = video.readyState ? video.currentTime : firstTime
      const index = blockAt(time)
      if (waiting) {
        const { start, bytes } = waiting
        waiting = null
        if (Math.abs(time-start) < 16 || !eager) {
          buffer.timestampOffset = start
          buffer.appendBuffer(bytes)
          complete.add(blockAt(start))
          eager = true
          return
        }
      }
      if (busy) return
      // Keep a short rewind window. Evict both old and far-ahead segments
      // after long jumps so even extensive scrubbing has bounded memory.
      if (source.readyState === 'open' && buffer.buffered.length) {
        const ranges = buffer.buffered
        const from = startOf(Math.max(0,index-10))
        const to = startOf(index+12)
        if (ranges.start(0) + .2 < from || ranges.end(ranges.length-1) > to + .2) {
          const before = ranges.start(0) + .2 < from
          for (const n of complete) if (before ? startOf(n) < from : startOf(n) >= to) complete.delete(n)
          buffer.remove(before ? 0 : to, before ? from : Infinity)
          return
        }
      }
      const last = Math.min(count()-1, index + (video.paused ? 1 : Math.ceil(ahead / part)))
      for (let n=index; n<=last; n++) {
        if (!complete.has(n)) {
          want(n)
          return
        }
      }
      if (source.readyState === 'open' && last === count()-1) {
        source.endOfStream()
      }
    } catch (error) { fail(error) }
  }
  function playBuffer(info) {
    const mime = info.video
      ? 'video/webm; codecs="vp8' + (info.audio ? ',opus' : '') + '"'
      : 'audio/webm; codecs="opus"'
    if (!MediaSource.isTypeSupported(mime)) return fail(Error('WebM streaming is not supported on this device.'))
    source = new MediaSource()
    timeout()
    source.addEventListener('sourceopen', () => {
      if (stopped || buffer) return
      clearTimeout(timer)
      try {
        buffer = source.addSourceBuffer(mime)
        source.duration = duration
        buffer.addEventListener('updateend', pump, {signal})
        buffer.addEventListener('error', () => fail(Error('The video data could not be read.')), {signal})
        for (const type of ['seeking','seeked','play','timeupdate','waiting'])
          video.addEventListener(type,pump,{signal})
        pump()
      } catch (error) { fail(error) }
    }, {signal})
    attach(source, duration)
  }
  let info
  signal.addEventListener('abort', close, {once:true})
  if (signal.aborted) return close()
  try {
    worker = decoderWorker('stream-worker.js')
    worker.onerror = () => fail(Error('Could not start the local media decoder.'))
    worker.onmessage = ({data}) => {
      if (signal.aborted || stopped) return
      clearTimeout(timer)
      if (data.type === 'error') return fail(data.error)
      if (data.type === 'ready') {
        info = data
        duration = info.duration
        firstTime = Math.max(0,Math.min(position(),duration-.05))
        if (source) {
          busy = false
          pump()
        } else want(blockAt(firstTime))
      } else if (data.type === 'segment' && data.id === ticket) {
        busy = false
        remember(file,track,info,data)
        waiting = data
        if (!source) playBuffer(info)
        else pump()
      }
    }
    timeout()
    worker.postMessage({type:'open',url,wasm,file,track})
    const cached = beginnings.get(file)
    if (cached?.part && cached.track===track && position()<lead) {
      busy = true
      info = cached.info
      duration = info.duration
      firstTime = position()
      waiting = cached.part
      playBuffer(info)
    }
  } catch (error) { fail(error) }
}
