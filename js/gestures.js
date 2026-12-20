const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const controls = 'button, input, select, textarea, a, [data-controls]'

export function gestures(surface, video, actions) {
  const picture = surface.querySelector('#picture')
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
    const width = picture.clientWidth
    const height = picture.clientHeight
    const canvas = picture.querySelector('canvas')
    const aspect = (!canvas.hidden && canvas.width / canvas.height) || video.videoWidth / video.videoHeight || width / height
    if (width && height) {
      const overflowX = Math.max(0, Math.min(width, height * aspect) * scale - width)
      const overflowY = Math.max(0, Math.min(height, width / aspect) * scale - height)
      panX = clamp(panX, -overflowX / 2, overflowX / 2)
      panY = clamp(panY, -overflowY / 2, overflowY / 2)
    }
    const readout = document.getElementById('zoomReadout')
    readout.hidden = scale === 1
    readout.textContent = 'Zoom ' + Math.round(scale * 100) + '%'
    picture.style.transform = scale === 1 ? '' : 'translate(' + panX + 'px,' + panY + 'px) scale(' + scale + ')'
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
    picture.style.filter = light === 1 ? '' : 'brightness(' + light + ')'
    actions.level('brightness', light, 2)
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
    const transportButton = event.target.closest('#pictureTransport button')
    if (event.button !== 0 || (event.target.closest(controls) && !transportButton) || pointers.size >= 2) return
    if (!transportButton) surface.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
    if (pointers.size === 1) {
      startDrag(event, 'tap')
      drag.button = transportButton
    } else {
      if (drag.kind === 'seek') actions.preview(null)
      for (const id of pointers.keys()) surface.setPointerCapture(id)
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
      if (drag.button) surface.setPointerCapture(event.pointerId)
      const side = (drag.x - box.left) / box.width
      if (Math.abs(dy) > Math.abs(dx) && (side < .20 || side > .80)) drag.kind = side < .5 ? 'brightness' : 'volume'
      else if (scale > 1) drag.kind = 'pan'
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
      actions.revealLevel()
    } else if (drag.kind === 'volume') {
      const volume = clamp(drag.volume + dy / box.height, 0, 1)
      actions.volume(volume)
      actions.revealLevel()
    }
  })

  function finish(event) {
    if (event.type === 'lostpointercapture' && surface.hasPointerCapture(event.pointerId)) return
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
    if (ended.button) {
      if (event.pointerType === 'touch') {
        if (ended.button.dataset.act === 'play') actions.onPlayerTap()
        ended.button.click()
      }
      return
    }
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
    if (event.cancelable && (!event.target.closest(controls) || event.target.closest('#pictureTransport button'))) event.preventDefault()
  }, { passive: false })
  surface.addEventListener(
    'wheel',
    (event) => {
      if ((event.target.closest(controls) && !event.target.closest('#pictureTransport')) || !event.deltaY) return
      event.preventDefault()
      actions.wake()
      zoom(event.deltaY > 0 ? -0.25 : 0.25, centre(event))
    },
    { passive: false },
  )
  new ResizeObserver(render).observe(video)
  video.addEventListener('loadedmetadata', render)
  function snapshot() {
    return { scale, light, panX:panX / (picture.clientWidth || 1), panY:panY / (picture.clientHeight || 1) }
  }
  function restore(view) {
    if (!view) return
    scale = view.scale
    panX = view.panX * picture.clientWidth
    panY = view.panY * picture.clientHeight
    brightness(view.light)
    render()
  }
  return { fit, zoom, reset, brightness, snapshot, restore, getZoom: () => scale, getBrightness: () => light }
}
