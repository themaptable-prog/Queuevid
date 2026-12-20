// Last resort for devices where the browser's video pipeline fails even for
// supported files. No HTML media decoder or MediaSource is used on this path.
// The mixer clock drives both PCM output and canvas presentation.
import { decoderAssets, decoderWorker, localSample } from './codecs.js'

export function softwarePlayback({file, demo, track, canvas, video, mixer, signal, at, speed, events}) {
  const draw = canvas.getContext('2d', {alpha:false})
  const blocks = new Map()
  const nodes = new Set()
  let worker, url, info, job, timeout, context, gain, ready = false, stopped = false
  let timer, base = at, anchor, through = at, next, rate = speed, paused = true, ended = false
  let picture = '', running = false, request = 0
  const now = () => context ? context.currentTime : performance.now()/1000
  const current = () => running ? Math.min(through, base + Math.max(0,now()-anchor)*rate) : base
  const count = () => Math.max(1, Math.ceil(info.duration-.16))
  const blockAt = t => Math.min(count()-1, Math.floor(t))
  const clock = {
    get currentTime() { return current() },
    set currentTime(value) {
      halt()
      ended = false
      base = Math.max(0, Math.min(value, (info?.duration || Infinity)-.001))
      picture = ''
      pump()
    },
    get duration() { return info?.duration || 0 },
    get readyState() { return ready ? 4 : 0 },
    get paused() { return paused },
    get ended() { return ended },
    get playbackRate() { return rate },
    set playbackRate(value) { halt(); rate=value; pump() },
    pause() {
      if (paused) return
      halt()
      paused = true
      events.state(false)
    },
    play() {
      if (stopped) return
      if (ended) clock.currentTime = 0
      if (context?.state === 'suspended') context.resume().catch(fail)
      if (paused) {
        paused = false
        events.state(true)
      }
      pump()
    }
  }

  function halt() {
    base = current()
    running = false
    for (const node of nodes) { node.onended = null; node.stop(); node.disconnect() }
    nodes.clear()
  }
  function dispose() {
    stopped = true
    clearTimeout(timeout)
    clearTimeout(timer)
    worker?.terminate()
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    halt()
    blocks.clear()
    gain?.disconnect()
    video.removeEventListener('volumechange', volume)
    canvas.width = canvas.height = 0
    canvas.hidden = true
  }
  function fail(error) {
    if (signal.aborted || stopped) return
    events.failed(error)
  }
  function guard() {
    clearTimeout(timeout)
    timeout = setTimeout(() => fail(Error('Software playback timed out.')), 25000)
  }
  function volume() {
    if (gain) gain.gain.value = video.muted ? 0 : video.volume
  }
  function schedule(block) {
    const offset = Math.max(0,base-block.start)
    if (block.samples && block.samples.duration > offset) {
      const node = context.createBufferSource()
      node.buffer = block.samples
      node.playbackRate.value = rate
      node.connect(gain)
      node.onended = () => { nodes.delete(node); node.disconnect() }
      nodes.add(node)
      node.start(anchor + Math.max(0,block.start-base)/rate,offset)
    }
    through = block.end
  }
  function paint(t, block) {
    if (!block || !block.frames.byteLength) return
    const {width,height,frames,start,fps} = block
    const size = width*height*4
    const i = Math.max(0,Math.min(Math.floor(frames.byteLength/size)-1,Math.floor((t-start)*fps)))
    if (picture === start+'-'+i) return
    picture = start+'-'+i
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width=width
      canvas.height=height
    }
    draw.putImageData(new ImageData(new Uint8ClampedArray(frames,i*size,size),width,height),0,0)
    canvas.hidden = false
  }
  function pump() {
    if (stopped || !info) return
    clearTimeout(timer)
    try {
      let time = current()
      if (running && time >= through) {
        halt()
        if (base >= info.duration-.00001) {
          paused = ended = true
          events.tick()
          events.state(false)
          events.ended()
          return
        }
      }
      const i = blockAt(time)
      for (const key of blocks.keys()) if (key < i-1 || key > i+3) blocks.delete(key)
      const part = blocks.get(i)
      if (part) {
        paint(time,part)
        if (!ready) {
          ready = true
          events.ready(info)
          if (stopped) return
        }
        if (!paused) {
          if (!running) {
            anchor = now() + .012
            next = i
            running = true
          }
          while (blocks.has(next)) schedule(blocks.get(next++))
        }
        events.tick()
      }
      if (!job) {
        for (let n=i;n<=i+(paused?0:3) && n<count();n++) {
          if (blocks.has(n)) continue
          job = ++request
          guard()
          worker.postMessage({type:'raw',start:n,end:n===count()-1?info.duration:n+1,id:job})
          break
        }
      }
      if (!paused && !stopped) timer = setTimeout(pump, 32)
    } catch (e) { fail(e) }
  }
  function handle({data}) {
    if (stopped) return
    try {
      clearTimeout(timeout)
      if (data.type==='error') return fail(Error(data.error))
      if (data.type==='ready') {
        info=data
        base=Math.max(0,Math.min(base,info.duration-.05))
        if (info.audio) {
          const output = mixer.softwareInput()
          context = output.context
          gain = context.createGain()
          gain.connect(output.input)
          volume()
          video.addEventListener('volumechange',volume)
          if (!paused && context.state !== 'running') context.resume().catch(fail)
        }
      } else if (data.type==='raw' && job===data.id) {
        job=0
        if (data.pcm.byteLength) {
          const pcm = new Float32Array(data.pcm)
          const buf = context.createBuffer(2,pcm.length/2,48000)
          const left = buf.getChannelData(0), right = buf.getChannelData(1)
          for (let j=0;j<left.length;j++) {
            left[j]=pcm[j*2]
            right[j]=pcm[j*2+1]
          }
          data.samples = buf
          delete data.pcm
        }
        blocks.set(data.start,data)
      }
      pump()
    } catch (error) { fail(error) }
  }
  async function open() {
    guard()
    if (!file && demo != null) file = await localSample(demo,signal)
    if (!file?.size) throw Error('The source file could not be read.')
    const assets = await decoderAssets(signal)
    url = assets.url
    if (stopped) return URL.revokeObjectURL(url)
    worker = decoderWorker('stream-worker.js')
    worker.onerror = () => fail(Error('The software player could not start.'))
    worker.onmessage = handle
    worker.postMessage({type:'open',url,wasm:assets.wasm,file,track},[assets.wasm])
  }
  signal.addEventListener('abort',dispose,{once:true})
  open().catch(fail)
  return clock
}
