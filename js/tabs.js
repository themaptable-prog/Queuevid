import { $, clamp, icon, toast } from './ui.js'

export function configureTabs({ state, save, deck }) {
  const bar = $('.paneBar')
  const nav = bar.querySelector('[role=tablist]')
  const tabs = () => [...nav.querySelectorAll('[role=tab]')]
  const byName = new Map(tabs().map(button => [button.dataset.act, button]))
  const saved = Array.isArray(state.tabOrder) ? state.tabOrder : []
  // Ignore stale names and keep every tab, including any added on upgrade.
  for (const name of new Set([...saved, ...byName.keys()])) {
    const button = byName.get(name)
    if (!button) continue
    nav.append(button)
    button.title = 'Hold and drag to reorder, or press Alt + Left or Right'
    button.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight')
  }

  function move(button, index) {
    const list = tabs()
    const from = list.indexOf(button)
    if (index === from) return
    if (index < from) list[index].before(button)
    else list[index].after(button)
    button.focus({ preventScroll: true })
    state.tabOrder = tabs().map(tab => tab.dataset.act)
    save()
    const name = button.textContent.trim().replace(/\s+\d+$/, '')
    toast(name + ' moved to position ' + (index + 1) + ' of ' + list.length)
  }

  nav.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey) return
    const list = tabs()
    const index = list.indexOf(event.target)
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: list.length - 1 }[event.key]
    if (index < 0 || next == null) return
    event.preventDefault()
    if (drag) return
    if (event.altKey) return move(event.target, clamp(next, 0, list.length - 1))
    const button = list[(next + list.length) % list.length]
    button.focus({ preventScroll: true })
    button.click()
  })

  // Keep native vertical scrolling and short taps. Only claim a stationary
  // long press. CSS previews the order until release so cancellation is safe.
  let drag
  let suppressClick = false
  nav.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return
    suppressClick = false
    const button = event.target.closest('[role=tab]')
    if (!button) return
    const { pointerId: id, clientX: x, clientY: y } = event
    button.setPointerCapture(id)
    const timer = setTimeout(() => {
      if (!button.hasPointerCapture(id)) return finish()
      suppressClick = true
      const list = tabs()
      const centers = list.map(tab => tab.offsetLeft + tab.offsetWidth / 2)
      const index = list.indexOf(button)
      Object.assign(drag, { list, centers, index, start: centers[index], left: button.offsetLeft })
      button.classList.add('dragTab')
    }, 350)
    drag = { id, x, y, timer, button }
  })
  nav.addEventListener('contextmenu', event => {
    if (drag) event.preventDefault()
  })
  nav.addEventListener('click', event => {
    if (suppressClick && event.detail) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  nav.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return
    const { x, y, list, button, centers, start, left } = drag
    const dx = event.clientX - x
    if (!list) {
      if (Math.hypot(dx, event.clientY - y) > 9) {
        suppressClick = true
        finish()
      }
      return
    }
    const center = start + dx
    const target = centers.reduce((best, value, i) =>
      Math.abs(value - center) < Math.abs(centers[best] - center) ? i : best, 0)
    if (target !== drag.index) {
      drag.index = target
      const order = list.filter(tab => tab !== button)
      order.splice(target, 0, button)
      order.forEach((tab, index) => { tab.style.order = index })
    }
    const offset = clamp(left + dx, 0, nav.clientWidth - button.offsetWidth) - button.offsetLeft
    button.style.transform = 'translateX(' + offset + 'px)'
  })

  function finish(commit = false) {
    if (!drag) return
    const { timer, list, button, index, id } = drag
    drag = null
    clearTimeout(timer)
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
    if (!list) return
    for (const tab of list) tab.style.order = ''
    button.style.transform = ''
    button.classList.remove('dragTab')
    if (commit) move(button, index)
  }
  nav.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return
    const { button, list } = drag
    finish(true)
    // Chrome can omit the first synthesized click after a touch drag.
    // Activate short taps here and discard any duplicate native click.
    if (!list && event.pointerType === 'touch') {
      suppressClick = true
      button.click()
    }
  })
  nav.addEventListener('pointercancel', e => { if (drag?.id === e.pointerId) finish() })
  nav.addEventListener('lostpointercapture', e => { if (drag?.id === e.pointerId) finish() })
  window.addEventListener('blur', () => finish())
  window.addEventListener('keydown', e => {
    if (drag && e.key === 'Escape') {
      e.preventDefault()
      finish()
    }
  }, true)

  // The shortcut sits outside the tablist so keyboard navigation only visits
  // panes. Reuse the main playback command and mirror its state for all engines.
  const shortcut = document.createElement('button')
  shortcut.type = 'button'
  shortcut.className = 'play tabPlay'
  shortcut.dataset.act = 'play'
  shortcut.hidden = true
  bar.prepend(shortcut)
  function syncPlay() {
    const label = deck.playing() ? 'Pause' : 'Play'
    if (shortcut.title === label) return
    shortcut.title = label
    shortcut.setAttribute('aria-label', label)
    shortcut.innerHTML = icon(label.toLowerCase())
  }
  syncPlay()
  new MutationObserver(syncPlay).observe($('#transport .play'), {
    attributes: true, attributeFilter: ['aria-label'],
  })
  new IntersectionObserver(([entry]) => {
    shortcut.hidden = entry.boundingClientRect.bottom > 0 || !entry.boundingClientRect.height
  }).observe($('#stage'))
  new ResizeObserver(() => {
    $('#player').style.setProperty('--tab-height', bar.offsetHeight + 'px')
  }).observe(bar)
}
