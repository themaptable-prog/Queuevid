import { $, btn, icon, esc, fmt, toast, clamp, run, popup, modal, report } from './ui.js'
import { gestures } from './gestures.js'
import { createAudio } from './audio.js'
import { audioHandoff } from './background.js'
import { timeline } from './timeline.js'
import { frameTimes, prioritizePlayback } from './analysis.js'
import * as bridge from './bridge.js'
import {installed, decode} from './codecs.js'
import { listen, tracks } from './listen.js'

export function player(actions) {
  const stage = $('#stage'),
    video = $('#video'),
    jumps = $('#jumps'),
    blank = $('#blank')
  const audio = createAudio(video)
  const background = audioHandoff(video, audio)
  const { media, pause, sound } = background
  const line = timeline(video, { wake, seek, index: actions.index })
  const touch = gestures($('#surface'), video, {
    volume,
    seek,
    fullscreen,
    wake,
    preview: line.showPreview,
    hint,
    tap: tapScreen,
  })
  let item = null,
    source = '',
    generation = 0,
    position = 0,
    history = [],
    loop = false,
    speed = 1,
    proxy = false
  let resumeOnReady = false
  let sleeping,
    feedbackTimer,
    tick,
    job,
    tapTimer,
    frameRequest = Promise.resolve()
  const playing = () => !media().paused
  function hint(text) {
    $('#feedback').textContent = text
    $('#feedback').hidden = false
    clearTimeout(feedbackTimer)
    feedbackTimer = setTimeout(() => ($('#feedback').hidden = true), 1000)
  }
  function wake() {
    stage.classList.remove('sleep')
    clearTimeout(sleeping)
    sleeping = setTimeout(() => {
      if (
        playing() &&
        !stage.classList.contains('bars') &&
        jumps.hidden &&
        !document.querySelector('dialog[open],:popover-open')
      )
        stage.classList.add('sleep')
    }, 2650)
  }
  function tapScreen() {
    if (!item || !blank.hidden) return
    wake()
    jumps.hidden = !jumps.hidden
    clearTimeout(tapTimer)
    if (!jumps.hidden) tapTimer = setTimeout(() => (jumps.hidden = true), 3500)
  }
  function controls() {
    const label = playing() ? 'Pause' : 'Play'
    const play = $('#transport .play')
    play.title = label + ' (Space)'
    play.setAttribute('aria-label', label)
    play.classList.toggle('playing', playing())
    play.innerHTML = icon(label.toLowerCase())
    const bank = (sign) =>
      '<div class="bank">' +
      [5, 10, 15, 30]
        .map((n) => '<button data-skip="' + sign * n + '">' + (sign > 0 ? '+' : '−') + n + '</button>')
        .join('') +
      '</div>'
    jumps.innerHTML =
      bank(-1) + '<button data-act="play" title="' + label + '">' + play.innerHTML + '</button>' + bank(1)
    btn('undo').disabled = !history.length
    btn('ab').classList.toggle('on', loop)
    btn('speed').textContent = speed + '×'
    btn('layout').innerHTML = icon($('#player').classList.contains('focus') ? 'shrink' : 'panel-right')
    btn('layout').title = $('#player').classList.contains('focus')
      ? 'Show controls and tabs'
      : 'Focus on video'
    btn('full').innerHTML = icon(document.fullscreenElement ? 'minimize' : 'maximize')
    const meta = []
    if (item) {
      if (proxy) meta.push('Listen only')
      else if (item.playbackFile) meta.push(item.name.split('.').pop().toUpperCase()+' · FFmpeg')
      else meta.push(item.name.split('.').pop().toUpperCase())
      if (video.videoHeight) meta.push(video.videoHeight + 'p')
      if (video.videoHeight && item.frameDuration) meta.push(+(1 / item.frameDuration).toFixed(2) + ' fps')
    }
    $('#spec').textContent = meta.join('  ·  ')
    wake()
  }
  function volume(value) {
    video.volume = clamp(value, 0, 1)
    video.muted = !value
    volumeUI()
  }
  function volumeUI() {
    const value = video.muted ? 0 : video.volume
    $('#volume').value = value
    $('#volume').style.setProperty('--vol', value * 100 + '%')
    btn('mute').innerHTML = icon(value ? 'volume-2' : 'volume-x')
  }
  $('#volume').oninput = (e) => volume(+e.target.value)
  video.onvolumechange = volumeUI
  function focus(force = !$('#player').classList.contains('focus')) {
    $('#player').classList.toggle('focus', force)
    controls()
  }
  function mode(bars) {
    stage.classList.toggle('bars', bars)
    wake()
  }
  async function fullscreen() {
    if (document.fullscreenElement) return document.exitFullscreen()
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
    job?.abort()
    cancelAnimationFrame(tick)
    background.reset()
    video.removeAttribute('src')
    video.removeAttribute('poster')
    video.load()
    if (source) URL.revokeObjectURL(source)
    source = ''
    proxy = false
    audio.resetSource()
    $('.audioOnly').hidden = true
    $('#buffer').style.width = '0%'
    jumps.hidden = true
    touch.reset()
  }
  function message(title, body, buttons) {
    focus(false)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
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
    message('Playback stopped', 'Open a file or choose an item from your queue.', [
      ['Open media', actions.open],
    ])
  }
  function load(next, start = 0, autoplay = false, file = next.playbackFile || next.file) {
    prioritizePlayback(350)
    const same = next === item
    closeSource()
    if (!same && item) {
      delete item.playbackFile
      if (item.linkedPath && !item.offline) item.file = null
    }
    item = next
    resumeOnReady = autoplay
    proxy = file !== next.file && file !== next.playbackFile
    if (!same) {
      history = []
      loop = false
    }
    position = start
    item.position = position
    blank.hidden = true
    $('#title').textContent = item.title
    video.poster = item.poster || item.thumbs?.[0]?.url || ''
    line.render(item)
    controls()
    if (!file) {
      message('Reconnect media', 'Choose the original file to restore your position and review notes.', [
        ['Reconnect', () => actions.connect(item)],
        ['Open media', actions.open],
      ])
      return
    }
    if (!next.playbackFile && !proxy && /\.(wmv|wma|asf|rm(?:vb)?|vob|divx)$/i.test(next.name)) {
      run(() => preparePlayback(start, autoplay))
      return
    }
    source = URL.createObjectURL(file)
    video.src = source
    background.source(file, proxy || item.playbackFile ? 0 : item.track || 0, start)
    video.playbackRate = speed
    if (!proxy && item.track > 0 && !video.audioTracks?.length) {
      run(() => swapAudio(item.track, autoplay, start))
    } else if (autoplay) play()
  }
  function play() {
    if (!item) return actions.restart()
    if (!source && item.file) return
    if (!source) return actions.connect(item)
    if (loop && outside(media().currentTime)) media().currentTime = item.markIn || 0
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
    item.position = time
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
    item.position = clock.currentTime
    if (document.hidden) return
    line.update()
    if (proxy) {
      const tile = (item.film || item.thumbs || []).findLast((t) => t.time <= item.position)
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
    if (!item || video.src !== source) return
    if (Number.isFinite(video.duration) && item.demo == null && (!proxy || !item.duration))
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
  }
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
    cancelAnimationFrame(tick)
    controls()
    actions.changed()
  }
  video.onplay = sound.onplay = (event) => {
    if (!item || media() !== event.target) return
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
  async function preparePlayback(at, resume, forceWebm = false) {
    const current = generation
    const hasNative = await bridge.available() && (await bridge.setupStatus().catch(()=>({media:true}))).media
    if (!hasNative && !await installed().catch(()=>false)) {
      if(current===generation)message('Install playback codecs', 'Queuevid needs FFmpeg to decode this file.', [
        ['Set up codecs', () => actions.companionInfo(()=>{if(current===generation)run(()=>preparePlayback(at,resume))})],
        ['Listen only', () => swapAudio()]
      ])
      return
    }
    if (current !== generation || !item?.file) return
    job?.abort()
    const controller = new AbortController()
    job = controller
    pause()
    const retry = () => preparePlayback(at, resume, forceWebm)
    message('Preparing '+item.title, 'FFmpeg is creating a playback copy on this device.', [
      ['Cancel', () => controller.abort()]
    ])
    const webm = forceWebm || !video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"')
    try {
      const compatible = await (hasNative ? bridge.transcode(item, controller.signal, webm) : decode(item, controller.signal, webm))
      if (current !== generation || controller.signal.aborted) return
      item.playbackFile = compatible
      item.detailDone = item.thumbsDone = false
      load(item, at, resume, compatible)
    } catch (error) {
      if (current !== generation) return
      const reason = controller.signal.aborted ? 'Preparation cancelled.' : error.message
      message('FFmpeg playback', reason, [['Try again', retry], ['Open media', actions.open]])
    }
  }
  video.onerror = () => {
    if (!source || video.src !== source || !item) return
    const at = video.currentTime || position || 0
    if (!proxy && !item.playbackFile) {
      run(() => preparePlayback(at, resumeOnReady))
      return
    }
    message('This format needs another decoder', 'Choose another playback method.', [
      ['FFmpeg playback', () => preparePlayback(at, true, !!item.playbackFile)],
      ['Listen only', () => swapAudio()]
    ])
  }
  async function frameAt(time, dir) {
    const target = item
    if (!target?.file) return time
    if (!video.videoWidth && !proxy) return clamp(time + dir * 0.01, 0, item.duration)
    const stamps = await frameTimes(target.playbackFile || target.file)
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
        const time = await frameAt(video.currentTime, direction)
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
    const time = video.currentTime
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
    const file = await listen({ ...target, file: target.playbackFile || target.file, track: target.playbackFile ? 0 : selected }, job.signal)
    if (id !== generation) return
    target.track = selected
    load(target, requested ?? video.currentTime, resume ?? playing(), file)
    toast('Audio ready')
  }
  async function chooseTrack() {
    if (!item?.file) return
    const list = await tracks(item.playbackFile ? {...item,file:item.playbackFile} : item)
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
            background.source(item.playbackFile || item.file, i)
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
    video.playbackRate = speed
    actions.save()
    btn('speed').textContent = speed + '×'
  }
  function more(el) {
    popup(el, [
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
      item?.file && ['film', 'Use FFmpeg playback', () => preparePlayback(video.currentTime,playing())],
      '-',
      ['zoom-in', 'Zoom in', () => touch.zoom(0.25)],
      ['zoom-out', 'Zoom out', () => touch.zoom(-0.25)],
      ['expand', 'Fit picture', touch.fit],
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
          box.querySelector('input').oninput = (e) => touch.brightness(+e.target.value)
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
        () => focus(),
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
  stage.addEventListener('pointermove', wake)
  document.addEventListener('fullscreenchange', controls)
  $('#jumps').onclick = (e) => {
    const skipButton = e.target.closest('[data-skip]')
    if (skipButton) {
      skip(+skipButton.dataset.skip)
      clearTimeout(tapTimer)
      tapTimer = setTimeout(() => (jumps.hidden = true), 2800)
    } else jumps.hidden = true
  }
  volumeUI()
  return {
    video,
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
      play: () => (playing() ? pause() : play()),
      back: () => skip(-10),
      forward: () => skip(10),
      full: fullscreen,
      layout: () => focus(),
      mixer: () => audio.open(),
      mute: () => (video.muted = !video.muted),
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
