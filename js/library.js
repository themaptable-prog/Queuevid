import { icon, esc, fmt, modal, confirmAction } from './ui.js'

const statuses = ['Unreviewed', 'In progress', 'Reviewed', 'Flagged']
const sizes = [96, 132, 176]
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const calendar = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const columns = { name: 'Name', duration: 'Length', created: 'Created', watched: 'Watched' }
const modes = ['cards', 'compact', 'detailed']
const recentFirst = ['opened', 'watched', 'created', 'modified', 'duration']
const isAudio = (item) =>
  /^audio\//.test(item.type || item.file?.type) ||
  /\.(mp3|m4a|ogg|aac|wav|flac|opus|weba|aif|aiff|wma)$/i.test(item.name)
const disconnected = (item) => !item.file && !item.offline && !item.linkedPath && !item.demo && item.demo !== 0
const fileTitle = (item) => item.title || item.name
const lengthText = (item) => (item.duration ? fmt(item.duration) : '—')

function button(key, glyph, label, text = '') {
  return `<button data-lib="${key}" aria-label="${esc(label)}" title="${esc(label)}">${icon(glyph)}${esc(text)}</button>`
}

function options(values, selected) {
  return values
    .map((value) => `<option${value === selected ? ' selected' : ''}>${esc(value)}</option>`)
    .join('')
}

function statusMenu(item) {
  const status = item.status || statuses[0]
  return `<select class="lib-status" data-status="${statuses.indexOf(status)}" aria-label="Review status for ${esc(fileTitle(item))}">${options(statuses, status)}</select>`
}

function date(value) {
  if (value == null || value === '' || !Number.isFinite(+value) || +value <= 0) return '—'
  const when = new Date(+value)
  return `<time title="${esc(when.toLocaleString())}">${calendar.format(when)}</time>`
}

export function fileDetails(item) {
  const entries = [
    ['Filename', item.name], ['Folder', item.folder], ['Length', lengthText(item)],
    ...['created', 'modified', 'opened', 'watched'].map((key, index) => [
      ['Created', 'Modified', 'Last opened', 'Last watched'][index],
      item[key] ? new Date(item[key]).toLocaleString() : null
    ]),
    ['Review status', item.status], ['File size', item.size ? (item.size / 1048576).toFixed(2) + ' MiB' : null]
  ]
  modal('File details', entries.map(([label, value]) =>
    `<div class="item"><span>${label}</span><strong>${esc(value || '—')}</strong></div>`
  ).join(''))
}

function poster(item, overlay = true) {
  const url = item.thumbs?.[0]?.url || item.poster
  const image = url ? `<img loading="lazy" decoding="async" alt="" draggable="false" src="${esc(url)}">` :
    icon(isAudio(item) ? 'audio-lines' : 'film')
  return `<span class="poster">${image}${overlay ? `<time class="lib-length">${lengthText(item)}</time>` : ''}</span>`
}

function tiles(thumbs) {
  return thumbs
    .map(
      ({ url, time }) =>
        `<button data-lib="seek" data-time="${time}" class="tile" aria-label="Play from ${fmt(time)}"><img loading="lazy" decoding="async" alt="" src="${esc(url)}" draggable="false"><time>${fmt(time)}</time></button>`,
    )
    .join('')
}

function folderLink(item) {
  if (!item.folder) return '<span class="lib-folder">—</span>'
  return `<button class="lib-folder" data-lib="folder" title="${esc(item.folder)}">${icon('folder')}<span class="ellipsis">${esc(item.folder)}</span></button>`
}

function titleButton(item) {
  const access = disconnected(item) ? 'Reconnect' : item.offline ? 'Offline copy' : ''
  const resume = item.position > 0 && item.position < item.duration
  return `<button data-lib="open" class="lib-title" title="${esc(item.name)}"><strong class="ellipsis">${esc(fileTitle(item))}</strong>${access ? `<small>${access}</small>` : ''}</button>
    ${resume ? `<button class="lib-resume" data-lib="resume" title="Resume at ${fmt(item.position)}">${icon('play')}${fmt(item.position)}</button>` : ''}`
}

function annotationRows(item) {
  const notes = item.notes || []
  const ranges = item.ranges || []
  if (!notes.length && !ranges.length) return ''
  const bookmarks = notes
    .map(
      (note, i) =>
        `<div class="lib-mark" data-note="${i}">
      <button data-lib="notePlay">${icon('bookmark')}<time>${fmt(note.time, true)}</time><span>${esc(note.text || 'Bookmark')}</span></button>
      ${button('noteEdit', 'pencil', 'Edit note')}${button('noteDelete', 'trash-2', 'Delete note')}
    </div>`,
    )
    .join('')
  const clips = ranges
    .map(
      (range, i) =>
        `<div class="lib-mark" data-range="${i}">
      <button data-lib="rangePlay">${icon('scissors')}<time>${fmt(range.start, true)} – ${fmt(range.end, true)}</time><span>${esc(range.name)}</span></button>
      ${button('rangeExport', 'download', 'Export clip')}${button('rangeDelete', 'trash-2', 'Delete range')}
    </div>`,
    )
    .join('')
  return `<div class="lib-marks">${bookmarks}${clips}${ranges.length > 1 ? button('batch', 'download', 'Export all ranges', 'Export all ranges') : ''}</div>`
}

function reviewRow(item) {
  return `<div class="lib-review-head">
    <button class="lib-poster" data-lib="open" aria-label="Play ${esc(fileTitle(item))}">${poster(item)}</button>
    <div class="lib-info"><div class="flex">${titleButton(item)}</div>${folderLink(item)}</div>
    ${statusMenu(item)}
    ${button('reviewNext', 'circle-check', 'Mark reviewed and play next', 'Reviewed & next')}
    ${button('menu', 'ellipsis', 'File options')}
  </div>${annotationRows(item)}`
}

function listRow(item, detailed) {
  const title = `<button data-lib="open" class="lib-title" title="${esc(item.name)}"><strong class="ellipsis">${esc(item.name)}</strong></button>`
  const dates = detailed ? `<div class="lib-dates">
    <span class="lib-date" data-label="Created">${date(item.created)}</span>
    <span class="lib-date" data-label="Watched">${date(item.watched)}</span></div>` : ''
  return `<button class="lib-poster" data-lib="open" aria-label="Play ${esc(item.name)}">${poster(item, false)}</button>
    <div class="lib-info">${title}${detailed && item.folder ? folderLink(item) : ''}</div>
    <time class="lib-length">${lengthText(item)}</time>
    ${dates}${button('menu', 'ellipsis', 'File options')}`
}

function card(item) {
  const title = esc(fileTitle(item))
  return `<button class="lib-poster" data-lib="expand" aria-expanded="false" aria-label="Show frames for ${title}">${poster(item)}</button>
    <div class="lib-card-footer">
      ${button('open', 'circle-play', 'Play ' + fileTitle(item))}
      <button data-lib="expand" class="lib-title" title="${esc(item.name)}" aria-expanded="false">
        <strong class="ellipsis">${title}</strong>${icon('chevron-down')}
      </button>
      ${button('menu', 'ellipsis', 'File options')}
    </div>`
}

function sheet(item) {
  return `<div class="lib-meta">
    <div class="lib-info"><div class="flex">${titleButton(item)}</div>${item.folder ? folderLink(item) : ''}</div>
    ${statusMenu(item)}${button('collapse', 'x', 'Collapse frames')}
    </div><div class="lib-frames"></div>`
}

function updateSheet(row, item) {
  const grid = row.querySelector('.lib-frames')
  const count = item.thumbs?.length || 0
  if (count) {
    if (!grid.querySelector('[data-time]') || grid.childElementCount > count) grid.replaceChildren()
    grid.insertAdjacentHTML('beforeend', tiles(item.thumbs.slice(grid.childElementCount)))
    return
  }
  if (isAudio(item) && item.peaks?.length) {
    if (!grid.querySelector('canvas')) {
      grid.innerHTML =
        '<button data-lib="wave" aria-label="Play from waveform"><canvas width="1200" height="88"></canvas></button>'
    }
    const canvas = grid.querySelector('canvas')
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ff7c64'
    for (let x = 0; x < canvas.width; x += 4) {
      const height = Math.max(
        2,
        item.peaks[Math.floor((x / canvas.width) * item.peaks.length)] * canvas.height,
      )
      ctx.fillRect(x, (canvas.height - height) / 2, 2, height)
    }
  } else if (!grid.childElementCount) {
    grid.innerHTML = `<button class="tile" data-lib="open" aria-label="Play ${esc(item.name)}">${icon(isAudio(item) ? 'audio-lines' : 'film')}</button>`
  }
}

export function library(actions) {
  const root = document.querySelector('#browse')
  const find = (selector) => root.querySelector(selector)
  const results = find('#results')
  const selection = find('#selection')
  const search = find('input[type=search]')
  const filter = find('#filter')
  const sort = find('#sort')
  const layout = find('.lib-layout')
  const preferences = actions.preferences
  const direction = find('[data-act=order]')
  const density = find('[data-act=density]')
  const selectAll = find('[data-act=select]')
  const location = document.createElement('div')
  location.className = 'lib-location'
  selection.before(location)
  const picked = new Set()
  const rows = new Map()
  let visible = []
  let review = false
  let expanded = null
  const drawer = document.createElement('section')
  drawer.className = 'lib-expanded'
  drawer.id = 'expanded-frames'
  const currentSize = () => sizes[preferences.librarySize] || sizes[1]
  let descending = false
  let folder = null
  let anchor = null
  let highlighted = null
  let initial = true
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !entry.target.isConnected) continue
        observer.unobserve(entry.target)
        const item = visible[entry.target.dataset.row]
        if (item && !item.thumbs?.length) actions.index(item)
      }
    },
    { rootMargin: '240px 0px' },
  )

  filter.innerHTML = options(
    ['All files', ...statuses, 'With notes', 'With ranges', 'Kept offline', 'Disconnected'],
    'All files',
  )
  search.placeholder = 'Search files, folders and notes'
  search.setAttribute('aria-label', search.placeholder)
  const selected = () => visible.filter((item) => picked.has(item.id))

  function filteredItems() {
    const query = search.value.trim().toLowerCase()
    const items = actions.items().filter((item) => {
      if (folder !== null && (item.folder || '') !== folder) return false
      const value = filter.value
      if (statuses.includes(value) && value !== (item.status || statuses[0])) return false
      if (value === 'With notes' && !item.notes?.length) return false
      if (value === 'With ranges' && !item.ranges?.length) return false
      if (value === 'Kept offline' && !item.offline) return false
      if (value === 'Disconnected' && !disconnected(item)) return false
      if (!query) return true
      return [
        item.name,
        item.title,
        item.folder,
        ...(item.notes || []).map((note) => note.text),
        ...(item.ranges || []).map((range) => range.name),
      ].some((text) => text?.toLowerCase().includes(query))
    })
    const key = sort.value
    if (key === 'order') return descending ? items.reverse() : items
    return items.sort((a, b) => {
      if (!a[key] || !b[key]) return Number(!!b[key]) - Number(!!a[key])
      const delta = key === 'name' || key === 'folder' ? collator.compare(a[key], b[key]) : a[key] - b[key]
      return descending ? -delta : delta
    })
  }

  function syncSelection() {
    const count = picked.size
    const all = visible.length > 0 && count === visible.length
    selectAll.innerHTML = icon(all ? 'square-minus' : 'square-check') + (all ? 'Select none' : 'Select all')
    selectAll.disabled = !visible.length
    for (const [id, row] of rows) {
      row.classList.toggle('lib-picked', picked.has(id))
      row.querySelector('input[type=checkbox]').checked = picked.has(id)
    }
    selection.hidden = !count
    selection.innerHTML = count
      ? `<strong>${count} selected</strong>
      ${button('next', 'list-start', 'Play next', 'Play next')}${button('last', 'list-end', 'Add to end', 'Add to end')}
      ${button('playlist', 'list-plus', 'Add to playlist', 'Add to playlist')}
      <select aria-label="Mark selected files"><option value="" disabled selected>Mark as…</option>${options(statuses)}</select>
      ${button('share', review ? 'library' : 'list-checks', review ? 'Add to Library' : 'Add to Review', review ? 'Add to Library' : 'Add to Review')}
      ${button('remove', 'trash-2', review ? 'Remove from Review' : 'Remove from Library')}<div class="grow"></div>${button('cancel', 'x', 'Clear selection')}`
      : ''
  }

  function setSize() {
    const size = preferences.librarySize
    root.style.setProperty('--lib-size', currentSize() + 'px')
    root.style.setProperty('--card-width', [160, 210, 272][size] + 'px')
    density.title = 'Thumbnail size · ' + ['Small', 'Medium', 'Large'][size]
    density.setAttribute('aria-label', density.title)
  }

  function markExpanded(row, open) {
    if (!row) return
    row.classList.toggle('lib-open', open)
    for (const control of row.querySelectorAll('[data-lib="expand"]')) {
      control.setAttribute('aria-expanded', String(open))
      if (open) control.setAttribute('aria-controls', drawer.id)
      else control.removeAttribute('aria-controls')
    }
    const poster = row.querySelector('.lib-poster')
    poster.setAttribute('aria-label', (open ? 'Hide' : 'Show') + ' frames for ' + fileTitle(visible[row.dataset.row]))
  }

  function collapse(focus = false) {
    const row = rows.get(expanded?.id)
    markExpanded(row, false)
    expanded = null
    drawer.remove()
    drawer.replaceChildren()
    if (focus) row?.querySelector('.lib-poster')?.focus({preventScroll: true})
  }

  // Place the filmstrip after the current grid row without reordering other cards.
  function positionDrawer() {
    if (!expanded || root.hidden) return
    const columns = getComputedStyle(results).gridTemplateColumns.split(' ').length
    const index = Number(drawer.dataset.row)
    const end = Math.min(Math.ceil((index + 1) / columns) * columns, visible.length)
    const last = rows.get(visible[end - 1].id)
    if (last.nextElementSibling !== drawer) last.after(drawer)
  }
  new ResizeObserver(positionDrawer).observe(results)

  function expand(item) {
    if (expanded === item) return collapse()
    const row = rows.get(item.id)
    collapse()
    expanded = item
    markExpanded(row, true)
    drawer.dataset.row = row.dataset.row
    drawer.setAttribute('aria-label', 'Frames for ' + fileTitle(item))
    drawer.innerHTML = sheet(item)
    updateSheet(drawer, item)
    positionDrawer()
    const pane = root.parentElement
    const pinned = pane.closest('.pinned')
    const bounds = pinned ? pane.getBoundingClientRect() : { top: 0, bottom: innerHeight }
    const rect = row.getBoundingClientRect()
    const bottom = Math.min(drawer.getBoundingClientRect().bottom + 8, rect.bottom + 210)
    const needed = bottom - bounds.bottom
    const room = rect.top - bounds.top - 6
    if (room < 0 || needed > 0) {
      const offset = room < 0 ? room : Math.min(needed, room)
      if (pinned) pane.scrollTop += offset
      else window.scrollBy({top:offset,behavior:'instant'})
    }
    if (!item.thumbs?.length) actions.index(item)
  }

  function registerPoster(row, item) {
    const image = row.querySelector('.poster img')
    if (image) actions.thumbnails.watch(image, item)
  }

  function render() {
    const previous = expanded
    collapse()
    observer.disconnect()
    rows.clear()
    visible = filteredItems()
    const ids = new Set(visible.map((item) => item.id))
    for (const id of picked) if (!ids.has(id)) picked.delete(id)
    const mode = review ? 'review' : modes.includes(preferences.libraryView) ? preferences.libraryView : 'cards'
    root.dataset.mode = mode
    find('h1').textContent = review ? 'Review inbox' : 'Library'
    layout.hidden = review
    density.hidden = mode !== 'cards'
    for (const control of layout.querySelectorAll('button')) {
      control.setAttribute('aria-pressed', String(control.dataset.layout === mode))
    }
    direction.innerHTML = icon(descending ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide')
    direction.title = descending ? 'Sort ascending' : 'Sort descending'
    direction.setAttribute('aria-label', direction.title)
    setSize()
    location.hidden = folder === null
    location.innerHTML =
      folder === null ? '' : button('allFolders', 'x', 'Clear folder filter', folder || 'Local files')
    const isList = mode === 'compact' || mode === 'detailed'
    const headers = Object.entries(columns).slice(0, mode === 'compact' ? 2 : 4)
    const header = isList && visible.length
      ? `<div class="lib-columns">${headers.map(([key, label]) =>
        `<button data-sort="${key}">${label}${sort.value === key ? direction.innerHTML : ''}</button>`
      ).join('')}</div>` : ''
    results.innerHTML =
      header +
      visible
        .map((item, i) => {
          const content = review ? reviewRow(item) : isList ? listRow(item, mode === 'detailed') : card(item)
          const active = actions.current()?.id === item.id ? ' lib-current' : ''
          const focus = highlighted === item.id ? ' lib-highlight' : ''
          return `<article class="lib-row${active}${focus}" data-row="${i}">
        <label class="lib-check"><input type="checkbox" aria-label="Select ${esc(fileTitle(item))}"></label>${content}</article>`
        })
        .join('')
    results.querySelectorAll('article').forEach((row) => {
      const item = visible[row.dataset.row]
      rows.set(item.id, row)
      registerPoster(row, item)
      observer.observe(row)
    })
    if (previous && mode === 'cards' && rows.has(previous.id)) expand(previous)
    if (!visible.length) {
      const empty = !actions.items().length
      results.innerHTML = `<div class="empty">${icon(empty ? 'folder-open' : 'search')}${empty ? (review ? 'Add files here or save a review note or range.' : 'Choose which files to keep in your library.') : 'No files match these filters.'}<br>
        ${empty ? '<div class="collect"><button class="secondary" data-act="collectionFiles">Add files</button> <button class="secondary" data-act="collectionFolder">Add folder</button></div>' : '<button class="secondary" data-lib="clear">Clear filters</button>'}</div>`
    }
    syncSelection()
  }

  function update(item) {
    const row = rows.get(item.id)
    if (!row || root.hidden) return
    row.querySelector('.lib-length').textContent = lengthText(item)
    const watched = row.querySelector('[data-label="Watched"]')
    if (watched && item.watched && watched.dataset.timestamp !== String(item.watched)) {
      watched.innerHTML = date(item.watched)
      watched.dataset.timestamp = item.watched
    }
    if (item.thumbs?.length && !row.querySelector('.poster img')) {
      const overlay = ['cards', 'review'].includes(root.dataset.mode)
      row.querySelector('.lib-poster').innerHTML = poster(item, overlay)
    }
    registerPoster(row, item)
    if (expanded === item) updateSheet(drawer, item)
  }

  function clearFilters() {
    folder = highlighted = anchor = null
    search.value = ''
    filter.selectedIndex = 0
    picked.clear()
  }

  function show(view) {
    const nextReview = view === 'review'
    if (initial || nextReview !== review) clearFilters()
    if (view === 'library') collapse()
    initial = false
    review = nextReview
    render()
  }

  function locate(item) {
    clearFilters()
    folder = item.folder || ''
    highlighted = item.id
    render()
    requestAnimationFrame(() => rows.get(item.id)?.scrollIntoView({ block: 'center' }))
  }

  function toggle(item, extend = false) {
    const include = !picked.has(item.id)
    const index = visible.indexOf(item)
    const start = extend ? visible.findIndex((entry) => entry.id === anchor) : -1
    const group = start < 0 ? [item] : visible.slice(Math.min(start, index), Math.max(start, index) + 1)
    for (const entry of group) {
      if (include) picked.add(entry.id)
      else picked.delete(entry.id)
    }
    anchor = item.id
    syncSelection()
  }

  function orderBy(key) {
    descending =
      sort.value === key ? !descending : recentFirst.includes(key)
    sort.value = key
    render()
  }

  sort.onchange = () => {
    descending = recentFirst.includes(sort.value)
    render()
  }
  search.oninput = filter.onchange = render
  layout.onclick = event => {
    const mode = event.target.closest('button')?.dataset.layout
    if (!modes.includes(mode) || mode === preferences.libraryView) return
    preferences.libraryView = mode
    render()
    actions.save()
  }
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expanded && !document.querySelector(':popover-open,dialog[open]')) {
      collapse(true)
    }
  })
  direction.onclick = () => {
    descending = !descending
    render()
  }
  density.onclick = () => {
    preferences.librarySize = (preferences.librarySize + 1) % sizes.length
    setSize()
    positionDrawer()
    actions.save()
  }
  selectAll.onclick = () => {
    if (picked.size === visible.length) picked.clear()
    else for (const item of visible) picked.add(item.id)
    syncSelection()
  }
  selection.onchange = (event) => {
    const items = selected()
    for (const item of items) item.status = event.target.value
    actions.change(items[0])
    picked.clear()
    render()
  }
  selection.onclick = (event) => {
    const key = event.target.closest('[data-lib]')?.dataset.lib
    if (!key) return
    if (key === 'remove') return actions.remove(selected())
    if (key === 'share') return actions.share(selected(),review ? 'library' : 'review')
    if (key !== 'cancel') actions.add(selected(), key)
    picked.clear()
    syncSelection()
  }
  location.onclick = () => {
    folder = highlighted = null
    render()
  }
  results.onchange = (event) => {
    if (!event.target.matches('.lib-status')) return
    const item = visible[event.target.closest('[data-row]').dataset.row]
    item.status = event.target.value
    actions.change(item)
    render()
  }

  let hold
  let suppressClick = false
  results.onpointerdown = (event) => {
    suppressClick = false
    const tile = event.target.closest('.tile,.lib-poster')
    if (!tile || event.button !== 0) return
    const item = visible[tile.closest('[data-row]').dataset.row]
    hold = setTimeout(() => {
      suppressClick = true
      toggle(item)
    }, 500)
  }
  results.onpointerup = results.onpointercancel = results.onpointerleave = () => clearTimeout(hold)
  results.oncontextmenu = (event) => {
    if (event.target.closest('.tile,.lib-poster')) event.preventDefault()
  }
  results.onclick = (event) => {
    if (suppressClick) {
      suppressClick = false
      return
    }
    const target = event.target.closest('button,input')
    if (!target) {
      const card = event.target.closest('.lib-row')
      if (card && root.dataset.mode === 'cards' && !event.target.closest('label')) {
        const item = visible[card.dataset.row]
        if (picked.size) toggle(item, event.shiftKey)
        else expand(item)
      }
      return
    }
    if (target.dataset.sort) return orderBy(target.dataset.sort)
    const key = target.dataset.lib
    if (key === 'clear') {
      clearFilters()
      render()
      return
    }
    const row = target.closest('[data-row]')
    if (!row) return
    const item = visible[row.dataset.row]
    if (target.type === 'checkbox' || (picked.size && ['seek', 'open', 'wave', 'expand', 'resume'].includes(key))) {
      return toggle(item, event.shiftKey)
    }
    const note = item.notes?.[target.closest('[data-note]')?.dataset.note]
    const range = item.ranges?.[target.closest('[data-range]')?.dataset.range]
    switch (key) {
      case 'expand':
        expand(item)
        break
      case 'collapse':
        collapse(true)
        break
      case 'open':
        actions.open(item, 0)
        break
      case 'resume':
        actions.open(item, item.position)
        break
      case 'seek':
        actions.open(item, +target.dataset.time)
        break
      case 'wave': {
        const box = target.getBoundingClientRect()
        const fraction = event.detail ? (event.clientX - box.left) / box.width : 0
        actions.open(item, fraction * item.duration)
        break
      }
      case 'menu':
        actions.menu(event, item)
        break
      case 'folder':
        folder = item.folder
        highlighted = null
        render()
        break
      case 'reviewNext':
        actions.reviewNext(item)
        break
      case 'notePlay':
        actions.open(item, note.time)
        break
      case 'rangePlay':
        actions.replayRange(item, range)
        break
      case 'noteEdit':
        actions.note(item, note)
        break
      case 'batch':
        actions.exportRanges(item, item.ranges)
        break
      case 'rangeExport':
        actions.exportRanges(item, [range])
        break
      case 'noteDelete':
      case 'rangeDelete': {
        const entry = note || range
        const entries = note ? item.notes : item.ranges
        confirmAction(
          note ? 'Delete note?' : 'Delete saved range?',
          note ? note.text || fmt(note.time) : range.name,
          'Delete',
          () => {
            const index = entries.indexOf(entry)
            if (index < 0) return
            entries.splice(index, 1)
            actions.change(item)
            render()
          },
        )
        break
      }
    }
  }

  function current() {
    const item = actions.current()
    const previous = results.querySelector('article.lib-current')
    const row = rows.get(item?.id)
    if (previous !== row) {
      previous?.classList.remove('lib-current')
      row?.classList.add('lib-current')
    }
    if (!row) return
    const status = (expanded === item ? drawer : row).querySelector('.lib-status')
    if (status && status.value !== item.status) {
      status.value = item.status
      status.dataset.status = status.selectedIndex
    }
    update(item)
  }
  return { show, render, update, selected, locate, current }
}
