// Cycle only the indexed poster images. Timeline tiles and media decoders are independent.
export function previews(getActive) {
  let watched = new WeakMap()
  const visible = new Set()
  const events = new AbortController()
  let mode = 'all'
  let interval = 1500
  let timer
  let pointed = null
  let focused = null
  let rotating = null

  function frames(item) {
    const thumbs = item.thumbs || []
    return item.demo != null && item.film?.length > thumbs.length ? item.film : thumbs
  }

  function show(entry, index) {
    const url = index === 0 && entry.original ? entry.original : frames(entry.item)[index]?.url
    if (url && entry.image.getAttribute('src') !== url) entry.image.src = url
    entry.frame = index
  }

  function rewind(entry) {
    entry.due = 0
    show(entry, 0)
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
    if (document.hidden) return
    const now = performance.now()
    const chosen = chosenRow(now)
    let next = Infinity
    for (const entry of visible) {
      const count = frames(entry.item).length
      if (count < 2 || (mode !== 'all' && chosen !== entry.row)) {
        rewind(entry)
        continue
      }
      if (!entry.due || entry.frame >= count) {
        show(entry, 0)
        entry.due = now + interval
      } else if (now >= entry.due) {
        show(entry, (entry.frame + 1) % count)
        entry.due = now + interval
      }
      next = Math.min(next, entry.due)
    }
    if (Number.isFinite(next)) timer = setTimeout(refresh, Math.ceil(next - now))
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
        previous.item = item
        previous.original = image.getAttribute('src')
        previous.due = 0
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
  listen('visibilitychange', () => {
    for (const entry of visible) entry.due = 0
    refresh()
  })

  function configure(options = {}) {
    if (['all', 'one', 'hover', 'active', 'off'].includes(options.mode) && options.mode !== mode) {
      mode = options.mode
      rotating = null
      for (const entry of visible) rewind(entry)
    }
    const seconds = Number(options.seconds)
    if (Number.isFinite(seconds) && seconds > 0) {
      const value = Math.max(500, Math.min(5000, Math.round(seconds * 1000)))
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

  return { watch, refresh, configure, reset, destroy }
}
