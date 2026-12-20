import { icon, esc, fmt, confirmAction } from './ui.js'

const statuses = ['Unreviewed', 'In progress', 'Reviewed', 'Flagged']
const sizes = [96, 132, 176]
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const calendar = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const columns = {
  name: 'Filename',
  folder: 'Folder',
  created: 'Created',
  modified: 'Modified',
  opened: 'Last opened',
}
const isAudio = (item) =>
  /^audio\//.test(item.type || item.file?.type) ||
  /\.(mp3|m4a|ogg|aac|wav|flac|opus|weba|aif|aiff|wma)$/i.test(item.name)
const disconnected = (item) => !item.file && !item.linkedPath && !item.demo && item.demo !== 0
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

function poster(item) {
  const url = item.thumbs?.[0]?.url
  return `<span class="poster">${url ? `<img loading="lazy" alt="" src="${esc(url)}">` : icon(isAudio(item) ? 'audio-lines' : 'film')}<time class="lib-length">${lengthText(item)}</time></span>`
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

function titleButton(item, list) {
  const title = list ? item.name : fileTitle(item)
  const access = disconnected(item) ? 'Reconnect' : item.offline ? 'Offline copy' : ''
  const resume = item.position > 0 && item.position < item.duration
  return `<button data-lib="open" class="lib-title" title="${esc(item.name)}"><strong class="ellipsis">${esc(title)}</strong>${access ? `<small>${access}</small>` : ''}</button>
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
    <div class="lib-info"><div class="flex">${titleButton(item, false)}</div>${folderLink(item)}</div>
    ${statusMenu(item)}
    ${button('reviewNext', 'circle-check', 'Mark reviewed and play next', 'Reviewed & next')}
    ${button('menu', 'ellipsis', 'File options')}
  </div>${annotationRows(item)}`
}

function listRow(item) {
  return `<button class="lib-poster" data-lib="open" aria-label="Play ${esc(item.name)}">${poster(item)}</button>
    <div class="lib-info"><div class="flex">${titleButton(item, true)}</div></div>
    ${folderLink(item)}
    ${Object.entries(columns)
      .slice(2)
      .map(([key, label]) => `<span class="lib-date" data-label="${label}">${date(item[key])}</span>`)
      .join('')}
    ${statusMenu(item)}${button('menu', 'ellipsis', 'File options')}`
}

function sheet(item) {
  return `<div class="lib-meta"><div class="flex">${titleButton(item, false)}</div>
    <time class="lib-length">${lengthText(item)}</time>${statusMenu(item)}${button('menu', 'ellipsis', 'File options')}</div>
    <div class="lib-sheet-footer">${folderLink(item)}</div>
    <div class="lib-frames"></div>`
}

function updateSheet(row, item) {
  const grid = row.querySelector('.lib-frames')
  const count = item.thumbs?.length || 0
  row.classList.toggle('lib-wide', count > 4 || item.duration > 60 || isAudio(item))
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
  const layout = find('[data-act=view]')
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
  let list = false
  let size = 1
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
      ${button('remove', 'trash-2', 'Remove from library')}<div class="grow"></div>${button('cancel', 'x', 'Clear selection')}`
      : ''
  }

  function setSize() {
    root.style.setProperty('--lib-size', sizes[size] + 'px')
    density.title = 'Thumbnail size · ' + ['Small', 'Medium', 'Large'][size]
    density.setAttribute('aria-label', density.title)
  }

  function render() {
    observer.disconnect()
    rows.clear()
    visible = filteredItems()
    const ids = new Set(visible.map((item) => item.id))
    for (const id of picked) if (!ids.has(id)) picked.delete(id)
    const mode = review ? 'review' : list ? 'list' : 'sheets'
    root.dataset.mode = mode
    find('h1').textContent = review ? 'Review inbox' : 'Library'
    layout.hidden = review
    density.hidden = mode !== 'sheets'
    layout.title = list ? 'Show contact sheets' : 'Show list'
    layout.setAttribute('aria-label', layout.title)
    layout.innerHTML =
      icon(list ? 'layout-grid' : 'list') + `<span>${list ? 'Contact sheets' : 'List'}</span>`
    direction.innerHTML = icon(descending ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide')
    direction.title = descending ? 'Sort ascending' : 'Sort descending'
    direction.setAttribute('aria-label', direction.title)
    setSize()
    location.hidden = folder === null
    location.innerHTML =
      folder === null ? '' : button('allFolders', 'x', 'Clear folder filter', folder || 'Local files')
    const header =
      mode === 'list' && visible.length
        ? `<div class="lib-columns">
      ${Object.entries(columns)
        .map(
          ([key, label]) =>
            `<button data-sort="${key}">${label}${sort.value === key ? direction.innerHTML : ''}</button>`,
        )
        .join('')}
      <span>Status</span></div>`
        : ''
    results.innerHTML =
      header +
      visible
        .map((item, i) => {
          const content = review ? reviewRow(item) : list ? listRow(item) : sheet(item)
          const active = actions.current()?.id === item.id ? ' lib-current' : ''
          const focus = highlighted === item.id ? ' lib-highlight' : ''
          return `<article class="lib-row${active}${focus}" data-row="${i}">
        <label class="lib-check"><input type="checkbox" aria-label="Select ${esc(fileTitle(item))}"></label>${content}</article>`
        })
        .join('')
    results.querySelectorAll('article').forEach((row) => {
      const item = visible[row.dataset.row]
      rows.set(item.id, row)
      if (mode === 'sheets') updateSheet(row, item)
      observer.observe(row)
    })
    if (!visible.length) {
      const empty = !actions.items().length
      results.innerHTML = `<div class="empty">${icon(empty ? 'folder-open' : 'search')}${empty ? 'Open a video or audio file to begin.' : 'No files match these filters.'}<br>
        ${empty ? '<button class="secondary" data-act="sources">Open locations</button>' : '<button class="secondary" data-lib="clear">Clear filters</button>'}</div>`
    }
    syncSelection()
  }

  function update(item) {
    const row = rows.get(item.id)
    if (!row || root.hidden) return
    row.querySelector('.lib-length').textContent = lengthText(item)
    if (root.dataset.mode === 'sheets') updateSheet(row, item)
    else if (item.thumbs?.length && !row.querySelector('.poster img')) {
      row.querySelector('.lib-poster').innerHTML = poster(item)
    }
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
    initial = false
    review = nextReview
    render()
  }

  function locate(item) {
    clearFilters()
    review = false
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
      sort.value === key ? !descending : ['opened', 'created', 'modified', 'duration'].includes(key)
    sort.value = key
    render()
  }

  sort.onchange = () => {
    descending = ['opened', 'created', 'modified', 'duration'].includes(sort.value)
    render()
  }
  search.oninput = filter.onchange = render
  layout.onclick = () => {
    list = !list
    render()
  }
  direction.onclick = () => {
    descending = !descending
    render()
  }
  density.onclick = () => {
    size = (size + 1) % sizes.length
    setSize()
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
    const item = visible[event.target.closest('article').dataset.row]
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
    const item = visible[tile.closest('article').dataset.row]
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
    if (!target) return
    if (target.dataset.sort) return orderBy(target.dataset.sort)
    const key = target.dataset.lib
    if (key === 'clear') {
      clearFilters()
      render()
      return
    }
    const row = target.closest('article')
    if (!row) return
    const item = visible[row.dataset.row]
    if (target.type === 'checkbox' || (picked.size && ['seek', 'open', 'wave'].includes(key))) {
      return toggle(item, event.shiftKey)
    }
    const note = item.notes?.[target.closest('[data-note]')?.dataset.note]
    const range = item.ranges?.[target.closest('[data-range]')?.dataset.range]
    switch (key) {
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

  return { show, render, update, selected, locate }
}
