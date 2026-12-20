import { playlistSources } from './playlist-sources.js'
import { $, btn, esc, fmt, icon, toast, run, popup, modal, ask, confirmAction } from './ui.js'

// The same in-memory array is shared only by this family of player windows.
// IndexedDB omits non-enumerable symbol properties when cloning the array.
const listChannel = Symbol.for('queuevid.listChanges')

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
  let allQueues = true
  let tab = 'queue',
    selected = null,
    dragging = null,
    anchor = 0
  const entries = () => (tab === 'queue' ? state.queue : selected?.ids)
  const item = (id) => actions.items().find((x) => x.id === id)
  let channel, shownIDs, suspended = false
  function receiveChange({detail}) {
    if (detail.origin === receiveChange || suspended) return
    if (detail.playlist) {
      if (tab !== 'lists') return
      if (selected && selected !== detail.playlist && detail.playlist !== true) return
      // Preserve the selected track when an earlier row is removed or moved.
      if (selected && shownIDs && selected.ids[anchor] !== shownIDs[anchor]) {
        const next = selected.ids.indexOf(shownIDs[anchor])
        if (next >= 0) anchor = next
      }
    } else {
      if (detail.queue !== state.queue && !(allQueues && tab==='queue')) return
      $('#count').textContent = state.queue.length
      if (tab !== 'queue') return
    }
    dragging = null
    render()
  }
  function subscribe() {
    if (suspended || channel && channel === state.playlists[listChannel]) return
    channel?.removeEventListener('change', receiveChange)
    if (!state.playlists[listChannel]) {
      Object.defineProperty(state.playlists, listChannel, {value: new EventTarget()})
    }
    channel = state.playlists[listChannel]
    channel.addEventListener('change', receiveChange)
  }
  window.addEventListener('pagehide', () => {
    suspended = true
    channel?.removeEventListener('change', receiveChange)
    channel = null
  })
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return
    suspended = false
    render()
  })
  function notify(playlist = null) {
    channel?.dispatchEvent(new CustomEvent('change', {
      detail: {origin:receiveChange, playlist, queue:state.queue},
    }))
  }
  function persist(playlist = null) {
    render()
    actions.save()
    notify(playlist)
  }
  function goto(index, autoplay = true, start = 0) {
    const next = item(state.queue[index])
    if (!next) return
    state.index = index
    return actions.load(next, start, autoplay)
  }
  function open(target, time = 0) {
    let index = state.queue.indexOf(target.id)
    if (index === -1) {
      index = state.queue.push(target.id) - 1
      notify()
    }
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
  function selectedPlaylist() {
    return tab === 'lists' && state.tab === 'lists' && !$('#side').hidden && state.playlists.includes(selected)
      ? selected : null
  }
  function revealPlaylist(list) {
    actions.openLists()
    selectList(list)
  }
  function available(ids) {
    // Another window may remove a file's last reference while the playlist
    // name or source dialog is still open. Never persist an orphan ID.
    const known = new Set(actions.items().map(file => file.id))
    if (ids.every(id => known.has(id))) return true
    toast('The source changed. Choose the files again.')
    return false
  }
  function newList(getIDs, title = 'New playlist') {
    ask(title, 'Playlist name', '', (name) => {
      const ids = getIDs?.() || []
      if (getIDs && (!ids.length || !available(ids))) return
      const list = {name, ids: [...ids]}
      state.playlists.push(list)
      revealPlaylist(list)
      toast('Playlist created')
      actions.save()
      notify(list)
    }, 'Create playlist')
  }
  function saveQueue() {
    const ids = [...state.queue]
    newList(ids.length ? () => ids : null, 'Save queue as playlist')
  }
  function destination(create, existing) {
    const lists = [...state.playlists]
    const box = modal('Add to playlist',
      '<div class="playlistSources"><button class="option">' + icon('plus') + 'New playlist</button>' +
      lists.map(list => '<button class="option">' + icon('list-music') + '<span>' + esc(list.name) +
        '<small>' + list.ids.length + (list.ids.length === 1 ? ' file' : ' files') + '</small></span></button>',
      ).join('') + '</div>')
    box.querySelectorAll('.option').forEach((button, i) => {
      button.onclick = () => {
        box.close()
        run(() => i ? existing(lists[i - 1]) : create())
      }
    })
  }
  function insert(list, ids, after = list.ids.length - 1, reveal = false) {
    if (!state.playlists.includes(list)) return toast('This playlist is no longer available')
    if (!ids.length || !available(ids)) return
    const at = after + 1
    if (selected === list && list.ids.length && at <= anchor) anchor += ids.length
    // Array spreads into splice can overflow the argument stack on large folders.
    list.ids = list.ids.slice(0,at).concat(ids,list.ids.slice(at))
    if (reveal && list !== selectedPlaylist()) revealPlaylist(list)
    else render()
    actions.save()
    notify(list)
    const name = list.name.length > 30 ? list.name.slice(0, 28) + '…' : list.name
    toast(ids.length + ' added to ' + name)
  }
  function appendToPlaylist(list, itemsOrFactory) {
    // A deferred drop stays outside the media store until its destination
    // is confirmed. Dismissing either dialog leaves every collection intact.
    const getIDs = () => {
      const items = typeof itemsOrFactory === 'function' ? itemsOrFactory() : itemsOrFactory
      return (items || []).map(file => file.id)
    }
    const append = target => {
      if (!state.playlists.includes(target)) return toast('This playlist is no longer available')
      insert(target, getIDs(), target.ids.length - 1, true)
    }
    if (list) append(list)
    else destination(() => newList(getIDs), append)
  }
  function addToSelected() {
    const target = selectedPlaylist()
    if (!target) return
    playlistSources({
      target, state, folderPaths,
      library: actions.items().filter(file => file.inLibrary),
      addIDs: ids => insert(target, ids),
      addEntries: entries => {
        if (entries.length) appendToPlaylist(target, () => actions.importEntries(entries))
      },
    })
  }
  function choosePlaylist(items) {
    const ids = items.map(file => file.id)
    destination(() => newList(() => ids), list => {
      const lookup = new Map(actions.items().map(file => [file.id, file]))
      const previous = list.ids
      const options = previous.map((id, i) =>
        '<option value="' + i + '">' + (i + 1) + ' · ' + esc(lookup.get(id)?.title) + '</option>',
      ).join('')
      const box = modal(
        list.name,
        '<div class="item"><label for="after">Insert after</label><select id="after" style="max-width:100%"><option value="-1">Start of playlist</option>' +
          options +
          '</select></div><div class="actions"><button class="secondary">Add next</button><button class="primary">Add to end</button></div>',
      )
      $('#after').value = list === selected ? String(anchor) : String(list.ids.length - 1)
      box.querySelectorAll('.actions button').forEach((button, k) => {
        button.onclick = () => {
          box.close()
          if (!k && list.ids !== previous) return toast('The playlist changed. Choose the insertion point again.')
          insert(list, ids, k ? list.ids.length - 1 : +$('#after').value)
        }
      })
    })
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
    persist(selected)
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
    persist(playlist)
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
    if(tab==='queue' && (actions.pinned() || (allQueues && actions.queuePeers().length))) return render()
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
    const players = tab === 'queue' ? actions.matches(media) : []
    const poster = media.poster || media.thumbs?.[0]?.url
    const type = media.name.split('.').pop().toUpperCase()
    const status =
      media.demo != null ? (media.demo === 0 ? '900p' : '540p') : !media.file && !media.offline && !media.linkedPath ? 'Reconnect' : media.status
    return (
      '<article draggable="true" class="qRow ' +
      (current ? 'current' : players.length ? 'otherPlayer' : '') +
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
      esc(players.length ? players.map(h => h.label + (h.player.playing() ? " ▶" : " Ⅱ")).join(" · ") : status) +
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
      return '<div class="empty playlistEmpty">' + icon('list-music') +
        '<strong>This playlist is empty</strong>Drop files or folders here, or use Add media.</div>'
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
    subscribe()
    if (selected && !state.playlists.includes(selected)) selected = null
    if (selected) anchor = Math.max(0, Math.min(anchor, selected.ids.length - 1))
    shownIDs = selected?.ids
    btn('queueMenu').hidden = tab === 'lists' && !selected
    btn('queueMenu').title = tab === 'lists' ? 'Playlist options' : 'Queue options'
    btn('queueMenu').setAttribute('aria-label',btn('queueMenu').title)
    $('#count').textContent = state.queue.length
    const repeatButton = btn('repeat')
    repeatButton.querySelector('span').textContent = names[state.repeat]
    repeatButton.classList.toggle('on',!!state.repeat)
    repeatButton.title = names[state.repeat]
    btn('shuffle').disabled = state.queue.length - (actions.current() ? state.index+1 : 0) < 2
    const peers = actions.queuePeers()
    const nav = $('#queueViews')
    nav.hidden = tab !== 'queue'
    if(!nav.hidden) {
      const pinned = actions.pinned()
      const combined = allQueues && !pinned
      const activeHost = actions.activeHost()
      const button = (index,label,on) => '<button aria-pressed="'+on+'" data-queue-view="'+index+'">'+esc(label)+'</button>'
      const markup = button(-1,'All players',combined) + (peers.length ?
        peers.map((h,i)=>button(i,h.label,!combined && (pinned || activeHost)===h)).join('') :
        button(0,state.playerName || 'Player 1',!combined))
      if(nav.innerHTML!==markup)nav.innerHTML=markup
      nav.onclick = e => {
        const choice=e.target.closest('[data-queue-view]')
        if(!choice)return
        allQueues=+choice.dataset.queueView===-1
        if(pinned)actions.follow()
        const h=peers[+choice.dataset.queueView]
        if(h)actions.activate(h)
        render()
      }
      if(combined && peers.length) {
        $('#count').textContent=peers.reduce((n,h)=>n+h.childState.queue.length,0)
        bottom.parentElement.hidden=false
        btn('queueMenu').hidden=true
        bottom.innerHTML='<button class="add" data-act="addFiles">'+icon('plus')+'Add to '+esc(activeHost?.label || 'active queue')+'</button>' 
        const lookup=new Map(actions.items().map(m=>[m.id,m]))
        rows.innerHTML=peers.map((h,i)=>'<section class="queueGroup"><button class="groupTitle" data-group="'+i+'">'+esc(h.label)+' · '+h.childState.queue.length+' files</button>'+
          h.childState.queue.map((id,j)=>{
            const m=lookup.get(id)
            if(!m)return ''
            const current=h.childState.index===j && h.player.active()?.id===id
            const status=current ? (h.player.playing()?'Playing':'Paused') : fmt(m.duration)
            const poster=m.poster || m.thumbs?.[0]?.url
            return '<button class="groupMedia '+(current?(h===activeHost?'current':'otherPlayer'):'')+'" data-group="'+i+'" data-entry="'+j+'">'+
              (poster?'<img alt="" src="'+esc(poster)+'">':icon('film'))+'<span>'+esc(m.title)+'</span><small>'+status+'</small></button>'
          }).join('')+'</section>').join('')
        rows.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{
          const h=peers[+b.dataset.group]
          if(!h?.alive)return
          const index=b.dataset.entry
          allQueues=index!==undefined
          actions.activate(h)
          if(index===undefined)render()
          else if(h.childState.index===+index && h.player.active())h.view.focus()
          else goto(+index)
        })
        return
      }
    }
    const pinned=tab==='queue' && actions.pinned()
    const separate=pinned && pinned!==actions.activeHost()
    bottom.parentElement.hidden=!!separate
    if(separate) {
      rows.innerHTML='<div class="pinnedQueue"><strong>'+esc(pinned.label)+' · Pinned queue</strong> <button data-follow>Follow active</button>'+
        pinned.childState.queue.map((id,i)=>'<button class="option" data-pinned="'+i+'">'+esc(item(id)?.title || id)+(pinned.childState.index===i ? ' · '+(pinned.player.playing()?'Playing':'Paused') : '')+'</button>').join('')+'</div>'
      rows.querySelector('[data-follow]').onclick=actions.follow
      for(const el of rows.querySelectorAll('[data-pinned]'))el.onclick=()=>{
        const i=+el.dataset.pinned
        actions.activate(pinned,true)
        if(i!==pinned.childState.index)goto(i)
      }
      return
    }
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
        '<div class="empty playlistEmpty">' + icon('list-music') +
        '<strong>No playlists yet</strong>Create an empty playlist or drop files and folders here.</div>'
      bottom.innerHTML =
        '<button class="add" data-act="emptyPlaylist">' + icon('plus') + 'New playlist</button>' +
        (state.queue.length ? '<button data-act="newList" aria-label="Save queue as playlist" title="Save queue as playlist">' +
          icon('list-plus') + '<span>Save queue as playlist</span></button>' : '')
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
        '</span><small>' + ids.length + (ids.length === 1 ? ' file' : ' files') + '</small></button>'
      : ''
    rows.innerHTML = title + (html || emptyList())
    for (const image of rows.querySelectorAll('.poster img')) {
      const pos = Number(image.closest('[data-pos]').dataset.pos)
      actions.thumbnails.watch(image, lookup.get(ids[pos]))
    }
    bottom.innerHTML = selected
      ? '<button class="add" data-act="playlistMedia">' + icon('plus') + 'Add media</button>' +
        '<button data-act="playList" title="Play from selected" aria-label="Play from selected">' +
        icon('play') + '<span>Play from selected</span></button>' +
        '<button data-act="appendList" title="Add all to queue" aria-label="Add all to queue">' +
        icon('list-end') + '<span>Add all to queue</span></button>'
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
        (actions.endSession && (ids.length || actions.resumeCount?.())
          ? '<button data-act="endSession" title="End session" aria-label="End session">' +
            icon('circle-x') + '<span>End session</span></button>'
          : '') +
        '</div>'
    if (selected && !ids.length) {
      for (const button of bottom.querySelectorAll('[data-act=playList],[data-act=appendList]')) button.disabled = true
    }
  }
  rows.addEventListener('click', (e) => {
    const el = e.target.closest('[data-pos]')
    const list = e.target.closest('[data-list]')
    if (list) return selectList(state.playlists[+list.dataset.list])
    if (!el) return
    const i = +el.dataset.pos
    const ids = entries()
    const media = item(ids?.[i])
    if (!media) return render()
    if (e.target.closest('[data-act=rowMenu]')) {
      const guarded = action => () => {
        if (ids !== entries() || ids[i] !== media.id) return toast('The list changed. Select the file again.')
        action()
      }
      actions.menu(e, media, [
        i > 0 && ['move-up', 'Move up', guarded(() => reorder(i, i - 1))],
        i < ids.length - 1 && ['move-down', 'Move down', guarded(() => reorder(i, i + 1))],
        ['x', selected ? 'Remove from playlist' : 'Remove from queue', guarded(() => removeEntries((_, index) => index === i))],
        media.folder && ['folder', selected ? 'Remove folder from playlist…' : 'Remove folder from queue…', guarded(() => removeFolder(media))],
      ])
    } else if (selected) {
      anchor = i
      render()
    } else if (!actions.choosePlayer(e.target.closest("button") || el,actions.matches(media))) goto(i)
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
    const first = actions.current() ? Math.max(0,state.index+1) : 0
    for (let i = state.queue.length - 1; i > first; i--) {
      const j = first + Math.floor(Math.random() * (i-first+1))
      const swap = state.queue[i]
      state.queue[i] = state.queue[j]
      state.queue[j] = swap
    }
    persist()
  }
  function queueMenu(el) {
    const ids = new Set(entries())
    const target = selected
    const folderAction = actions.items().some((file) => file.folder && ids.has(file.id)) &&
      ['folder', 'Remove a folder…', () => target === selected && removeFolder()]
    popup(
      el,
      selected
        ? [
            ['plus', 'Add media', addToSelected],
            target.ids.length > 0 && ['play', 'Play playlist', () => target === selected && setQueue(target.ids)],
            folderAction,
            [
              'pencil',
              'Rename playlist',
              () =>
                ask('Rename playlist', 'Name', target.name, (name) => {
                  if (!state.playlists.includes(target)) return toast('Playlist already removed')
                  target.name = name
                  persist(target)
                }),
            ],
            [
              'trash-2',
              'Remove playlist',
              () =>
                confirmAction('Remove playlist?', 'Remove “' + target.name + '”? Files and other lists stay unchanged.', 'Remove', () => {
                  const index = state.playlists.indexOf(target)
                  if (index < 0) return toast('Playlist already removed')
                  state.playlists.splice(index, 1)
                  persist(target)
                }),
              'danger',
            ],
          ]
        : [
            ['list-plus', 'Save queue as playlist', saveQueue],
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
    removeIds, removeAt: i => removeEntries((_,index)=>index===i,null),
    selectedPlaylist,
    playlistsChanged: () => notify(true),
    appendToPlaylist,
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
      emptyPlaylist: () => newList(),
      playlistMedia: addToSelected,
      newList: saveQueue,
      shuffle,
      repeat,
      queueMenu,
      playList: () => setQueue(selected.ids, anchor),
      appendList: () => {
        add(selected.ids.map(item), 'last')
        actions.openQueue()
      },
      prev: () => {
        if (actions.time() > 5) return actions.restart()
        if (!state.queue.length) return
        const i = (Math.max(0,state.index)-1+state.queue.length)%state.queue.length
        return goto(i,true,state.positions?.[state.queue[i]] || 0)
      },
      next: () => move(1),
    },
  }
}
