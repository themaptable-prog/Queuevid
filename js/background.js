import { listen } from './listen.js'

// An <audio> pointing at a movie still contains a video stream. Mobile
// Chromium can suspend that stream on lock even with Media Session handlers.
// Copy only the selected audio packets into a temporary, seekable local file.
// Keep the foreground decoder live until the second element actually starts.
export function audioHandoff(video, mixer) {
  const sound = document.createElement('audio')
  sound.id = 'background-audio'
  sound.preload = 'auto'
  sound.hidden = true
  document.body.append(sound)
  let enabled = () => false
  let current = video
  let file, track, job, delay, url, destination, start = 0
  let unavailable = false
  let pending = false
  const portable = location.protocol !== 'queuevid:'
  const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad/i.test(navigator.userAgent)
  const saved = new WeakMap()
  // Desktop Chromium can keep the live video running while hidden. Limit
  // automatic audio-only handoff work to devices that need it.
  const useAudio = () => portable && (mobile || !!url) && enabled() && document.hidden &&
    document.pictureInPictureElement !== video
  const media = () => current
  function status() {
    if (!enabled()) return 'disabled'
    if (!portable) return 'desktop'
    if (!mobile && !url) return 'browser'
    if (!file) return 'empty'
    if (unavailable) return 'normal'
    if (url && sound.readyState && !sound.error) return 'ready'
    return job ? 'working' : 'waiting'
  }
  function announce() {
    video.dispatchEvent(new Event('backgroundstatus'))
  }

  function cancelSwitch() {
    pending = false
    if (destination) destination.element.pause()
    destination = null
  }
  function pause() {
    cancelSwitch()
    current.pause()
  }
  function clearTrack() {
    clearTimeout(delay)
    job?.abort()
    job = null
    cancelSwitch()
    unavailable = false
    if (sound.hasAttribute('src')) {
      sound.removeAttribute('src')
      sound.load()
    }
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    url = null
  }
  function reset() {
    pause()
    current = video
    file = null
    clearTrack()
    announce()
  }
  function source(next, selected = 0, initialTime = 0) {
    if (file) clearTrack()
    file = next
    track = selected
    start = initialTime
    announce()
    if (!video.paused) warm()
  }
  function copySettings() {
    sound.volume = video.volume
    sound.muted = video.muted
    sound.playbackRate = video.playbackRate
    sound.preservesPitch = video.preservesPitch
  }
  function position(target, from) {
    const time = from === video && !from.readyState ? start : from.currentTime
    if (Number.isFinite(time) && Math.abs(target.currentTime - time) > .025)
      target.currentTime = time
  }

  // Both directions are cancellable. A lock-screen Pause, a new file or a
  // second visibility change must take precedence over an outstanding play().
  function move(target, resume) {
    cancelSwitch()
    if (target === current) return
    copySettings()
    position(target, current)
    if (!resume) {
      current.pause()
      current = target
      target.dispatchEvent(new Event('queuevid-clock'))
      return
    }
    const attempt = { element: target }
    destination = attempt
    mixer.activate(target)
    target.play().then(() => {
      if (destination !== attempt) return
      destination = null
      if (target.paused) return
      const previous = current
      if (Math.abs(previous.currentTime - target.currentTime) > .12) position(target, previous)
      current = target
      previous.pause()
      target.dispatchEvent(new Event('queuevid-clock'))
    }, () => {
      if (destination === attempt) destination = null
    })
  }

  function prepare() {
    if (!portable || !enabled() || !file || job) return
    clearTimeout(delay)
    const controller = new AbortController()
    job = controller
    announce()
    // Native audio files and the explicit Listen only mode need no copying.
    const onlyAudio = file.type.startsWith('audio/') || (video.readyState && !video.videoWidth)
    const previous = saved.get(file)?.deref()
    const ready = previous?.track === track ? Promise.resolve(previous.result) : onlyAudio ? Promise.resolve(file) :
      listen({ file, track }, controller.signal, { copyOnly: true })
    ready.then(result => {
      if (controller.signal.aborted) return
      if (result !== file && result.size < 8*1024*1024) {
        if (typeof WeakRef === 'function') saved.set(file,new WeakRef({track,result}))
      }
      url = result.queuevidURL || URL.createObjectURL(result)
      sound.src = url
    }).catch(() => {
      // Unsupported codecs, silent videos and large files retain the existing
      // player. Only explicit Listen only may fall back to audio re-encoding.
      if (!controller.signal.aborted) {
        unavailable = true
        pending = false
        announce()
      }
    })
  }
  sound.addEventListener('loadedmetadata', () => {
    if (!url || sound.src !== url) return
    // Avoid cutting off the end of a movie whose soundtrack finishes early.
    if (!Number.isFinite(sound.duration) ||
      (Number.isFinite(video.duration) && Math.abs(video.duration - sound.duration) > .5)) {
      unavailable = true
      pending = false
      announce()
      return
    }
    announce()
    if (pending && useAudio()) move(sound, true)
  })
  sound.addEventListener('error', () => {
    if (!url || sound.src !== url) return
    unavailable = true
    pending = false
    announce()
    if (current === sound) move(video, false)
  })
  video.addEventListener('volumechange', copySettings)
  video.addEventListener('ratechange', copySettings)
  function visibility() {
    const wanted = pending || !!destination || !current.paused
    cancelSwitch()
    if (document.hidden && !enabled()) return pause()
    if (!useAudio()) {
      if (current === sound) move(video, wanted)
      else if (wanted && !video.paused) mixer.activate()
      return
    }
    if (!wanted || current === sound || !file || unavailable || current.ended) return
    if (sound.readyState && !sound.error) {
      move(sound, true)
    } else {
      pending = true
      prepare()
    }
  }
  function warm() {
    if (!portable || !enabled() || job || current !== video || video.paused) return
    // Let initial playback and quick file changes win over background indexing.
    clearTimeout(delay)
    if (useAudio()) visibility()
    else if (mobile && file?.size < 512 * 1024 * 1024 && !file.queuevidURL) delay = setTimeout(prepare, 1500)
  }
  video.addEventListener('playing', warm)
  video.addEventListener('enterpictureinpicture', visibility)
  video.addEventListener('leavepictureinpicture', visibility)
  function play() {
    if (document.hidden && !enabled()) return
    mixer.activate(current)
    const started = current.play()
    if (useAudio() && current === video) visibility()
    return started
  }
  return {
    sound, media, source, reset, pause, play, visibility, status, prepare,
    preferenceChanged() {
      if (!enabled() && current === video && !destination) clearTrack()
      else if (enabled()) warm()
      announce()
    },
    configure(enabledCallback) { enabled = enabledCallback }
  }
}

// Media Session always follows the element that owns the current clock.
export function backgroundPlayback(deck, queue, settings) {
  const session = navigator.mediaSession
  const handoff = deck.background
  handoff.configure(settings.enabled)
  let lastTitle, lastFile
  function sync() {
    if (!session) return
    const media = deck.media()
    const item = deck.active()
    if (item !== lastFile || item?.title !== lastTitle) {
      lastFile = item
      lastTitle = item?.title
      if (typeof MediaMetadata !== 'undefined') session.metadata = item ? new MediaMetadata({
        title: item.title, artist: 'Queuevid', album: item.folder || '',
        artwork: ['queuevid:', 'file:'].includes(location.protocol) ? [] : [{src: new URL('../assets/icon-512.png', import.meta.url).href, sizes: '512x512', type: 'image/png'}],
      }) : null
    }
    session.playbackState = !item ? 'none' : media.paused ? 'paused' : 'playing'
    if (session.setPositionState) {
      if (item && Number.isFinite(media.duration) && media.duration > 0) {
        session.setPositionState({duration: media.duration, playbackRate: media.playbackRate,
          position: Math.min(media.duration, Math.max(0, media.currentTime))})
      } else session.setPositionState()
    }
  }
  if (session) {
    const handlers = {
      play: () => deck.play(), pause: () => deck.pause(), stop: () => settings.stop(),
      nexttrack: () => queue.move(1), previoustrack: () => queue.move(-1),
      seekto: e => deck.seek(e.seekTime),
      seekbackward: e => deck.skip(-(e.seekOffset || 10)), seekforward: e => deck.skip(e.seekOffset || 10),
    }
    for (const [action, handler] of Object.entries(handlers)) {
      try { session.setActionHandler(action, handler) } catch {}
    }
    for (const el of [deck.video, handoff.sound]) {
      for (const event of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ratechange', 'emptied', 'seeked', 'ended', 'queuevid-clock'])
        el.addEventListener(event, sync)
    }
  }
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'
  } catch {}
  document.addEventListener('visibilitychange', () => {
    handoff.visibility()
    sync()
  })
}
