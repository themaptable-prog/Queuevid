const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const controls = 'button, input, select, textarea, a, [data-controls]'

export function gestures(surface, video, actions) {
  const pointers = new Map()
  let scale = 1
  let light = 1
  let panX = 0
  let panY = 0
  let drag = null
  let clickTimer = null

  function render() {
    // Clamp to the actual picture, so portrait videos in a wide viewport
    // stay centred until their scaled image fills the available width.
    const width = video.clientWidth
    const height = video.clientHeight
    const aspect = video.videoWidth / video.videoHeight || width / height
    if (width && height) {
      const overflowX = Math.max(0, Math.min(width, height * aspect) * scale - width)
      const overflowY = Math.max(0, Math.min(height, width / aspect) * scale - height)
      panX = clamp(panX, -overflowX / 2, overflowX / 2)
      panY = clamp(panY, -overflowY / 2, overflowY / 2)
    }
    video.style.transform = scale === 1 ? '' : 'translate(' + panX + 'px,' + panY + 'px) scale(' + scale + ')'
    document.getElementById('softwareVideo').style.transform = video.style.transform
    surface.style.cursor = scale > 1 ? 'grab' : ''
  }

  function centre(point) {
    const box = surface.getBoundingClientRect()
    return { x: point.x - box.left - box.width / 2, y: point.y - box.top - box.height / 2 }
  }

  function transform(target, anchor, start) {
    scale = clamp(target, 1, 5)
    const ratio = scale / start.scale
    panX = anchor.x - (start.x - start.panX) * ratio
    panY = anchor.y - (start.y - start.panY) * ratio
    render()
    actions.hint('Zoom ' + Math.round(scale * 100) + '%')
  }

  function zoom(delta, anchor = { x: 0, y: 0 }) {
    transform(scale + delta, anchor, { ...anchor, scale, panX, panY })
  }

  function brightness(value) {
    light = clamp(value, 0.25, 2)
    document.querySelector('#playerMeters label:last-child meter').value = light
    video.style.filter = light === 1 ? '' : 'brightness(' + light + ')'
    document.getElementById('softwareVideo').style.filter = video.style.filter
  }

  function fit() {
    scale = 1
    panX = panY = 0
    render()
  }

  function reset() {
    clearTimeout(clickTimer)
    clickTimer = null
    if (drag?.kind === 'seek') actions.preview(null)
    drag = null
    pointers.clear()
    fit()
    brightness(1)
  }

  function pinch() {
    const [a, b] = pointers.values()
    return {
      ...centre({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    }
  }

  function startDrag(point, kind) {
    drag = {
      x: point.x,
      y: point.y,
      kind,
      panX,
      panY,
      light,
      volume: video.muted ? 0 : video.volume,
      time: actions.media().currentTime,
    }
  }

  surface.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest(controls) || pointers.size >= 2) return
    surface.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
    if (pointers.size === 1) {
      startDrag(event, 'tap')
    } else {
      if (drag.kind === 'seek') actions.preview(null)
      drag = { ...pinch(), kind: 'pinch', scale, panX, panY }
    }
  })

  surface.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) {
      if (event.pointerType === 'mouse' && !event.target.closest(controls)) actions.wake()
      return
    }
    pointers.set(event.pointerId, event)
    actions.wake()
    if (drag.kind === 'pinch') {
      const current = pinch()
      transform((drag.scale * current.distance) / drag.distance, current, drag)
      return
    }
    const dx = event.x - drag.x
    const dy = drag.y - event.y
    const box = surface.getBoundingClientRect()
    if (drag.kind === 'tap') {
      if (Math.hypot(dx, dy) < 8) return
      if (scale > 1) drag.kind = 'pan'
      else if (Math.abs(dx) > Math.abs(dy)) drag.kind = 'seek'
      else drag.kind = drag.x < box.left + box.width / 2 ? 'brightness' : 'volume'
    }
    if (drag.kind === 'pan') {
      panX = drag.panX + dx
      panY = drag.panY - dy
      render()
    } else if (drag.kind === 'seek') {
      if (!Number.isFinite(actions.media().duration)) return
      const span = Math.min(actions.media().duration, 90)
      drag.position = clamp(drag.time + (dx / box.width) * span, 0, actions.media().duration)
      actions.preview(drag.position)
    } else if (drag.kind === 'brightness') {
      brightness(drag.light + (dy / box.height) * 1.75)
      actions.hint('Brightness ' + Math.round(light * 100) + '%')
    } else if (drag.kind === 'volume') {
      const volume = clamp(drag.volume + dy / box.height, 0, 1)
      actions.volume(volume)
      actions.hint('Volume ' + Math.round(volume * 100) + '%')
    }
  })

  function finish(event) {
    if (!pointers.delete(event.pointerId)) return
    if (pointers.size) {
      // Keep panning with the remaining finger without triggering a tap,
      // even if the pinch ended at the minimum zoom.
      startDrag(pointers.values().next().value, 'pan')
      return
    }
    const ended = drag
    drag = null
    if (ended.kind === 'seek') actions.preview(null)
    if (event.type !== 'pointerup') return
    if (ended.kind === 'seek' && ended.position !== undefined) actions.seek(ended.position)
    if (ended.kind !== 'tap') return
    if (actions.immediate || event.pointerType !== 'mouse') {
      actions.tap()
    } else if (clickTimer) {
      clearTimeout(clickTimer)
      clickTimer = null
      actions.fullscreen()
    } else {
      clickTimer = setTimeout(() => {
        clickTimer = null
        actions.tap()
      }, 240)
    }
  }

  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(event, finish)
  }
  // A touch that reveals the overlay can generate a second, synthetic click
  // on the button that just appeared under the finger. Actual controls still
  // receive their normal click when the touch started on a button.
  surface.addEventListener('touchend', (event) => {
    if (event.cancelable && !event.target.closest(controls)) event.preventDefault()
  }, { passive: false })
  surface.addEventListener(
    'wheel',
    (event) => {
      if (event.target.closest(controls) || !event.deltaY) return
      event.preventDefault()
      actions.wake()
      zoom(event.deltaY > 0 ? -0.25 : 0.25, centre(event))
    },
    { passive: false },
  )
  new ResizeObserver(render).observe(video)
  video.addEventListener('loadedmetadata', render)
  return { fit, zoom, reset, brightness, getZoom: () => scale, getBrightness: () => light }
}
