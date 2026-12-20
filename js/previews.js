// Cycle only the indexed poster images. Timeline tiles and media decoders are independent.
export function previews(getActive) {
  let watched = new WeakMap()
  const visible = new Set()
  const events = new AbortController()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let mode = 'all'
  let paused = false
  let interval = 3000
  let fade = true
  let timer
  let pointed = null
  let focused = null
  let rotating = null
  const hidden = () => document.hidden || document.documentElement.dataset.nativeHidden === 'true'

  function frames(item) {
    const thumbs = item.thumbs || []
    return item.demo != null && item.film?.length > thumbs.length ? item.film : thumbs
  }

  function source(entry, index) {
    return index === 0 && entry.original ? entry.original : frames(entry.item)[index]?.url
  }

  // Retain only the next decoded image for each visible, cycling poster. A
  // slow or missing thumbnail must never blank the previous frame.
  function prepare(entry, index) {
    const url = source(entry, index)
    if (!url) return null
    if (entry.next?.url === url) return entry.next
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    return { image, url, ready: image.decode().then(() => true, () => false) }
  }

  function endFade(entry) {
    if (!entry.overlay) return
    entry.overlay.remove()
    entry.overlay = null
    entry.animation.onfinish = null
    entry.animation.cancel()
    entry.animation = null
  }

  function reveal(entry, url) {
    endFade(entry)
    const { image } = entry
    if (image.getAttribute('src') === url) return
    if (fade && !reduced.matches && image.naturalWidth && image.animate && image.parentElement?.matches('.poster')) {
      // Keep a single real <img> per poster. Its outgoing copy sits below
      // the duration and playing indicator and never intercepts a tap.
      const layer = document.createElement('span')
      layer.setAttribute('aria-hidden', 'true')
      layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:center/cover no-repeat'
      layer.style.backgroundImage = 'url(' + JSON.stringify(image.src) + ')'
      image.after(layer)
      entry.overlay = layer
      entry.animation = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: Math.min(180, interval * 0.3), easing: 'ease-in-out', fill: 'forwards',
      })
      entry.animation.onfinish = () => endFade(entry)
    }
    image.src = url
  }

  function advance(entry, count, direction = 1) {
    entry.frame = (entry.frame + direction + count) % count
    const next = prepare(entry, entry.frame)
    entry.next = null
    entry.pending = next
    // A tap can request another frame before decode finishes. Only the
    // latest request is allowed to paint, even if earlier loads finish late.
    next?.ready.then(ready => {
      if (entry.pending !== next) return
      entry.pending = null
      if (ready && !hidden() && entry.image.isConnected) reveal(entry, next.url)
    })
  }

  function cancel(entry) {
    endFade(entry)
    entry.pending = entry.next = null
    entry.due = 0
  }

  function rewind(entry) {
    cancel(entry)
    entry.frame = 0
    const url = source(entry, 0)
    if (url && entry.image.getAttribute('src') !== url) entry.image.src = url
  }

  function rotation(now) {
    const clips = [...visible].filter(entry => frames(entry.item).length > 1)
    if (!clips.length) {
      rotating = null
      return null
    }
    const index = clips.indexOf(rotating)
    if (index < 0) rotating = clips[0]
    else if (rotating.due && now >= rotating.due && rotating.frame === frames(rotating.item).length - 1) {
      rotating = clips[(index + 1) % clips.length]
    }
    return rotating.row
  }

  function chosenRow(now) {
    if (mode === 'one') return rotation(now)
    if (mode === 'all' || mode === 'off') return null
    if (mode === 'hover') {
      for (const row of [pointed, focused]) {
        if (row && [...visible].some(entry => entry.row === row)) return row
      }
    }
    const active = getActive()
    if (!active) return null
    // A playlist may contain the same file more than once.
    let match = null
    for (const { item, row } of visible) {
      if (item !== active && (item.id == null || item.id !== active.id)) continue
      if (row.matches('.current,.lib-current')) return row
      match ??= row
    }
    return match
  }

  // A single wake-up services every visible image that is due. Scrolling or
  // newly indexed frames should never shorten a thumbnail's first interval.
  function refresh() {
    clearTimeout(timer)
    if (paused || hidden()) return
    const now = performance.now()
    const chosen = chosenRow(now)
    let next = Infinity
    for (const entry of visible) {
      const count = frames(entry.item).length
      if (mode === 'off') {
        if (entry.frame >= count && entry.frame) rewind(entry)
        continue
      }
      if (count < 2 || (mode !== 'all' && chosen !== entry.row)) {
        rewind(entry)
        continue
      }
      if (!entry.due || entry.frame >= count) {
        rewind(entry)
        entry.due = now + interval
      } else if (now >= entry.due) {
        advance(entry, count)
        entry.due = now + interval
      }
      entry.next = prepare(entry, (entry.frame + 1) % count)
      next = Math.min(next, entry.due)
    }
    if (Number.isFinite(next)) timer = setTimeout(refresh, Math.ceil(next - now))
  }

  function step(direction = 1) {
    if (hidden()) return 0
    const now = performance.now()
    const chosen = chosenRow(now)
    let changed = 0
    for (const entry of visible) {
      if (mode !== 'off' && mode !== 'all' && chosen !== entry.row) continue
      const count = frames(entry.item).length
      if (count < 2 || !entry.image.isConnected) continue
      advance(entry, count, direction < 0 ? -1 : 1)
      entry.due = mode === 'off' ? 0 : now + interval
      changed++
    }
    refresh()
    return changed
  }

  const observer = new IntersectionObserver(changes => {
    for (const { target, isIntersecting } of changes) {
      const entry = watched.get(target)
      if (!entry) continue
      if (isIntersecting && target.isConnected) visible.add(entry)
      else if (visible.delete(entry)) rewind(entry)
    }
    refresh()
  })

  function watch(image, item) {
    if (!image || !item || image.closest('.tile')) return
    const row = image.closest('article') || image
    const previous = watched.get(image)
    if (previous) {
      if (previous.item !== item) {
        cancel(previous)
        previous.frame = 0
        previous.item = item
        previous.original = image.getAttribute('src')
      }
      previous.row = row
      if (visible.has(previous)) refresh()
      return
    }
    watched.set(image, { image, item, row, frame: 0, due: 0, original: image.getAttribute('src') })
    observer.observe(image)
  }

  function unwatch(image) {
    const entry = watched.get(image)
    if (!entry || image.isConnected) return
    cancel(entry)
    observer.unobserve(image)
    watched.delete(image)
    visible.delete(entry)
    if (rotating === entry) rotating = null
  }

  // Library filters and queue updates can replace rows without an intersection
  // event, including rows which have never been in the viewport.
  const removals = new MutationObserver(changes => {
    const count = visible.size
    for (const change of changes) {
      for (const node of change.removedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || node.isConnected) continue
        if (node.tagName === 'IMG') unwatch(node)
        else for (const image of node.getElementsByTagName('img')) unwatch(image)
      }
    }
    if (!pointed?.isConnected) pointed = null
    if (!focused?.isConnected) focused = null
    if (visible.size !== count) refresh()
  })
  removals.observe(document, { childList: true, subtree: true })

  function listen(type, listener) {
    document.addEventListener(type, listener, { signal: events.signal })
  }
  function point(row) {
    if (pointed === row) return
    pointed = row
    if (mode === 'hover') refresh()
  }
  listen('pointerover', event => {
    if (event.pointerType !== 'touch') point(event.target.closest('article'))
  })
  listen('pointerout', event => {
    if (event.pointerType !== 'touch' && pointed && !pointed.contains(event.relatedTarget)) point(null)
  })
  listen('pointerdown', event => {
    if (event.pointerType === 'touch') point(event.target.closest('article'))
  })
  listen('focusin', event => {
    focused = event.target.matches(':focus-visible') ? event.target.closest('article') : null
    if (focused) pointed = null
    if (mode === 'hover') refresh()
  })
  listen('focusout', () => {
    focused = null
    if (mode === 'hover') refresh()
  })
  function visibilityChanged() {
    for (const entry of visible) cancel(entry)
    refresh()
  }
  listen('visibilitychange', visibilityChanged)
  listen('queuevid-visibilitychange', visibilityChanged)
  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const entry of visible) endFade(entry)
  }, { signal: events.signal })

  function configure(options = {}) {
    if (typeof options.paused === 'boolean' && options.paused !== paused) {
      paused = options.paused
      for (const entry of visible) {
        if (paused) cancel(entry)
        else entry.due = performance.now() + interval
      }
    }
    if (typeof options.fade === 'boolean') {
      fade = options.fade
      if (!fade) for (const entry of visible) endFade(entry)
    }
    if (['all', 'one', 'hover', 'active', 'off'].includes(options.mode) && options.mode !== mode) {
      mode = options.mode
      rotating = null
      for (const entry of visible) rewind(entry)
    }
    const seconds = Number(options.seconds)
    if (Number.isFinite(seconds) && seconds > 0) {
      const value = Math.max(500, Math.min(10000, Math.round(seconds * 1000)))
      if (value !== interval) {
        interval = value
        for (const entry of visible) if (entry.due) entry.due = performance.now() + interval
      }
    }
    refresh()
  }

  function reset() {
    clearTimeout(timer)
    for (const entry of visible) rewind(entry)
    visible.clear()
    observer.disconnect()
    watched = new WeakMap()
    rotating = pointed = focused = null
  }

  function destroy() {
    reset()
    removals.disconnect()
    events.abort()
  }

  return { watch, refresh, step, configure, reset, destroy }
}
