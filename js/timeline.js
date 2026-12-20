import { $, btn, clamp, esc, fmt, icon, run } from './ui.js'
import { preview } from './analysis.js'

export function timeline(video, actions) {
  const track = $('#track'),
    scrub = $('#scrub'),
    strip = $('#strip'),
    wave = $('#wave')
  let item = null,
    pointer = null,
    hover = null,
    expanded = false
  let fineJob,
    fineTimer,
    lastPaint = -1,
    bars = [],
    stripKey = '',
    waveSource
  const duration = () => item?.duration || 0
  const pct = (t) => clamp(t / (duration() || 1), 0, 1) * 100 + '%'
  const fraction = (el, x) => {
    const box = el.getBoundingClientRect()
    return clamp((x - box.left) / box.width, 0, 1)
  }
  function measure() {
    const width = Math.floor(wave.getBoundingClientRect().width)
    if (!width) return
    const count = Math.floor(width / 3)
    const samples = item?.peaks || []
    bars = []
    for (let i = 0; i < count; i++) {
      const a = Math.floor((i * samples.length) / count)
      const b = Math.max(a + 1, Math.ceil(((i + 1) * samples.length) / count))
      let value = 0
      for (let j = a; j < b; j++) value = Math.max(value, samples[j] || 0)
      bars.push(value)
    }
    const scale = window.devicePixelRatio || 1
    wave.width = width * scale
    wave.height = wave.clientHeight * scale
    wave.getContext('2d').scale(scale, scale)
    waveSource = item?.peaks
    lastPaint = -1
  }
  function draw(position) {
    const progress = clamp(position / (duration() || 1), 0, 1)
    const point = Math.round(progress * bars.length)
    if (lastPaint === point) return
    lastPaint = point
    const ctx = wave.getContext('2d')
    const height = wave.clientHeight
    ctx.clearRect(0, 0, wave.width, wave.height)
    bars.forEach((value, i) => {
      ctx.fillStyle = i < point ? '#ff7058' : '#8a8d99'
      const h = Math.max(2, Math.pow(value, 0.77) * (height - 2))
      ctx.fillRect(i * 3, (height - h) / 2, 2, h)
    })
  }
  function update() {
    const position = hover ?? (actions.media().readyState ? actions.media().currentTime : item?.position || 0)
    $('#player').style.setProperty('--progress', pct(position))
    $('#elapsed').textContent = fmt(position)
    if (!document.hidden) $('#frameClock').textContent = fmt(position, true)
    for (const slider of [track, scrub]) slider.setAttribute('aria-valuenow', position.toFixed(2))
    draw(position)
  }
  function marks() {
    const drawMark = (time, label, tag) =>
      '<button data-time="' +
      time +
      '" class="' +
      tag +
      '" title="' +
      esc(label) +
      '" aria-label="' +
      esc(label) +
      '" style="left:' +
      pct(time) +
      '"></button>'
    let marks = '',
      dots = ''
    const cuts = item?.cuts ?? []
    const distance = duration() / Math.max(1, track.clientWidth / 7)
    let previous = -Infinity
    for (const cut of cuts) {
      if (cut - previous < distance) continue
      marks += drawMark(cut, 'Cut at ' + fmt(cut, true), 'cut')
      previous = cut
    }
    for (const note of item?.notes || []) {
      marks += drawMark(note.time, note.text, 'annot')
      dots += '<span style="left:' + pct(note.time) + '"></span>'
    }
    const start = item?.markIn,
      end = item?.markOut
    const hasIn = start != null,
      hasOut = end != null
    if (hasIn || hasOut)
      marks +=
        '<span class="region" style="left:' +
        pct(start || 0) +
        ';width:' +
        pct((end ?? duration()) - (start || 0)) +
        '"></span>'
    btn('markIn').classList.toggle('on', hasIn)
    btn('markOut').classList.toggle('on', hasOut)
    const info = $('#rangeInfo')
    info.hidden = !hasIn && !hasOut
    track.hidden = !expanded || !item
    $('#timeline').hidden = !item || (!expanded && info.hidden)
    info.innerHTML =
      '<span class="grow ts">' +
      fmt(start || 0, true) +
      ' – ' +
      fmt(end ?? duration(), true) +
      '</span><button data-act="saveRange">' +
      icon('bookmark-plus') +
      'Save range</button><button data-act="clearRange" title="Clear range">' +
      icon('x') +
      '</button>'
    $('#dots').innerHTML = dots
    $('#marks').innerHTML = marks
  }
  function render(next = item) {
    if (item !== next) {
      item = next
      stripKey = ''
      showPreview(null)
      measure()
    }
    track.hidden = !expanded || !item
    $('#timeline').hidden = !item || !expanded
    $('#sharedTools .tools').hidden = !item
    const total = duration()
    const tiles = item?.film || item?.thumbs || []
    const key =
      String(!!item?.film) + '-' + tiles.length + '-' + Math.floor(track.clientWidth / 85) + '-' + total
    if (key !== stripKey) {
      stripKey = key
      strip.hidden = !expanded || !tiles.length
      const count = clamp(Math.floor(track.clientWidth / 82), 5, 20)
      const n = Math.min(tiles.length, count)
      let html = ''
      for (let i = 0; i < n; i++) {
        const tile = tiles[Math.floor((i * tiles.length) / n)]
        const end = tiles[Math.floor(((i + 1) * tiles.length) / n)]?.time ?? total
        const weight = Math.max(0.01, end - tile.time)
        html += '<img draggable="false" alt="" style="flex-grow:' + weight + '" src="' + esc(tile.url) + '">'
      }
      strip.innerHTML = html
      const steps = clamp(Math.floor(track.clientWidth / 93), 3, 12)
      $('#ticks').innerHTML = Array.from(
        { length: steps + 1 },
        (_, i) => '<span>' + fmt((i * total) / steps) + '</span>',
      ).join('')
      $('#duration').textContent = fmt(total)
      for (const slider of [track, scrub]) slider.setAttribute('aria-valuemax', total)
    }
    if (waveSource !== item?.peaks) measure()
    marks()
    update()
  }
  function toggleFilm(force = !expanded) {
    expanded = force
    btn('film').setAttribute('aria-expanded', expanded)
    btn('film').classList.toggle('on', expanded)
    btn('film').dispatchEvent(new Event('timelinechange'))
    stripKey = ''
    render()
    if (!item?.thumbs?.length && item?.file) actions.index(item)
  }
  const box = $('#preview')
  const stage = $('#stage')
  function placePreview() {
    if (hover == null || box.hidden) return
    const width = stage.clientWidth
    const top = scrub.getBoundingClientRect().top - stage.getBoundingClientRect().top
    // Leave room for the timestamp, border and a little space above the scrubber.
    box.toggleAttribute('data-small', width <= 740)
    box.style.setProperty('--preview-width', Math.max(0, width - 22) + 'px')
    box.style.setProperty('--preview-height', Math.max(0, top - 48) + 'px')
    box.style.bottom = (box.parentElement.clientHeight - scrub.offsetTop + 4) + 'px'
    const margin = Math.min(width / 2, box.offsetWidth / 2 + 5)
    const x = scrub.offsetLeft + scrub.clientWidth * hover / (duration() || 1)
    box.style.left = clamp(x, margin, width - margin) + 'px'
  }
  new ResizeObserver(placePreview).observe(stage)
  function showPreview(time) {
    clearTimeout(fineTimer)
    fineJob?.abort()
    hover = time
    update()
    box.hidden = time == null
    if (time == null) return
    actions.wake()
    box.querySelector('time').textContent = fmt(time, true)
    const image = box.querySelector('img')
    const thumbs = item?.film || item?.thumbs || []
    const tile = thumbs.findLast((x) => x.time <= time) || thumbs[0]
    image.hidden = !tile?.url
    if (tile) image.src = tile.url
    const adjacent = box.querySelector('.adjacent')
    adjacent.hidden = !pointer?.lifted || thumbs.length < 2
    if (!adjacent.hidden) {
      const current = thumbs.indexOf(tile)
      const begin = clamp(current - 2, 0, Math.max(0, thumbs.length - 5))
      adjacent.innerHTML = thumbs
        .slice(begin, begin + 5)
        .map(
          (frame) =>
            '<img class="' + (frame === tile ? 'selected' : '') + '" alt="" src="' + esc(frame.url) + '">',
        )
        .join('')
    }
    image.hidden = !adjacent.hidden || !tile?.url
    placePreview()
    if (!item?.file || !video.videoWidth || !adjacent.hidden) return
    fineTimer = setTimeout(() => {
      fineJob = new AbortController()
      preview(item, time, fineJob.signal)
        .then((url) => {
          if (hover === time && url) {
            image.hidden = false
            image.src = url
            placePreview()
          }
        })
        .catch(() => {})
    }, 120)
  }
  for (const el of [track, scrub]) {
    el.addEventListener('pointerdown', (event) => {
      if (!duration() || event.button || pointer) return
      const marker = event.target.closest('[data-time]')
      const current = actions.media().currentTime
      pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        marker,
        current,
        resume: !actions.media().paused,
      }
      el.setPointerCapture(event.pointerId)
      actions.media().pause()
      showPreview(marker ? +marker.dataset.time : fraction(el, event.clientX) * duration())
    })
    el.addEventListener('pointermove', (e) => {
      if (pointer?.id !== e.pointerId) return
      if (Math.abs(e.clientX - pointer.x) > 4) pointer.marker = null
      if (el === scrub && pointer.y - e.clientY > 30) {
        pointer.lifted = true
        if (!expanded) toggleFilm(true)
      }
      if (!pointer.marker) showPreview(fraction(el, e.clientX) * duration())
    })
    function release(event) {
      if (pointer?.id !== event.pointerId) return
      const { marker, resume, current } = pointer
      const target = hover
      pointer = null
      showPreview(null)
      if (event.type === 'pointerup' && target != null) actions.seek(target, true, current)
      if (resume && !marker) run(() => actions.media().play())
    }
    el.addEventListener('pointerup', release)
    el.addEventListener('pointercancel', release)
    el.addEventListener('keydown', (event) => {
      if (event.target.dataset.time && ['Enter', ' '].includes(event.key)) {
        event.preventDefault()
        event.stopPropagation()
        actions.media().pause()
        actions.seek(+event.target.dataset.time)
      }
    })
  }
  new ResizeObserver(() => {
    measure()
    render()
  }).observe(track)
  video.addEventListener('progress', () => {
    $('#buffer').style.width = video.buffered.length
      ? pct(video.buffered.end(video.buffered.length - 1))
      : '0%'
  })
  return { render, update, marks, toggleFilm, showPreview }
}
