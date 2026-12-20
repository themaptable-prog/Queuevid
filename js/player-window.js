import { $, clamp, icon, run } from './ui.js'

// Keep the live video, sound graph and gestures together. Install this wrapper
// once, before opening any source. Changing layout only changes CSS and bounds.
export function playerWindow(player, stage, paneBar, state, save, snap) {
  const frame = document.createElement('div')
  frame.id = 'playerWindow'
  frame.innerHTML = `
    <div class="windowBar" data-controls>
      <div class="windowMove" tabindex="0" role="group" aria-label="Move player with arrow keys" title="Drag or use arrow keys to move the player">
        ${icon('grip-vertical')}Player
      </div>
      <button type="button" class="windowPip" hidden>${icon('picture-in-picture-2')}</button>
      <button type="button" class="windowSnap" title="Snap player above tabs" aria-label="Snap player above tabs">${icon('arrow-down')}</button>
    </div>
    <div class="windowResize" tabindex="0" role="group" title="Drag or use arrow keys to resize" aria-label="Resize player with arrow keys" data-controls></div>`
  stage.before(frame)
  const handle = frame.querySelector('.windowResize')
  handle.before(stage)
  const bar = frame.querySelector('.windowBar')
  const pip = frame.querySelector('.windowPip')
  const video = $('#video')
  frame.querySelector('.windowSnap').onclick = snap

  function updatePip() {
    const active = document.pictureInPictureElement === video
    pip.hidden = !document.pictureInPictureEnabled || !video.requestPictureInPicture ||
      !video.videoWidth || video.disablePictureInPicture || ['software','slides'].includes(stage.dataset.playback)
    pip.setAttribute('aria-pressed', String(active))
    pip.title = active ? 'Return video to Queuevid' : 'Open in picture-in-picture'
    pip.setAttribute('aria-label', pip.title)
  }
  pip.onclick = () => run(() => document.pictureInPictureElement === video
    ? document.exitPictureInPicture() : video.requestPictureInPicture())
  for (const event of ['loadedmetadata', 'resize', 'emptied', 'enterpictureinpicture', 'leavepictureinpicture']) {
    video.addEventListener(event, updatePip)
  }
  new MutationObserver(updatePip).observe(stage, {attributes:true, attributeFilter:['data-playback']})
  updatePip()

  let bounds, current
  const ratio = 16 / 9
  const fraction = (value, fallback) => Number.isFinite(value) ? clamp(value, 0, 1) : fallback

  // Use fractions of the available space so the window stays reachable after a
  // screen change. At either edge make room for the list beside the player.
  function position(point) {
    const { left, top, width, height, preferred, controls } = bounds
    const max = Math.min(width, Math.max(380, (height - controls) * ratio))
    const w = Math.round(clamp(fraction(point.width, preferred / width) * width, 380, max))
    const h = Math.min(Math.round(w / ratio) + controls, height)
    const x = Math.round(fraction(point.x, 1) * (width - w))
    const y = Math.round(fraction(point.y, 0) * (height - h))
    current = { x, y, w, h }
    frame.style.left = left + x + 'px'
    frame.style.top = top + y + 'px'
    frame.style.width = w + 'px'
    frame.style.setProperty('--window-height', h - bounds.toolbar + 'px')
    const start = width - x - w >= 470 ? x + w + 16 : 0
    const end = x >= 470 ? width - x + 16 : 0
    const right = end && (!start || end < start)
    player.style.setProperty('--list-start', (right ? 0 : start) + 'px')
    player.style.setProperty('--list-end', (right ? end : 0) + 'px')
    player.style.setProperty('--list-clearance', (!start && !end ? h + 16 : 0) + 'px')
  }

  function place(height, preferred, barSpace) {
    const rect = player.getBoundingClientRect()
    const top = Math.ceil(paneBar.getBoundingClientRect().bottom) + 10
    const width = Math.floor(rect.width)
    const maxWidth = {
      compact: Math.min(width * .36, width - 480),
      balanced: Math.min(width * .49, width - 480),
      large: width - 480,
      custom: width,
    }[state.playerSize]
    bounds = {
      left: rect.left, top, width, height: Math.max(196, height - top - 10),
      preferred: Math.min(preferred * ratio, maxWidth),
      toolbar: bar.offsetHeight, controls: bar.offsetHeight + barSpace,
    }
    position(state.floatingWindow ?? {})
    player.classList.toggle('short-player', current.h - bounds.controls < 156)
  }

  function adjust(from, dx, dy, resize) {
    const { width, height } = bounds
    const change = Math.abs(dx) > Math.abs(dy * ratio) ? dx : dy * ratio
    const w = resize ? clamp(from.w + change, 380, width) : from.w
    const h = Math.round(w / ratio) + bounds.controls
    const point = {
      width: w / width,
      x: (from.x + (resize ? 0 : dx)) / Math.max(1, width - w),
      y: (from.y + (resize ? 0 : dy)) / Math.max(1, height - h),
    }
    position(point)
    state.floatingWindow = {
      width: current.w / width,
      x: current.x / Math.max(1, width - current.w),
      y: current.y / Math.max(1, height - current.h),
    }
  }
  for (const grip of [frame.querySelector('.windowMove'), handle]) {
    const resize = grip === handle
    let drag
    grip.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return
      grip.setPointerCapture(event.pointerId)
      drag = {from: current, x: event.clientX, y: event.clientY, id: event.pointerId}
    }
    grip.onpointermove = event => {
      if (event.pointerId !== drag?.id) return
      adjust(drag.from, event.clientX - drag.x, event.clientY - drag.y, resize)
    }
    grip.onlostpointercapture = () => { drag = null; save() }
    grip.onkeydown = event => {
      const step = event.shiftKey ? 48 : 12
      const delta = {ArrowLeft:[-step,0], ArrowRight:[step,0], ArrowUp:[0,-step], ArrowDown:[0,step]}[event.key]
      if (!delta) return
      event.preventDefault()
      adjust(current, ...delta, resize)
      save()
    }
  }
  return { place }
}
