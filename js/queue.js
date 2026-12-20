import { $, btn, esc, fmt, icon, toast, run, popup, modal, ask, confirmAction } from './ui.js'

// Keep the host or drive as the root. Comparing complete path components
// avoids treating e.g. "Clips 2" as part of "Clips".
function folderPaths(folder) {
  const path = /^(?:[A-Za-z]:|\\\\)/.test(folder) ? folder.replace(/\\/g, '/') : folder
  const root = path.match(/^(?:sftp:\/\/[^/]+|\/\/[^/]+\/[^/]+|[A-Za-z]:|\/)/)?.[0] || ''
  const paths = root ? [root] : []
  let parent = root
  for (const part of path.slice(root.length).split('/')) {
    if (!part) continue
    parent += (parent && parent !== '/' ? '/' : '') + part
    paths.push(parent)
  }
  return paths
}

// The caller owns the membership change. In particular, removing from
// Library may require another prompt about the other collections.
export function chooseFolderRemoval(files, scope, remove, initialMedia) {
  const folders = new Map()
  const choices = new Set()
  for (const file of files) {
    if (!file?.folder || folders.has(file.id)) continue
    const paths = folderPaths(file.folder)
    folders.set(file.id, paths)
    for (const path of paths) choices.add(path)
  }
  if (!choices.size) return toast('No folder information available')
  const paths = [...choices].sort((a, b) => a.localeCompare(b))
  const box = modal(
    'Remove folder from ' + scope,
    '<div class="item"><label for="removeFolder">Folder</label>' +
      '<select id="removeFolder" style="max-width:100%">' +
      paths.map((path, i) => '<option value="' + i + '">' + esc(path) + '</option>').join('') +
      '</select></div><label class="check"><input type="checkbox" checked>Include subfolders</label>' +
      '<p aria-live="polite"></p><p>Original files stay on disk.</p>' +
      '<div class="actions"><button data-close>Cancel</button><button class="primary">Remove</button></div>',
  )
  const picker = box.querySelector('select')
  const recursive = box.querySelector('input')
  const button = box.querySelector('.primary')
  const initial = folders.get(initialMedia?.id) || folders.values().next().value
  picker.selectedIndex = paths.indexOf(initial.at(-1))
  let targets = []
  function update() {
    const path = paths[picker.selectedIndex]
    targets = files.filter((file) => {
      const parts = folders.get(file?.id)
      return recursive.checked ? parts?.includes(path) : parts?.at(-1) === path
    })
    const count = targets.length
    box.querySelector('p').textContent =
      'Remove ' + count + (count === 1 ? ' entry' : ' entries') + ' under “' + path + '” from ' + scope + '?'
    button.disabled = !count
  }
  picker.onchange = recursive.onchange = update
  update()
  button.onclick = () => {
    box.close()
    run(() => remove(targets))
  }
}

export function queue(state, actions) {
  const rows = $('#rows'),
    bottom = $('#sidebottom')
  const names = [
    'Repeat off',
    'Repeat file once',
    'Repeat file indefinitely',
    'Repeat queue once',
    'Repeat queue indefinitely',
  ]
  let tab = 'queue',
    selected = null,
    dragging = null,
    anchor = 0
  const entries = () => (tab === 'queue' ? state.queue : selected?.ids)
  const item = (id) => actions.items().find((x) => x.id === id)
  function persist() {
    render()
    actions.save()
  }
  function goto(index, autoplay = true, start = 0) {
    const next = item(state.queue[index])
    if (!next) return
    state.index = index
    return actions.load(next, start, autoplay)
  }
  function open(target, time = 0) {
    let index = state.queue.indexOf(target.id)
    if (index === -1) index = state.queue.push(target.id) - 1
    return goto(index, true, time)
  }
  function move(step, ended = false) {
    if (!state.queue.length) return
    const max = state.queue.length - 1
    if (ended && [1, 2].includes(state.repeat)) {
      if (state.repeat === 1) state.repeat = 0
      actions.restart()
      persist()
      return
    }
    if (state.index + step > max && ended) {
      if (![3, 4].includes(state.repeat)) return
      if (state.repeat === 3) state.repeat = 0
    }
    goto((state.index + step + max + 1) % (max + 1))
  }
  function add(items, where) {
    if (!items.length) return
    if (where === 'playlist') return choosePlaylist(items)
    const ids = items.map((x) => x.id)
    const index = where === 'next' ? state.index + 1 : state.queue.length
    state.queue.splice(index, 0, ...ids)
    toast(ids.length + ' added to queue')
    persist()
  }
  function newList(ids = state.queue) {
    ask('Save playlist', 'Playlist name', '', (name) => {
      const list = { name, ids: [...ids] }
      state.playlists.push(list)
      actions.openLists()
      selectList(list)
      toast('Playlist saved')
      actions.save()
    })
  }
  function choosePlaylist(items) {
    const ids = items.map((x) => x.id)
    const lists = state.playlists
    const box = modal(
      'Add to playlist',
      '<button class="option">' +
        icon('plus') +
        'New playlist</button>' +
        lists
          .map((list) => '<button class="option">' + icon('list-video') + esc(list.name) + '</button>')
          .join(''),
    )
    box.querySelectorAll('.option').forEach(
      (b, i) =>
        (b.onclick = () => {
          if (!i) {
            box.close()
            newList(ids)
            return
          }
          const list = lists[i - 1]
          const options = list.ids
            .map(
              (id, j) => '<option value="' + j + '">' + (j + 1) + ' · ' + esc(item(id)?.title) + '</option>',
            )
            .join('')
          modal(
            list.name,
            '<div class="item"><label for="after">Insert after</label><select id="after" style="max-width:100%"><option value="-1">Start of playlist</option>' +
              options +
              '</select></div><div class="actions"><button class="secondary">Add next</button><button class="primary">Add to end</button></div>',
          )
          $('#after').value = list === selected ? String(anchor) : String(list.ids.length - 1)
          box.querySelectorAll('.actions button').forEach(
            (button, k) =>
              (button.onclick = () => {
                list.ids.splice(k ? list.ids.length : +$('#after').value + 1, 0, ...ids)
                box.close()
                persist()
                toast('Added to ' + list.name)
              }),
          )
        }),
    )
  }
  function setQueue(ids, index = 0, play = true) {
    state.queue = [...ids]
    actions.openQueue()
    state.index = ids.length ? index : -1
    if (ids.length) goto(index, play)
    else actions.stop()
    persist()
  }
  function repeat(target) {
    popup(
      target,
      names.map((name, i) => [
        state.repeat === i ? 'check' : i === 1 ? 'repeat-1' : 'repeat',
        name,
        () => {
          state.repeat = i
          toast(name)
          persist()
        },
        state.repeat === i ? 'on' : '',
      ]),
    )
  }
  function selectList(list = null) {
    selected = list
    anchor = 0
    tab = 'lists'
    render()
  }
  function selectQueue() {
    selected = null
    tab = 'queue'
    render()
  }
  function reorder(from, to) {
    const ids = entries()
    if (!ids || to < 0 || to >= ids.length || to === from) return
    const order = ids.map((_, i) => i)
    order.splice(to, 0, ...order.splice(from, 1))
    const sorted = order.map((i) => ids[i])
    if (tab === 'queue') {
      state.index = order.indexOf(state.index)
      state.queue = sorted
    } else {
      anchor = order.indexOf(anchor)
      selected.ids = sorted
    }
    persist()
  }
  function removeEntries(matches, playlist = selected, advance = true) {
    // Track positions, not file IDs. The same file may appear more than once.
    const ids = playlist ? playlist.ids : state.queue
    const cursor = playlist ? anchor : state.index
    let next = cursor, removedCurrent = false
    const kept = ids.filter((id, i) => {
      if (!matches(id, i)) return true
      if (i < cursor) next--
      if (i === cursor) removedCurrent = true
      return false
    })
    if (ids.length === kept.length) return
    next = Math.min(next, kept.length - 1)
    if (playlist) {
      playlist.ids = kept
      anchor = Math.max(0, next)
    } else {
      state.queue = kept
      state.index = next
      if (removedCurrent) {
        const current = actions.current()
        const duplicate = current && current.id === ids[cursor] ? kept.indexOf(current.id) : -1
        if (duplicate >= 0) state.index = duplicate
        else if (advance && kept.length && current) goto(next, actions.playing())
        else actions.stop()
      }
    }
    persist()
  }
  function removeIds(ids) {
    const removed = new Set(ids)
    removeEntries((id) => removed.has(id), null, false)
  }
  function removeFolder(media) {
    const ids = entries()
    const lookup = new Map(actions.items().map((file) => [file.id, file]))
    const scope = selected ? 'playlist “' + selected.name + '”' : 'Queue'
    chooseFolderRemoval(ids.map((id) => lookup.get(id)), scope, (files) => {
      if (ids !== entries()) return toast('The list changed. Choose a folder again.')
      const removed = new Set(files.map((file) => file.id))
      removeEntries((id) => removed.has(id))
    }, media)
  }
  function updateItem(target) {
    const ids = entries()
    if (!ids) return
    const total = bottom.querySelector('.grow')
    if (total && tab === 'queue') {
      const durations = new Map(actions.items().map((entry) => [entry.id, entry.duration || 0]))
      const seconds = ids.reduce((sum, id) => sum + (durations.get(id) || 0), 0)
      total.textContent = ids.length + ' ' + (ids.length === 1 ? 'file' : 'files') + '  ·  ' + fmt(seconds)
    }
    ids.forEach((id, i) => {
      if (id === target.id) {
        const el = rows.querySelector('[data-pos="' + i + '"]')
        if (!el) return
        el.outerHTML = row(target, i)
        const image = rows.querySelector('[data-pos="' + i + '"] .poster img')
        if (image) actions.thumbnails.watch(image, target)
      }
    })
  }
  function row(media, i) {
    const current = tab === 'queue' ? state.index === i && actions.current() === media : anchor === i
    const poster = media.poster || media.thumbs?.[0]?.url
    const type = media.name.split('.').pop().toUpperCase()
    const status =
      media.demo != null ? (media.demo === 0 ? '900p' : '540p') : !media.file && !media.offline && !media.linkedPath ? 'Reconnect' : media.status
    return (
      '<article draggable="true" class="qRow ' +
      (current ? 'current' : '') +
      '" data-pos="' +
      i +
      '">' +
      '<span class="grip">' +
      icon('grip-vertical') +
      '</span><button class="info" title="' +
      esc(media.name) +
      '">' +
      '<span class="poster">' +
      (poster ? '<img alt="" draggable="false" src="' + esc(poster) + '">' : icon('audio-lines')) +
      (current && tab === 'queue' ? '<em><b></b><b></b><b></b></em>' : '') +
      (media.duration ? '<time>' + fmt(media.duration) + '</time>' : '') +
      '</span>' +
      '<span class="grow"><span class="qTitle ellipsis">' +
      esc(media.title) +
      '</span>' +
      '<span class="qMeta ellipsis">' +
      esc(type) +
      ' &nbsp;·&nbsp; ' +
      esc(status) +
      '</span></span></button>' +
      '<button data-act="rowMenu" aria-label="Options for ' +
      esc(media.title) +
      '">' +
      icon('ellipsis-vertical') +
      '</button></article>'
    )
  }
  function emptyList() {
    if (selected) {
      return '<div class="empty">' + icon('list-music') + 'This playlist is empty. Use Add to playlist on any file.</div>'
    }
    const count = actions.resumeCount?.() || 0
    const resume = count && actions.resumeSession
      ? '<button class="secondary" data-act="resumeSession">Resume session · ' +
        count + (count === 1 ? ' file' : ' files') + '</button>'
      : ''
    return '<div class="empty">' + icon('list-video') + 'Your queue is empty.' +
      '<div class="queueActions"><button class="primary" data-act="' +
      (actions.pick ? 'pickQueueFiles' : 'open') + '">Open files</button>' + resume + '</div></div>'
  }
  function render() {
    btn('queueMenu').hidden = tab === 'lists' && !selected
    btn('queueMenu').title = tab === 'lists' ? 'Playlist options' : 'Queue options'
    btn('queueMenu').setAttribute('aria-label',btn('queueMenu').title)
    $('#count').textContent = state.queue.length
    const ids = entries()
    if (!ids) {
      rows.innerHTML =
        state.playlists
          .map(
            (list, i) =>
              '<button class="listName" data-list="' +
              i +
              '">' +
              icon('list-video') +
              '<span class="ellipsis">' +
              esc(list.name) +
              '</span><small>' +
              list.ids.length +
              '</small>' +
              icon('chevron-right') +
              '</button>',
          )
          .join('') ||
        '<div class="empty">' + icon('list-music') + 'Save the current queue as your first playlist.</div>'
      bottom.innerHTML =
        '<button class="add" data-act="newList">' + icon('plus') + 'Save queue as playlist</button>'
      return
    }
    const lookup = new Map(actions.items().map((x) => [x.id, x]))
    let total = 0
    const html = ids
      .map((id, i) => {
        const media = lookup.get(id)
        if (!media) return ''
        total += media.duration || 0
        return row(media, i)
      })
      .join('')
    const title = selected
      ? '<button data-act="backToLists" class="listName">' +
        icon('chevron-left') +
        '<span class="ellipsis">' +
        esc(selected.name) +
        '</span></button>'
      : ''
    rows.innerHTML = title + (html || emptyList())
    for (const image of rows.querySelectorAll('.poster img')) {
      const pos = Number(image.closest('[data-pos]').dataset.pos)
      actions.thumbnails.watch(image, lookup.get(ids[pos]))
    }
    bottom.innerHTML = selected
      ? '<button class="add" data-act="playList">' +
        icon('play') +
        'Play from selected</button><button data-act="appendList">' +
        icon('list-end') +
        'Add all to queue</button>'
      : '<button class="add" data-act="addFiles">' +
        icon('plus') +
        'Add to queue</button><div class="flex"><span class="grow">' +
        ids.length +
        ' ' +
        (ids.length === 1 ? 'file' : 'files') +
        ' &nbsp;·&nbsp; ' +
        fmt(total) +
        '</span>' +
        '<button data-act="newList" title="Save queue as playlist">' +
        icon('list-plus') +
        '</button>' +
        '<button data-act="shuffle" title="Shuffle queue">' +
        icon('shuffle') +
        '</button>' +
        '<button class="' +
        (state.repeat ? 'on' : '') +
        '" data-act="repeat" title="' +
        names[state.repeat] +
        '">' +
        icon(state.repeat === 1 || state.repeat === 3 ? 'repeat-1' : 'repeat') +
        '</button>' +
        (actions.endSession && (ids.length || actions.resumeCount?.())
          ? '<button data-act="endSession" title="End session" aria-label="End session">' +
            icon('circle-x') + '<span>End session</span></button>'
          : '') +
        '</div>'
    if (selected && !ids.length) {
      for (const button of bottom.querySelectorAll('button')) button.disabled = true
    }
  }
  rows.addEventListener('click', (e) => {
    const el = e.target.closest('[data-pos]')
    const list = e.target.closest('[data-list]')
    if (list) return selectList(state.playlists[+list.dataset.list])
    if (!el) return
    const i = +el.dataset.pos
    const media = item(entries()[i])
    if (e.target.closest('[data-act=rowMenu]')) {
      actions.menu(e, media, [
        i > 0 && ['move-up', 'Move up', () => reorder(i, i - 1)],
        i < entries().length - 1 && ['move-down', 'Move down', () => reorder(i, i + 1)],
        ['x', selected ? 'Remove from playlist' : 'Remove from queue', () => removeEntries((_, index) => index === i)],
        media.folder && ['folder', selected ? 'Remove folder from playlist…' : 'Remove folder from queue…', () => removeFolder(media)],
      ])
    } else if (selected) {
      anchor = i
      render()
    } else goto(i)
  })
  rows.ondragstart = (e) => {
    const row = e.target.closest('[data-pos]')
    if (row) {
      dragging = +row.dataset.pos
      e.dataTransfer.setData('text/plain', String(dragging))
    }
  }
  rows.ondragover = (e) => {
    if (dragging == null) return
    e.preventDefault()
    rows.querySelector('.over')?.classList.remove('over')
    e.target.closest('[data-pos]')?.classList.add('over')
  }
  rows.ondragend = () => {
    dragging = null
    rows.querySelector('.over')?.classList.remove('over')
  }
  rows.ondrop = (e) => {
    if (dragging == null) return
    e.preventDefault()
    const to = e.target.closest('[data-pos]')
    if (to) reorder(dragging, +to.dataset.pos)
    dragging = null
  }
  function shuffle() {
    for (let i = state.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      if (state.index === i) state.index = j
      else if (state.index === j) state.index = i
      const swap = state.queue[i]
      state.queue[i] = state.queue[j]
      state.queue[j] = swap
    }
    persist()
  }
  function queueMenu(el) {
    const ids = new Set(entries())
    const folderAction = actions.items().some((file) => file.folder && ids.has(file.id)) &&
      ['folder', 'Remove a folder…', () => removeFolder()]
    popup(
      el,
      selected
        ? [
            selected.ids.length > 0 && ['play', 'Play playlist', () => setQueue(selected.ids)],
            folderAction,
            [
              'pencil',
              'Rename playlist',
              () =>
                ask('Rename playlist', 'Name', selected.name, (name) => {
                  selected.name = name
                  persist()
                }),
            ],
            [
              'trash-2',
              'Remove playlist',
              () =>
                confirmAction('Remove playlist?', 'Remove “' + selected.name + '”? Files and other lists stay unchanged.', 'Remove', () => {
                  state.playlists.splice(state.playlists.indexOf(selected), 1)
                  selectList()
                  persist()
                }),
              'danger',
            ],
          ]
        : [
            ['list-plus', 'Save queue as playlist', () => newList()],
            ['library', 'Choose from library', actions.library],
            ['circle-check', 'Mark reviewed and play next', () => actions.reviewNext(actions.current())],
            ['square', 'Stop and close file', actions.stop],
            folderAction,
            ids.size > 0 && [
              'trash-2',
              'Clear queue',
              () =>
                confirmAction('Clear queue?', 'Files and other lists stay unchanged.', 'Clear queue', () =>
                  setQueue([]),
                ),
              'danger',
            ],
          ],
    )
  }
  return {
    render,
    show(name) {
      if (name === 'lists') selectList()
      else selectQueue()
    },
    updateItem,
    removeIds,
    setQueue,
    move,
    open,
    add,
    goto,
    repeat,
    repeatLabel: () => names[state.repeat],
    commands: {
      pickQueueFiles: () => actions.pick?.(),
      resumeSession: () => actions.resumeSession?.(),
      endSession: () => actions.endSession?.(),
      backToLists: () => selectList(),
      newList: () => newList(),
      shuffle,
      repeat,
      queueMenu,
      playList: () => setQueue(selected.ids, anchor),
      appendList: () => {
        add(selected.ids.map(item), 'last')
        actions.openQueue()
      },
      prev: () => move(-1),
      next: () => move(1),
    },
  }
}
