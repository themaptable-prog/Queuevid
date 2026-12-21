import { $, btn, icon, esc, fmt, toast, clamp, run, popup, modal, report } from './ui.js'
import { gestures } from './gestures.js'
import { createAudio } from './audio.js'
import { audioHandoff } from './background.js'
import { timeline } from './timeline.js'
import { frameTimes, prioritizePlayback } from './analysis.js'
import * as bridge from './bridge.js'
import { softwarePlayback } from './software.js'
import { streamFile } from './stream.js'
import { listen, tracks } from './listen.js'

export function player(actions) {
  const stage = $('#stage'),
    video = $('#video'),
    blank = $('#blank')
  const advancedPanel = $('#advancedPanel')
  new ResizeObserver(() => stage.style.setProperty('--advanced-height',advancedPanel.offsetHeight+'px')).observe(advancedPanel)
  const trail = $('#skipTrail'), nextSkip = $('#nextSkip')
  const audio = createAudio(video)
  const background = audioHandoff(video, audio)
  const { sound } = background
  let software, softwareJob
  const media = () => software || background.media()
  const pause = () => software ? software.pause() : background.pause()
  const line = timeline(video, { wake, seek, media, index: actions.index })
  const touch = gestures($('#surface'), video, {
    volume,
    level, revealLevel,
    media,
    seek,
    fullscreen,
    wake,
    preview: line.showPreview,
    hint,
    available: () => !!item && blank.hidden,
    tap: tapScreen, jump: gestureSkip, clearSkips,
  })
  let item = null,
    source = '',
    generation = 0,
    position = 0,
    history = [],
    loop = false,
    speed = 1,
    proxy = false
  // Only remember a successful route for this exact source object. Distinct
  // recordings can share a filename, size and modification date.
  const routes = new WeakMap()
  let resumeOnReady = false
  let method = 'native', retried = false, streamController, loadingTimer
  const loading = $('#openingMedia')
  function opening(label = '') {
    clearTimeout(loadingTimer)
    loading.hidden = true
    if (!label) return
    loading.querySelector('span').textContent = label
    loadingTimer = setTimeout(() => { loading.hidden = false }, 400)
  }
  function route(name) {
    method = name
    stage.dataset.playback = name
    $('.audioOnly').classList.toggle('sampleSlides', name === 'slides')
  }
  let sleeping,
    feedbackTimer,
    tick,
    job,
    frameRequest = Promise.resolve()
  const playing = () => !media().paused
  function hint(text, duration = 1000) {
    $('#feedback').textContent = text
    $('#feedback').hidden = false
    clearTimeout(feedbackTimer)
    feedbackTimer = setTimeout(() => ($('#feedback').hidden = true), duration)
  }
  const gaugeTimers = new Map()
  function level(name, value, maximum) {
    const gauge = document.getElementById(name + 'Gauge')
    gauge.style.setProperty('--fill', (100 * value / maximum) + '%')
    gauge.querySelector('b').textContent = Math.round(100 * value) + '%'
  }
  function revealLevel(name) {
    const gauge = document.getElementById(name + 'Gauge')
    gauge.hidden = false
    clearTimeout(gaugeTimers.get(name))
    gaugeTimers.set(name, setTimeout(() => { gauge.hidden = true }, 600))
  }
  function wake() {
    stage.classList.remove('sleep')
    clearTimeout(sleeping)
    sleeping = setTimeout(() => {
      if (
        item &&
        !stage.classList.contains('bars') &&
        !document.querySelector('dialog[open],:popover-open')
      )
        stage.classList.add('sleep')
    }, 2650)
  }
  function clearSkips() {
    nextSkip.hidden = true
    trail.replaceChildren()
  }
  function gestureSkip(seconds, next) {
    if (!item || !source || !blank.hidden) return
    const side = seconds < 0 ? 'left' : 'right'
    if (nextSkip.dataset.side !== side) clearSkips()
    seek(media().currentTime + seconds)
    const signed = n => (n < 0 ? '−' : '+') + Math.abs(n) + ' s'
    const used = document.createElement('span')
    used.className = 'usedSkip'
    used.dataset.side = side
    used.textContent = signed(seconds)
    trail.append(used)
    used.addEventListener('animationend', () => used.remove(), {once:true})
    nextSkip.dataset.side = side
    nextSkip.textContent = 'Next ' + signed(next)
    nextSkip.hidden = false
  }
  function togglePlayback() {
    touch.cancelInput()
    if (item && blank.hidden) hint(playing() ? 'Paused' : 'Play', 400)
    return playing() ? pause() : play()
  }
  function tapScreen() {
    if (!item || !blank.hidden) return
    actions.screen.onPlayerTap()
    togglePlayback()
  }
  function controls() {
    stage.classList.toggle('isPlaying', playing())
    stage.classList.toggle('hasMedia', !!item && blank.hidden)
    const label = playing() ? 'Pause' : 'Play'
    const play = $('#transport .play')
    play.title = label + ' (Space)'
    play.setAttribute('aria-label', label)
    play.classList.toggle('playing', playing())
    play.innerHTML = icon(label.toLowerCase())
    btn('undo').disabled = !history.length
    btn('ab').classList.toggle('on', loop)
    btn('speed').textContent = speed + '×'
    const layout = $('#transport [data-act=layout]')
    layout.title = $('#player').classList.contains('focus') ? 'Show controls and tabs' : 'Focus on video'
    layout.setAttribute('aria-label', layout.title)
    const full = btn('full')
    full.title = document.fullscreenElement ? 'Leave fullscreen (F)' : 'Fullscreen (F)'
    full.setAttribute('aria-label',full.title)
    full.innerHTML = icon(document.fullscreenElement ? 'minimize' : 'maximize')
    const meta = []
    if (item) {
      if (method === 'software') meta.push('Software playback')
      else if (method === 'slides') meta.push('Sample · Audio and stills')
      else if (method === 'stream') meta.push('Compatibility playback')
      else if (proxy) meta.push('Listen only')
      else meta.push(item.name.split('.').pop().toUpperCase())
      if (video.videoHeight) meta.push(video.videoHeight + 'p')
      if (video.videoHeight && item.frameDuration) meta.push(+(1 / item.frameDuration).toFixed(2) + ' fps')
    }
    $('#spec').textContent = meta.join('  ·  ')
    wake()
  }
  function volume(value, show = true) {
    if (item && show) revealLevel('volume')
    video.volume = clamp(value, 0, 1)
    video.muted = !value
    volumeUI()
  }
  function volumeUI() {
    const value = video.muted ? 0 : video.volume
    level('volume', value, 1)
    $('#volume').value = value
    $('#volume').style.setProperty('--vol', value * 100 + '%')
    btn('mute').innerHTML = icon(value ? 'volume-2' : 'volume-x')
  }
  $('#volume').oninput = (e) => volume(+e.target.value)
  video.onvolumechange = volumeUI
  function focus(force = !$('#player').classList.contains('focus')) {
    if (actions.playerInstance) force = true
    if (!force && document.fullscreenElement === stage) document.exitFullscreen().catch(() => {})
    $('#player').classList.toggle('focus', force)
    if (force) {
      stage.classList.remove('showSeek')
      window.scrollTo(0,0)
    }
    controls()
  }
  function mode(bars) {
    stage.classList.toggle('bars', bars)
    wake()
  }
  async function fullscreen() {
    if (document.fullscreenElement) return document.exitFullscreen()
    if ($('#player').classList.contains('focus') && actions.screen.supported()) return actions.screen.toggle()
    if (stage.requestFullscreen) {
      try {
        await stage.requestFullscreen()
        return
      } catch {}
    }
    focus()
  }
  function closeSource() {
    generation++
    releaseSoftware()
    streamController?.abort()
    streamController = null
    job?.abort()
    opening()
    route('native')
    retried = false
    cancelAnimationFrame(tick)
    background.reset()
    video.removeAttribute('src')
    video.removeAttribute('poster')
    video.load()
    if (source.startsWith('blob:')) URL.revokeObjectURL(source)
    source = ''
    proxy = false
    audio.resetSource()
    $('.audioOnly').hidden = true
    $('#buffer').style.width = '0%'
    clearTimeout(feedbackTimer)
    $('#feedback').hidden = true
    for (const [name,timer] of gaugeTimers) {
      clearTimeout(timer)
      document.getElementById(name + 'Gauge').hidden = true
    }
    touch.reset()
  }
  function message(title, body, buttons) {
    if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {})
    blank.hidden = false
    blank.innerHTML =
      '<h2>' +
      esc(title) +
      '</h2><p>' +
      esc(body) +
      '</p><div class="flex">' +
      buttons
        .map(
          ([label], i) => '<button class="' + (i ? 'secondary' : 'primary') + '">' + esc(label) + '</button>',
        )
        .join('') +
      '</div>'
    blank.querySelectorAll('button').forEach((b, i) => (b.onclick = () => run(buttons[i][1])))
  }
  function stop() {
    closeSource()
    item = null
    history = []
    loop = false
    line.render(null)
    controls()
    $('#title').textContent = ''
    const count = actions.resumeCount()
    const queued = actions.queued()
    message(queued ? 'Playback stopped' : 'Queuevid',
      queued ? 'Choose a recording or open another file.' :
        count ? 'Your previous queue is ready to resume.' : 'Open a file or folder to start watching.',
      [
        ...(count ? [['Resume session (' + count + ')', actions.resumeSession]] : []),
        ...(queued ? [['Play queue', actions.restart]] : []),
        ['Open media', actions.open],
        ['Folders', actions.sources],
      ])
    if (!queued) {
      const heading = blank.querySelector('h2')
      heading.className = 'brandTitle'
      heading.insertAdjacentHTML('afterbegin', '<img src="./assets/icon-96.png" alt="">')
    }
  }
  function load(next, start = 0, autoplay = false, file = next.file) {
    prioritizePlayback(350)
    const same = next === item
    const view = same && touch.snapshot()
    closeSource()
    if (view) touch.restore(view)
    if (!same && item) {
      if (item.linkedPath && !item.offline) item.file = null
    }
    item = next
    resumeOnReady = autoplay
    proxy = file !== next.file
    if (!same) {
      history = []
      loop = false
    }
    position = start
    if (!actions.independent) item.position = position
    blank.hidden = true
    $('#title').textContent = item.title
    video.poster = item.poster || item.thumbs?.[0]?.url || ''
    line.render(item)
    controls()
    if (actions.software() && (file?.size || item.demo != null) && !proxy)
      return useSoftware(start,autoplay)
    if (!file && item.demo != null) {
      return openNative(null, new URL('./assets/sample-' + item.demo + '.webm', document.baseURI).href)
    }
    if (!file) {
      message('Reconnect media', 'Choose the original file to restore your position and review notes.', [
        ['Reconnect', () => actions.connect(item)],
        ['Open media', actions.open],
      ])
      return
    }
    if (!file.size) return unavailable('This file is empty. Select a recording that contains media.')
    if (proxy) route('listen')
    if (!proxy && item.demo == null) {
      const routeHint = routes.get(file)
      if (routeHint === 'software') return useSoftware(start, autoplay)
      if (routeHint === 'stream' || (item.track > 0 && !video.audioTracks?.length)) {
        compatibility()
        return
      }
    }
    openNative(file)
  }
  function openNative(file, directURL = '') {
    const old = source
    source = directURL || file?.queuevidURL || URL.createObjectURL(file)
    video.src = source
    if (old.startsWith('blob:')) URL.revokeObjectURL(old)
    if (file) background.source(file, proxy ? 0 : item.track || 0, position)
    video.playbackRate = speed
    if (resumeOnReady) play()
  }
  function play() {
    if (!item) return actions.restart()
    resumeOnReady = true
    if (streamController && method === 'native' && (!source || video.error)) return
    if (method === 'software' && !software) return load(item, item.position || 0, true)
    if (!source && item.file) return
    if (!source) return actions.connect(item)
    if (loop && outside(media().currentTime)) media().currentTime = item.markIn || 0
    if (software) return software.play()
    background.play()?.catch((error) => {
      if (error.name === 'NotAllowedError') toast('Tap Play to resume.')
    })
  }
  function seek(time, remember = true, previous = media().currentTime) {
    if (!item || !source || !Number.isFinite(time)) return
    time = clamp(time, 0, item.duration || media().duration || 0)
    if (remember && Math.abs(time - previous) > 0.04) {
      history.push(previous)
      if (history.length > 50) history.shift()
    }
    if (loop && outside(time)) setLoop(false)
    prioritizePlayback()
    media().currentTime = time
    if (!actions.independent) item.position = time
    actions.save()
    btn('undo').disabled = !history.length
    line.update()
    wake()
  }
  function undo() {
    if (history.length) seek(history.pop(), false)
    else toast('No earlier seek')
  }
  function skip(seconds) {
    seek(media().currentTime + seconds)
    hint((seconds > 0 ? '+' : '') + seconds + ' s')
  }
  function outside(t) {
    return t < (item.markIn || 0) || t >= (item.markOut ?? item.duration)
  }
  function setLoop(active) {
    if (active && item?.markIn == null && item?.markOut == null) return toast('Set an In or Out point first.')
    loop = !!active
    if (loop && outside(media().currentTime)) seek(item.markIn || 0)
    btn('ab').classList.toggle('on', loop)
  }
  function currentRange() {
    return { start: item.markIn ?? 0, end: item.markOut ?? item.duration }
  }
  function range(start, end) {
    if (!item) return
    item.markIn = start
    item.markOut = end
    if (start == null && end == null) setLoop(false)
    line.marks()
    actions.changed()
  }
  function onClock() {
    const clock = media()
    if (!item || !clock.readyState) return
    if (loop && clock.currentTime >= (item.markOut ?? item.duration)) clock.currentTime = item.markIn || 0
    if (!actions.independent) item.position = clock.currentTime
    if (document.hidden) return
    line.update()
    if (proxy || method === 'slides') {
      const tile = (item.film || item.thumbs || []).findLast((t) => t.time <= clock.currentTime)
      const panel = $('.audioOnly')
      if (tile && panel.dataset.src !== String(tile.time)) {
        panel.dataset.src = tile.time
        panel.style.backgroundImage = 'linear-gradient(#0003,#0005),url("' + tile.url + '")'
      }
    }
  }
  function animate() {
    onClock()
    if (playing() && media() === video) tick = requestAnimationFrame(animate)
  }
  video.onloadedmetadata = () => {
    if (!item || software || video.src !== source) return
    if (Number.isFinite(video.duration) && item.demo == null && method !== 'stream' && (!proxy || !item.duration))
      item.duration = video.duration
    if (position > 0) video.currentTime = clamp(position, 0, item.duration || position)
    const panel = $('.audioOnly')
    panel.hidden = !!video.videoWidth
    panel.style.backgroundImage = ''
    delete panel.dataset.src
    panel.querySelector('strong').textContent = item.title
    video.playbackRate = speed
    if (video.audioTracks?.length && item.track != null)
      Array.from(video.audioTracks).forEach((t, i) => (t.enabled = i === item.track))
    line.render(item)
    controls()
    actions.ready(item)
    if (method === 'native' && !video.videoWidth && !video.error) {
      if (item.demo != null) run(sampleSlides)
      else if (item.file && !item.type?.startsWith('audio/')) run(() => checkMissingTrack('video'))
    }
  }
  video.addEventListener('loadeddata', () => {
    if (!item || video.src !== source || video.error || streamController?.signal.aborted) return
    if (method === 'stream' && item.file) routes.set(item.file,'stream')
    opening()
    if (method === 'slides') onClock()
  })
  video.ontimeupdate = sound.ontimeupdate = onClock
  for (const element of [video, sound]) {
    element.addEventListener('queuevid-clock', () => {
      cancelAnimationFrame(tick)
      controls()
      animate()
    })
  }
  video.onpause = sound.onpause = (event) => {
    if (media() !== event.target) return
    if (!video.error && media().paused && !media().ended && (source || !streamController)) resumeOnReady = false
    cancelAnimationFrame(tick)
    controls()
    actions.changed()
  }
  video.onplay = sound.onplay = (event) => {
    if (!item || media() !== event.target) return
    resumeOnReady = true
    if (item.status === 'Unreviewed') item.status = 'In progress'
    item.opened = Date.now()
    actions.changed()
    controls()
    cancelAnimationFrame(tick)
    animate()
  }
  video.onplaying = sound.onplaying = (event) => {
    if (!item || video.src !== source || media() !== event.target || !playing()) return
    item.watched = Date.now()
    actions.watched(item)
  }
  video.onended = sound.onended = (event) => {
    if (!item || media() !== event.target) return
    if (loop) {
      media().currentTime = item.markIn || 0
      return play()
    }
    actions.ended()
  }
  function unavailable(reason) {
    opening()
    const target = item
    const at = media().currentTime || item?.position || 0
    const options = [['Open media', actions.open]]
    if (target?.file?.size >= 64 && target.demo == null) {
      options.push(['Listen only', () => swapAudio(undefined,true,at)])
      if (method !== 'software') options.push(['Software playback', () => useSoftware(at,true)])
    } else if (target?.demo != null) {
      options.push(['Retry', () => load(target, at, true)])
    }
    message('Cannot play this file', reason, options)
  }
  function releaseSoftware() {
    softwareJob?.abort()
    softwareJob = software = null
    delete stage.dataset.softwareTime
    delete document.documentElement.dataset.softwarePlaying
  }
  function useSoftware(at = media().currentTime || item.position || 0, resume = resumeOnReady) {
    const target = item
    if (!target || method === 'software' || (!target.file && target.demo == null)) return
    const previous = source
    const current = ++generation
    streamController?.abort()
    streamController = null
    job?.abort()
    background.reset()
    cancelAnimationFrame(tick)
    route('software')
    source = 'software'
    video.removeAttribute('src')
    video.load()
    if (previous.startsWith('blob:')) URL.revokeObjectURL(previous)
    const panel = $('.audioOnly')
    panel.hidden = true
    blank.hidden = true
    const canvas = $('#softwareVideo')
    canvas.style.transform = video.style.transform
    canvas.style.filter = video.style.filter
    opening('Opening media…')
    softwareJob = new AbortController()
    const signal = softwareJob.signal
    const live = () => !signal.aborted && current === generation
    let watched = false
    software = softwarePlayback({
      video,canvas,mixer:audio,signal,at,speed,track:target.track || 0,file:target.file,demo:target.demo,
      events: {
        ready(info) {
          if (!live()) return
          opening()
          if (target.file && !actions.software()) routes.set(target.file,'software')
          target.duration = info.duration
          panel.hidden = info.video
          panel.style.backgroundImage = ''
          panel.querySelector('strong').textContent = target.title
          line.render(target)
          actions.ready(target)
          controls()
        },
        tick() {
          if (!live()) return
          if (!watched && !software.paused) {
            watched = true
            target.watched = Date.now()
            actions.watched(target)
          }
          stage.dataset.softwareTime = software.currentTime.toFixed(3)
          onClock()
        },
        state(active) {
          if (!live()) return
          resumeOnReady = active
          document.documentElement.dataset.softwarePlaying = String(active)
          if (active) {
            target.opened = Date.now()
            if (target.status === 'Unreviewed') target.status = 'In progress'
          }
          controls()
          actions.changed()
          video.dispatchEvent(new Event('queuevid-clock'))
        },
        ended() {
          if (!live()) return
          if (loop) { software.currentTime = item.markIn || 0; software.play() }
          else actions.ended()
        },
        failed(error) {
          if (!live()) return
          releaseSoftware()
          controls()
          unavailable(/decoder|secure|reopen|refresh/i.test(error.message) ? error.message :
            'No readable audio or video was found. Check that the complete recording is available.')
        }
      }
    })
    controls()
    if (resume) software.play()
  }
  function reloadPlayback() {
    if (!item) return
    const time = media().readyState ? media().currentTime : item.position || 0
    const resume = playing() || (!blank.hidden && !!item.file)
    if (actions.software() && method !== 'software') useSoftware(time,resume)
    else if (!actions.software() && method === 'software') load(item,time,resume)
  }
  // The demos have an independent soundtrack and matching stills. Their
  // playback never starts a converter or asks the user to set up codecs.
  async function sampleSlides() {
    if (method === 'slides' || item?.demo == null) return
    const current = generation
    const name = 'sample-' + item.demo + '.mp3'
    const href = new URL('./assets/' + name, document.baseURI).href
    route('slides')
    let audioFile
    if (location.protocol !== 'file:') {
      try {
        const response = await fetch(href)
        if (response.ok) audioFile = new File([await response.blob()],name,{type:'audio/mpeg'})
      } catch {}
    }
    if (generation !== current) return
    position = video.readyState ? video.currentTime : item.position || 0
    background.reset()
    openNative(audioFile, audioFile ? '' : href)
  }
  // Chromium sometimes accepts a container but silently drops one stream
  // (for example HEVC video with playable AAC audio).
  async function checkMissingTrack(kind) {
    const current = generation
    const file = item.file
    let input
    try {
      const media = await import('./mediabunny.mjs')
      input = new media.Input({formats:media.ALL_FORMATS,source:bridge.mediaSource(file,media)})
      const track = kind === 'video' ? await input.getPrimaryVideoTrack() : await input.getPrimaryAudioTrack()
      if (!track || current !== generation || method !== 'native' || video.error || !video.readyState) return
      if (kind === 'video' ? !video.videoWidth : video.webkitAudioDecodedByteCount === 0) compatibility()
    } catch {} finally { input?.dispose() }
  }
  video.addEventListener('playing', () => {
    if (method !== 'native' || !item?.file || item.demo != null || !video.videoWidth ||
        video.webkitAudioDecodedByteCount !== 0) return
    const current = generation
    setTimeout(() => {
      if (current === generation && method === 'native' && !video.paused && video.webkitAudioDecodedByteCount === 0)
        run(() => checkMissingTrack('audio'))
    },900)
  })

  function compatibility() {
    if (!item?.file || streamController || method !== 'native') return
    if (item.file.size < 64) return unavailable('The file is too short to contain a readable recording.')
    const current = generation, target = item
    const controller = new AbortController()
    streamController = controller
    const signal = controller.signal
    const at = () => video.readyState ? video.currentTime : target.position || position || 0
    const valid = () => generation === current && !signal.aborted
    opening('Opening media…')
    function failed(error) {
      if (!valid()) return
      controller.abort()
      streamController = null
      opening()
      if (!video.error && method === 'native' && video.readyState) {
        toast('Playing the tracks available on this device.')
        return
      }
      if (method === 'stream' || /WebM streaming|streaming playback|decoder did not respond/i.test(error.message))
        return useSoftware(at(),resumeOnReady)
      routes.delete(target.file)
      const reason = /decoder|secure|reopen|refresh/i.test(error?.message) ? error.message :
        'This recording has no readable stream. Check the original file or try another playback method.'
      unavailable(reason)
    }
    streamFile({
      video, file:target.file, track:target.track || 0, position:at, signal, failed,
      attach(mediaSource,duration) {
        if (!valid()) return
        position = clamp(at(),0,Math.max(0,duration-.05))
        target.duration = duration
        const resume = resumeOnReady || (video.readyState > 0 && !video.paused)
        background.reset()
        route('stream')
        if (source.startsWith('blob:')) URL.revokeObjectURL(source)
        source = URL.createObjectURL(mediaSource)
        video.src = source
        video.playbackRate = speed
        background.source(target.file,target.track || 0,position)
        if (resume) play()
        controls()
      }
    }).catch(failed)
  }

  loading.querySelector('button').onclick = () => {
    if (software && !software.readyState) {
      releaseSoftware()
      return unavailable('Opening cancelled. Choose another recording or retry.')
    }
    if (streamController && (method === 'native' || video.readyState < 2)) {
      streamController.abort()
      streamController = null
    }
    job?.abort()
    opening()
    if (!software && (video.error || video.readyState < 2) && blank.hidden) unavailable('Opening cancelled. Choose another recording or retry.')
  }
  video.onerror = () => {
    const error = video.error
    if (!error || !source || !item || software || video.src !== source) return
    if (item.demo != null) {
      if (method === 'slides') return useSoftware()
      run(sampleSlides)
      return
    }
    if (method === 'stream') return useSoftware()
    if (method !== 'native') {
      streamController?.abort()
      streamController = null
      return unavailable('This recording could not be decoded. Try a different playback method.')
    }
    if (streamController) return
    if (!retried && item.file?.size && !item.file.queuevidURL) {
      retried = true
      // A stale file handle is an access problem. Retry a fresh, untyped
      // view of the bytes so a misleading file extension cannot force decoding.
      const current = generation
      const file = item.file
      const at = video.currentTime || item.position || 0
      file.slice(0,32).arrayBuffer().then(() => {
        if (current !== generation || !video.error) return
        position = at
        // An untyped source has already been sniffed. Do not try identical bytes twice.
        if (!file.type) return compatibility()
        openNative(file.slice(0,file.size,''))
      }, () => {
        if (current === generation) unavailable('The original file can no longer be read. Open it again from its folder.')
      })
      return
    }
    if (error.code === 1 || error.code === 2) {
      return useSoftware()
    }
    compatibility()
  }
  async function frameAt(time, dir) {
    const target = item
    if (!target?.file) return time
    if (software) return clamp(time+dir/12,0,item.duration)
    if (!video.videoWidth && !proxy) return clamp(time + dir * 0.01, 0, item.duration)
    const stamps = await frameTimes(target.file)
    if (stamps.length) {
      let low = 0,
        high = stamps.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (stamps[middle] <= time + 0.00005) low = middle + 1
        else high = middle
      }
      const index = Math.max(0, low - 1 + dir)
      return stamps[index] ?? target.duration
    }
    if (await bridge.available()) return bridge.frameAt(target, time, dir)
    return clamp(time + dir * (target.frameDuration || 1 / 30), 0, target.duration)
  }
  function step(direction) {
    if (!item?.file) return
    const id = generation
    pause()
    frameRequest = frameRequest
      .then(async () => {
        if (id !== generation) return
        const time = await frameAt(media().currentTime, direction)
        if (id === generation) {
          seek(Math.min(time + 0.0001, item.duration - 0.0001), false)
          hint(fmt(time, true))
        }
      })
      .catch(report)
  }
  async function mark(isIn) {
    if (!item?.file) return toast('Open a file first.')
    const id = generation
    const time = media().currentTime
    const point = await frameAt(time, isIn ? 0 : 1)
    if (id !== generation) return
    if (isIn) {
      if (point >= item.duration) return toast('Choose a frame before the end.')
      range(point, point >= (item.markOut ?? Infinity) ? null : item.markOut)
    } else {
      if (point <= (item.markIn ?? 0)) return toast('Choose an Out point after In.')
      range(item.markIn, point)
    }
    hint((isIn ? 'In  ' : 'Out  ') + fmt(point, true))
  }
  async function swapAudio(track, resume, requested) {
    if (!item?.file) return
    if (proxy && track === undefined) {
      if (!video.audioTracks?.length) item.track = 0
      return load(item, video.currentTime, playing())
    }
    const target = item,
      id = generation
    const selected = track ?? item.track ?? 0
    job?.abort()
    job = new AbortController()
    toast('Preparing the audio track…')
    const file = await listen({ ...target, file: target.file, track: selected }, job.signal)
    if (id !== generation) return
    target.track = selected
    load(target, requested ?? video.currentTime, resume ?? playing(), file)
    toast('Audio ready')
  }
  async function chooseTrack() {
    if (!item?.file) return
    const list = await tracks(item)
    const native = video.audioTracks?.length === list.length
    const box = modal(
      'Audio tracks',
      '<p>' +
        (list.length
          ? native
            ? 'Select a track for playback.'
            : 'Choose a track for fast audio-only review.'
          : 'No audio track found.') +
        '</p>' +
        list
          .map(
            (track) =>
              '<button class="option">' +
              icon(track.index === (item.track || 0) ? 'check' : 'audio-lines') +
              esc(track.name) +
              '</button>',
          )
          .join(''),
    )
    box.querySelectorAll('.option').forEach(
      (b, i) =>
        (b.onclick = () => {
          box.close()
          if (native) {
            item.track = i
            Array.from(video.audioTracks).forEach((track, j) => (track.enabled = j === i))
            background.source(item.file, i)
            actions.changed()
          } else run(() => swapAudio(i))
        }),
    )
  }
  function speedMenu(el) {
    popup(el, [
      ...[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4].map((rate) => [
        speed === rate ? 'check' : 'gauge',
        rate + '×',
        () => setSpeed(rate),
        speed === rate ? 'on' : '',
      ]),
      '-',
      [
        video.preservesPitch ? 'check' : 'audio-lines',
        'Preserve pitch',
        () => (video.preservesPitch = !video.preservesPitch),
      ],
    ])
  }
  function setSpeed(rate) {
    speed = rate
    if (software) software.playbackRate = rate
    video.playbackRate = speed
    actions.save()
    btn('speed').textContent = speed + '×'
  }
  function more(el) {
    popup(el, [
      actions.canPop() && !actions.playerInstance && ['arrow-up','Pop out player',actions.popOut],
      actions.canPop() && ['plus','New player window',actions.newPlayer],
      actions.hasHost() && ['list-video','Show original window',actions.parentLists],
      actions.linked() && ['arrow-down','Dock player',actions.dockPlayer],
      matchMedia('(max-width:580px)').matches && ['skip-back', 'Previous file', () => btn('prev').click()],
      matchMedia('(max-width:580px)').matches && ['skip-forward', 'Next file', () => btn('next').click()],
      [
        'list-restart',
        'Restart file',
        () => {
          seek(0)
          play()
        },
      ],
      ['square', 'Stop and close', actions.stop],
      ['undo-2', 'Undo seek', undo],
      ['bookmark-plus', 'Add note', actions.note],
      ['repeat', actions.repeatLabel(), actions.repeat],
      ['gauge', 'Playback speed', () => speedMenu(el)],
      ['step-back', 'Previous frame', () => step(-1)],
      ['step-forward', 'Next frame', () => step(1)],
      ['sliders-vertical', 'EQ & channel mixer', () => audio.open()],
      [proxy ? 'film' : 'audio-lines', proxy ? 'Return to video' : 'Listen only', swapAudio],
      ['list-music', 'Audio tracks', chooseTrack],
      '-',
      ['zoom-in', 'Zoom in', () => touch.zoom(0.25)],
      ['zoom-out', 'Zoom out', () => touch.zoom(-0.25)],
      ['expand', 'Fit picture', () => { touch.fit(); hint('Zoom 100%', 600) }],
      [
        'sun',
        'Brightness',
        () => {
          const box = modal(
            'Brightness',
            '<input aria-label="Brightness" style="width:100%" type="range" min=".25" max="2" step=".05" value="' +
              touch.getBrightness() +
              '">',
          )
          box.querySelector('input').oninput = (e) => { touch.brightness(+e.target.value); revealLevel('brightness') }
        },
      ],
      document.pictureInPictureEnabled && video.videoWidth
        ? [
            'picture-in-picture-2',
            'Picture in picture',
            () =>
              document.pictureInPictureElement
                ? document.exitPictureInPicture()
                : video.requestPictureInPicture(),
          ]
        : null,
      [
        'panel-right',
        $('#player').classList.contains('focus') ? 'Show controls and tabs' : 'Focus on video',
        actions.layout,
      ],
      ['settings', 'Player settings', actions.settings],
    ])
  }
  function refresh(thumbnails = false) {
    if (!item) return
    line.render(item)
    if (!thumbnails) controls()
    else if (item.frameDuration && video.videoHeight && !$('#spec').textContent.includes('fps'))
      $('#spec').textContent += '  ·  ' + Number((1 / item.frameDuration).toFixed(2)) + ' fps'
  }
  const showSeek = () => { stage.classList.add('showSeek'); wake() }
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button,input,[data-controls]')) touch.cancelInput()
    showSeek()
  })
  stage.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') showSeek()
    else wake()
  })
  stage.addEventListener('pointerenter', e => { if(e.pointerType === 'mouse') showSeek() })
  stage.addEventListener('keydown', showSeek)
  document.addEventListener('fullscreenchange', controls)
  const hidden = () => {
    if (software && !actions.background() && (document.hidden || document.documentElement.dataset.nativeHidden === 'true')) pause()
  }
  document.addEventListener('visibilitychange',hidden)
  document.addEventListener('queuevid-visibilitychange',hidden)
  function advanced(open = advancedPanel.hidden) {
    advancedPanel.hidden = !open
    for (const button of document.querySelectorAll('[data-act=advanced]')) {
      button.setAttribute('aria-expanded', String(open))
    }
    wake()
  }
  volumeUI()
  return {
    video,
    advanced,
    pictureView: () => ({...touch.snapshot(),advanced:!advancedPanel.hidden,film:btn('film').getAttribute('aria-expanded')==='true'}),
    restorePicture(view) {
      touch.restore(view)
      line.toggleFilm(!!view.film)
      advanced(view.advanced)
    },
    reloadPlayback,
    background,
    media,
    pause,
    audio,
    load,
    stop,
    play,
    seek,
    undo,
    volume,
    skip,
    focus,
    mode,
    step,
    refresh,
    setLoop,
    range,
    currentRange,
    playing,
    active: () => item,
    getSpeed: () => speed,
    setSpeed,
    commands: {
      play: togglePlayback,
      back: () => skip(-10),
      forward: () => skip(10),
      full: fullscreen,
      layout: () => focus(),
      mixer: () => audio.open(),
      mute: () => { video.muted = !video.muted; volumeUI(); revealLevel('volume') },
      speed: speedMenu,
      more,
      frameBack: () => step(-1),
      frameNext: () => step(1),
      undo,
      film: () => line.toggleFilm(),
      markIn: () => mark(true),
      markOut: () => mark(false),
      clearRange: () => range(null, null),
      ab: () => setLoop(!loop),
    },
  }
}
