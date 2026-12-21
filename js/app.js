import { librarySources } from './playlist-sources.js'
import {libraryArchives} from './library-archive.js'
import { playerWindows, takeTabs, takePlayer, canPop, playerInstance } from './player-window.js'
import { configureDrops } from './drop.js'
import { updatePanel,bindUpdates } from './updates.js'
import {
  $,
  btn,
  icon,
  esc,
  fmt,
  toast,
  run,
  report,
  modal,
  ask,
  popup,
  confirmAction,
  decorate,
} from './ui.js'
import * as store from './storage.js'
import * as bridge from './bridge.js'
import { openExport } from './export.js'
import { downloads } from './downloads.js'
import {backgroundPlayback} from './background.js'
import {companionSetup as companionInfo} from './setup.js'
import { player } from './player.js'
import { configureTabs } from './tabs.js'
import { tapSettings } from './touch-controls.js'
import { screenMode } from './screen.js'
import { sessions } from './session.js'
import { queue, chooseFolderRemoval } from './queue.js'
import { library, fileDetails } from './library.js'
import { workspace } from './workspace.js'
import { previews } from './previews.js'
import { indexer, sampleItems, setupSample, sampleFile } from './indexer.js'

const recovered = takeTabs()
const host = takePlayer()
const hasHost = () => host?.alive && host.catalog.alive && !host.owner.closed
const desktop = location.protocol === 'queuevid:'
const temporary = new URLSearchParams(location.search).has('temporary')
btn('downloads').hidden = desktop || bridge.isLocal()
decorate()

async function within(operation, milliseconds, fallback) {
  let timer
  try {
    return await Promise.race([
      operation, new Promise(resolve => { timer = setTimeout(() => resolve(fallback), milliseconds) })
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function restore(item) {
  if (!item.file && (item.offline || item.handle)) {
    const file = await within(store.restoreFile(item).catch(() => null), 3500, null)
    if (file && !item.file) item.file = file
  }
}
let items = [],
  page = null,
  request = 0,
  saving,
  deferredInstall,
  unavailable = false
const state = {
  queue: [],
  index: -1,
  repeat: 0, positions:{},
  playlists: [],
  pathFolders: [],
  background: true,
  libraryView: 'cards',
  librarySize: 1,
  previewMode: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'all',
  previewSeconds: 3,
  previewFade: true,
  previewResume: 'all',
  playerSize: 'balanced',
  playerPercent: 43,
  pinned: true,
  software: false,
  ambient: true,
  filmOpen: false,
  tab: 'queue',
  hideBrowser: true,
  rememberSession: true,
  bars: false,
  rate: 1,
  level: 0.8,
  restore: true,
}
const session = sessions(state)
const screen = screenMode(state)
const active = () => deck.active()
const thumbnails = previews(active)
let previewPaused = false
function applyPreviewSettings() {
  const running = state.previewMode !== 'off' && !previewPaused
  thumbnails.configure({mode: state.previewMode, seconds: state.previewSeconds, fade: state.previewFade, paused: previewPaused})
  const toggle = btn('posterToggle')
  toggle.title = running ? 'Pause thumbnail previews' : 'Start thumbnail previews'
  toggle.setAttribute('aria-label', toggle.title)
  toggle.innerHTML = icon(running ? 'pause' : 'play')
  $('#previewSummary').textContent = running ? state.previewSeconds + ' s' : previewPaused ? 'Paused' : 'Off'
  $('#posterControls').classList.toggle('running', running)
  if (running) state.previewResume = state.previewMode
}
const index = indexer((item, mode) => {
  if (active() === item) { deck.refresh(true); layout.surface(item) }
  if (mode === 'thumbs') list.updateItem(item)
  if (browsing()) browser.update(item)
})
const localDeck = player({
  playerInstance, canPop, newPlayer: () => windows.create(),
  popOut: () => windows.detach(),
  layout: showTabs,
  startPlayer: () => windows.automatic(true),
  hasHost, linked: () => !!host && windows.peers().length===1,
  parentLists: showTabs,
  dockPlayer: () => windows.showController(host,true),
  independent: !!host && !host.main,
  save, screen, sources, resumeCount:session.count, resumeSession,
  queued: () => state.queue.length,
  software: () => !!state.software,
  background: () => state.background,
  watched(item) {
    if (browsing()) browser.update(item)
    save()
  },
  ready(item) {
    layout.surface(item)
    index.active(item)
    list.updateItem(item)
  },
  changed,
  connect,
  companionInfo,
  ended: () => list.move(1, true),
  stop,
  settings,
  open: () => run(() => pick('open')),
  restart: () => list.goto(Math.max(0, state.index)),
  index: (item) => index.schedule(item, 'thumbs', true),
  note: () => note(active()),
  repeatLabel: () => list.repeatLabel(),
  repeat: () => list.repeat(btn('more')),
})
const windows = playerWindows(localDeck,state,{
  catalog: host?.catalog || recovered?.catalog,
  renderCollections: () => { if (ready && browsing()) browser.render() },
  items: () => items,
  resize: () => layout.resize(),
  save,changed,
  restore(item,time,play,picture) {
    if (item) run(() => load(item,time,play,false,picture))
    else stop()
  },
})
const deck = windows.deck
const layout = workspace(state, localDeck, save, windows)
const browsing = () => page === 'library' || page === 'review'
const list = queue(state, {
  importEntries,
  pinned:()=>windows.pinned(), activeHost:windows.activeHost,
  activate:windows.activate,follow:()=>windows.pinQueue(null),
  queuePeers: () => playerInstance ? [] : windows.peers(),
  matches: media => windows.peers().filter(h=>h.player.active()?.id===media.id),
  choosePlayer: windows.choose,
  time:()=>deck.media().currentTime || 0,
  resumeCount: session.count, resumeSession, endSession, pick: () => pick(),
  openLists: () => view('lists'),
  openQueue: () => { if (page === 'lists') view('queue') },
  thumbnails,
  items: () => items,
  current: active,
  load,
  stop,
  playing: () => deck.playing(),
  menu,
  reviewNext,
  save,
  library: () => view('library'),
  restart: () => {
    deck.seek(0, false)
    deck.play()
  },
})
backgroundPlayback(localDeck,list,{stop,enabled:()=>state.background})
function backgroundSetting(enabled) {
  state.background = enabled
  document.documentElement.dataset.backgroundPlayback = String(enabled)
  deck.background.preferenceChanged()
}
const collection = () => items.filter(item => page === 'review' ? item.inReview : item.inLibrary)
const browser = library({
  preferences: state,
  save,
  thumbnails,
  items: collection,
  current: active,
  menu, share,
  change: changed,
  reviewNext,
  exportRanges,
  note,
  remove,
  toast,
  open: list.open,
  add: list.add,
  index: (item) => index.schedule(item, 'thumbs', true),
  async replayRange(item, range) {
    await list.open(item, range.start)
    if (active() === item) {
      deck.range(range.start, range.end)
      deck.setLoop(true)
    }
  },
})
const archivePanel=libraryArchives(state,{
  items:()=>items,selected:()=>browser.selected(),
  removeQueues(ids) {
    list.removeIds(ids)
    for (const h of windows.peers()) if(h!==windows.activeHost())h.controls.removeIds(ids)
    session.exclude(ids)
    for(const s of state.closedPlayers || []) {
      const removedBefore=s.queue.slice(0,s.index).filter(id=>ids.has(id)).length
      s.queue=s.queue.filter(id=>!ids.has(id))
      s.index=Math.min(s.queue.length-1,Math.max(0,s.index-removedBefore))
    }
  },
  changed(originals){list.playlistsChanged();windows.collectionsChanged();browser.render();changed();return commit(originals)},
  workspace(){
    const players=windows.peers().map(windows.snapshot)
    if(!players.length)players.push({name:state.playerName || 'Player 1',queue:[...state.queue],index:state.index,repeat:state.repeat,
      positions:{...state.positions},time:deck.media().currentTime || 0,playing:deck.playing()})
    return {floating:windows.detached(),players,active:Math.max(0,windows.peers().indexOf(windows.activeHost()))}
  },
  validateWorkspace(ws,ids){
    const validIDs=a=>Array.isArray(a)&&a.every(id=>ids.has(id))
    if(!validIDs(ws.library) || !Array.isArray(ws.shelf) || !ws.shelf.every(s=>typeof s.name==='string'&&validIDs(s.ids)) ||
      !Array.isArray(ws.players)||!ws.players.length||!ws.players.every(s=>typeof s.name==='string' && validIDs(s.queue)&&
      ['width','height','x','y'].every(key=>s[key]===undefined || Number.isFinite(s[key])) && Number.isInteger(s.index)&&s.index>=-1&&s.index<s.queue.length && Number.isFinite(s.time)) ||
      !Number.isInteger(ws.active)||!ws.players[ws.active]) throw Error('Invalid workspace.')
    if(windows.peers().length) throw Error('Snap or close the open player windows before restoring a workspace.')
  },
  restoreWorkspace(ws){
    state.libraryShelf=ws.shelf
    const s=ws.players[ws.active]
    Object.assign(state,{playerName:s.name,queue:[...s.queue],index:s.index,repeat:s.repeat,positions:{...s.positions}})
    stop()
    const m=items.find(m=>m.id===state.queue[state.index])
    if(m)run(()=>load(m,s.time,s.playing,false))
    state.closedPlayers=ws.players.filter((_,i)=>i!==ws.active)
    if(state.closedPlayers.length || ws.floating) showRestorable(ws.floating ? s : null)
    else $('#modal').close()
  }
})
function showRestorable(primary) {
  const pending=state.closedPlayers || []
  const box=modal('Restore player windows',(primary?'<button class="option" id="restorePrimary">Open '+esc(primary.name)+'</button>':'')+pending.map((s,i)=>'<button class="option" data-reopen="'+i+'">Open '+esc(s.name)+'</button>').join('')+
    '<button data-close>Done</button>')
  if(primary)box.querySelector('#restorePrimary').onclick=e=>{if(windows.detach(primary))e.target.disabled=true}
  for(const b of box.querySelectorAll('[data-reopen]')) b.onclick=()=>{if(windows.create(null,pending[+b.dataset.reopen]))b.disabled=true}
}
let ready = false
function commit(originals) {
  if (!ready) return
  clearTimeout(saving)
  if (playerInstance) {
    if (hasHost()) host.notify()
    else if (host?.catalog.alive) host.catalog.save()
    else if (host && !unavailable && !temporary) {
      const peers = windows.peers()
      const activePeer = peers.includes(host.catalog.lastPlayer) ? host.catalog.lastPlayer : peers[0] || host
      const liveIDs = peers.flatMap(h=>h.childState.queue)
      let checkpoint
      if (host.catalog.preferences?.rememberSession && activePeer.player) {
        const current = windows.snapshot(activePeer)
        const item = activePeer.player.active()
        if (item) current.positions[item.id] = current.time
        checkpoint = {
          savedSession:{queue:current.queue,index:current.index,repeat:current.repeat,stopped:!item},
          positions:current.positions,
          closedPlayers:peers.filter(h=>h!==activePeer).map(windows.snapshot).concat(host.catalog.preferences.closedPlayers || [])
        }
      }
      return store.saveCollections(items,state,host.catalog.key,liveIDs,checkpoint).catch(() => false).then(saved => {
        if (!saved && !unavailable) {
          unavailable = true
          toast('This window no longer owns the library. Further changes stay in this window.')
        }
      })
    }
    return
  }
  const imported = Array.isArray(originals) && originals.length
  if (unavailable) {
    if(imported) throw Error('Imported files are available for this session. Persistent storage is unavailable.')
    return
  }
  if(active() && deck.media().readyState)state.positions[active().id]=deck.media().currentTime || 0
  state.rate = deck.getSpeed()
  state.level = deck.video.volume
  state.stopped = !active()
  const saved = session.snapshot(items)
  // Release files removed from all lists, but retain every live queue entry
  // in memory even when remembering sessions is disabled.
  if (saved.items.length !== items.length) {
    const keep = new Set([...state.queue, ...saved.items.map(item => item.id)])
    windows.keepIDs(keep)
    for(const s of state.closedPlayers || []) for(const id of s.queue) keep.add(id)
    // Keep the shared array identity stable across saves and folder imports.
    let next = 0
    for (const item of items) if (keep.has(item.id) || item === active()) items[next++] = item
    items.length = next
  }
  const liveIDs = new Set(saved.items.map(m=>m.id))
  windows.keepIDs(liveIDs)
  for(const s of state.closedPlayers || []) for(const id of s.queue) liveIDs.add(id)
  return store.save(items.filter(m=>liveIDs.has(m.id)), saved.session, windows.catalog.key, imported ? originals : []).catch(() => {
    unavailable = true
    if(imported) throw Error('Imported files are available for this session. Browser storage could not save the archive.')
    toast('Session storage is unavailable. Changes will last for this tab.')
  })
}
function save() {
  clearTimeout(saving)
  saving = setTimeout(commit, 160)
}
function changed() {
  if (ready && hasHost()) host.refresh()
  if (ready) windows.status()
  if (playerInstance) document.title = active() ? active().title + ' · Queuevid' : 'Queuevid player'
  list.render()
  if (browsing()) browser.current()
  save()
}
function showTabs() {
  if (host) return windows.showController(host)
  if (windows.bring()) return
  const wasFocused = $('#player').classList.contains('focus')
  if (wasFocused && active()) windows.automatic(false,true)
  localDeck.focus(!wasFocused)
}
function view(name) {
  if (name === 'player') {
    if (windows.bring()) return
    deck.focus(true)
    window.scrollTo(0,0)
    return
  }
  if (page === name) return
  if (!['library','review','queue','lists'].includes(name)) name = 'queue'
  const restoreScroll = layout.select(name, page)
  page = state.tab = name
  if (browsing()) browser.show(name)
  else list.show(name)
  restoreScroll()
  thumbnails.refresh()
  save()
}
function resumeSession() {
  if (!session.resume()) return
  const current = items.find(item => item.id === state.queue[state.index])
  if (current) run(() => load(current, state.restore ? state.positions?.[current.id] ?? current.position : 0, true))
  changed()
}
function endSession() {
  confirmAction('End session?', 'Clear the queue and its saved session. Your library, reviews, playlists and original files stay in place.', 'End session', () => {
    session.reset()
    stop()
    view('queue')
    commit()
  })
}
function revealCurrent() {
  if (page !== 'queue') return
  const current = $('.qRow.current')
  if (!current) return
  const pane = $('#workspace')
  const bounds = pane.getBoundingClientRect()
  const box = current.getBoundingClientRect()
  if (box.top < bounds.top || box.bottom > bounds.bottom) {
    pane.scrollTop += box.top - bounds.top - Math.max(0,(bounds.height-box.height)/2)
  }
}
async function load(item, start = 0, autoplay = true, automatic = true, picture = null) {
  if (!playerInstance && windows.activeHost()) return windows.activeHost().controls.load(item,start,autoplay)
  const seq = ++request
  const previous = deck.active()
  if(previous) state.positions[previous.id] = deck.media().currentTime || 0
  if (autoplay && ready && automatic) windows.automatic()
  if (state.queue.length) session.forget()
  if (deck.active() !== item) deck.pause()
  if (item.demo != null && !item.file && location.protocol !== 'file:') {
    try {
      await sampleFile(item)
    } catch { /* The player can also open the packaged sample directly. */ }
  }
  if (!item.file && (item.offline || item.handle)) await restore(item)
  if (seq !== request) return
  if (!item.file && item.linkedPath) {
    const file = await bridge.reconnect(item)
    if (seq !== request) return
    item.file = file
  }
  if (seq !== request) return
  if (autoplay && item.file) item.opened = Date.now()
  deck.load(item, start, autoplay)
  if (picture) deck.restorePicture(picture)
  layout.surface(item)
  if (browsing()) browser.current()
  thumbnails.refresh()
  changed()
  revealCurrent()
}
function stop() {
  request++
  deck.stop()
  layout.surface(null)
  if (browsing()) browser.current()
  thumbnails.refresh()
  changed()
}
function fileIdentity(file, folder) {
  return JSON.stringify([file.name, file.size, file.lastModified, folder])
}
function ownEntry(entry) {
  const owner = host?.catalog.owner
  if (!owner || !host.catalog.alive || owner.closed) return entry
  // A handle created by a disappearing renderer can no longer be persisted.
  // Clone it in the catalog's realm before handing it to the shared model.
  let handle, file = entry.file
  try { if (entry.handle) handle = owner.structuredClone(entry.handle) } catch {}
  if (!file.queuevidURL && !file.queuevidPath) {
    try { file = owner.structuredClone(file) } catch {}
  }
  return {handle,file,folder:entry.folder}
}
function fromFile(entry, lookup) {
  const {file,handle} = ownEntry(entry)
  const sourcePath = file.queuevidPath || ''
  const folder = entry.folder || sourcePath.replace(/[/\\][^/\\]+$/, '') || ''
  const id = fileIdentity(file, folder)
  const known = lookup.get(id)
  if (known) {
    known.file = file
    if (handle) known.handle = handle
    if (sourcePath) known.sourcePath = sourcePath
    if (file.queuevidURL) known.linkedPath = true
    known.thumbsDone = known.detailDone = false
    return known
  }
  const item = {
    id,
    name: file.name,
    inLibrary:false, inReview:false,
    title: file.name.replace(/\.[^.]+$/, '') || file.name,
    folder,
    size: file.size,
    type: file.type,
    modified: file.lastModified,
    created: file.queuevidCreated || 0,
    opened: 0,
    position: 0,
    notes: [],
    ranges: [],
    status: 'Unreviewed',
    file,
    handle,
    sourcePath,
    linkedPath: !!file.queuevidURL,
  }
  items.push(item)
  lookup.set(id,item)
  return item
}
function importFolder(result, target = 'library') {
  if (!result.entries.length) return toast('No supported media found in this folder.')
  const known = new Map(items.map(item => [item.id, item]))
  const matched = []
  for (const entry of result.entries) {
    const id = fileIdentity({name:entry.name, size:entry.size, lastModified:entry.modified}, entry.folder)
    let item = known.get(id)
    if (!item) {
      item = {id, inLibrary:false, inReview:false, name:entry.name, title:entry.name.replace(/\.[^.]+$/, '') || entry.name,
        folder:entry.folder, size:entry.size, type:entry.type, modified:entry.modified, created:entry.created,
        opened:0, position:0, notes:[], ranges:[], status:'Unreviewed'}
      items.push(item)
      known.set(id,item)
    }
    item.sourcePath = entry.path
    item.linkedPath = true
    matched.push(item)
  }
  if (target === 'queue') {
    list.setQueue(matched.map(item => item.id))
    if (!$('#player').classList.contains('focus')) view('queue')
  } else {
    if (target === 'library') {
      state.pathFolders = [...state.pathFolders.filter(f => f.directory !== result.directory),
        {directory:result.directory, recursive:result.recursive}]
    }
    share(matched,target)
    deck.focus(false)
    view(target)
  }
  if (result.skipped) toast(matched.length+' files · '+result.skipped+' inaccessible entries')
  changed()
}

function importEntries(entries) {
  const lookup = new Map(items.map(item => [item.id,item]))
  const added = entries.filter(entry => store.isMedia(entry.file)).map(entry => fromFile(entry,lookup))
  if (!added.length && entries.length) toast('No supported media files in this selection.')
  for (const item of added) index.schedule(item)
  return added
}
function ingest(entries, mode = 'open') {
  const added = importEntries(entries)
  if (!added.length) return
  if (mode === 'open') {
    list.setQueue(added.map((x) => x.id))
    if (!$('#player').classList.contains('pinned')) window.scrollTo(0,0)
  } else if (mode === 'library' || mode === 'review') {
    share(added, mode)
    deck.focus(false)
    view(mode)
  } else {
    if (!state.queue.length)
      list.setQueue(
        added.map((x) => x.id),
        0,
        false,
      )
    else list.add(added, mode)
  }
  if (browsing()) browser.render()
  save()
}
async function pick(mode = 'open', folder = false) {
  const entries = await (folder ? store.pickFolder(mode === 'library' && !temporary) : store.pickFiles())
  ingest(entries, mode)
}
async function connect(item) {
  if (!item) return
  if (item.demo != null) await sampleFile(item)
  if (!item.file) item.file = (await store.reconnect(item)) || (await bridge.reconnect(item))
  if (!item.file) {
    const entries = await store.pickFiles()
    const match = entries.find(
      ({ file }) => file.name === item.name && file.size === item.size && file.lastModified === item.modified,
    )
    if (!match) return toast('Choose the matching file or open it as new media.')
    const owned = ownEntry(match)
    item.file = owned.file
    item.handle = owned.handle
  }
  item.thumbsDone = item.detailDone = false
  list.open(item, item.position || 0)
}
function exportReview() {
  const picked = browser.selected()
  const entries = picked.length ? picked : collection().filter((entry) => entry.notes.length || entry.ranges.length)
  if (!entries.length) return toast('Select files or add notes and ranges first.')
  const records = entries.map((item) => ({
    file: item.name,
    bytes: item.size,
    modified: item.modified,
    status: item.status,
    audioTrack: item.track || 0,
    notes: item.notes,
    ranges: item.ranges,
  }))
  const output = { format: 'Queuevid review', version: 1, timeUnit: 'seconds', endExclusive: true, records }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' }))
  link.download = 'Queuevid-Review.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
async function sources() {
  const folders = unavailable ? [] : await within(store.getFolders().catch(() => []), 1200, [])
  const local = await within(bridge.available(), 1500, false)
  const choices = [
    ['files', 'Open files', () => pick()],
    ['folder-open', 'Open folder', () => pick('open', true)],
    ['folder-plus', 'Add folder to Library', () => pick('library', true)],
    ['library', 'Add files to Library', () => pick('library')],
    [
      'hard-drive',
      'Browse by full path',
      local ? async () => ingest((await bridge.pickLocal(importFolder)).map((file) => ({ file }))) : companionInfo,
    ],
    [
      'server',
      'SFTP location',
      local ? async () => ingest((await bridge.pickSFTP()).map((file) => ({ file }))) : companionInfo,
    ],
  ]
  const parts = choices.map(
    ([glyph, label], i) =>
      '<button class="option" data-choice="' +
      i +
      '">' +
      icon(glyph) +
      esc(label) +
      (i >= 4 && !local ? '<small style="color:var(--muted)">Local companion</small>' : '') +
      '</button>',
  )
  const paths = local ? state.pathFolders : []
  if (paths.length) parts.push('<hr><p>Saved full-path folders · tap to add to Library</p>')
  paths.forEach((folder,i)=>parts.push('<div class="item"><button class="option" style="width:auto" data-path="'+i+'">'+
    icon('folder')+esc(folder.directory)+(folder.recursive?' (subfolders)':'')+'</button><button title="Forget folder" data-forget-path="'+i+'">'+icon('x')+'</button></div>'))
  if (folders.length) parts.push('<hr><p>Saved folders · tap to add to Library</p>')
  folders.forEach((handle, i) =>
    parts.push(
      '<div class="item"><button class="option" style="width:auto" data-folder="' +
        i +
        '">' +
        icon('folder') +
        esc(handle.name) +
        '</button><button title="Forget folder" data-forget="' +
        i +
        '">' +
        icon('x') +
        '</button></div>',
    ),
  )
  const box = modal('Open media', parts.join(''))
  box.querySelectorAll('[data-path]').forEach(b => b.onclick = () => {
    const folder = paths[+b.dataset.path]
    box.close()
    run(async()=>importFolder(await bridge.scanFolder(folder.directory,folder.recursive)))
  })
  box.querySelectorAll('[data-forget-path]').forEach(b => b.onclick = () => {
    state.pathFolders = state.pathFolders.filter(folder=>folder!==paths[+b.dataset.forgetPath])
    save()
    run(sources)
  })
  box.querySelectorAll('[data-choice]').forEach(
    (b) =>
      (b.onclick = () => {
        box.close()
        run(choices[+b.dataset.choice][2])
      }),
  )
  box.querySelectorAll('[data-folder]').forEach(
    (b) =>
      (b.onclick = () => {
        box.close()
        run(async () => ingest(await store.scanFolder(folders[+b.dataset.folder]), 'library'))
      }),
  )
  box.querySelectorAll('[data-forget]').forEach(
    (b) =>
      (b.onclick = () =>
        run(async () => {
          await store.forgetFolder(folders[+b.dataset.forget])
          sources()
        })),
  )
}
function note(item, existing = null) {
  if (!item) return toast('Open a file first.')
  const time = existing?.time ?? deck.media().currentTime
  ask(existing ? 'Edit note' : 'Add note', 'Note at ' + fmt(time, true), existing?.text || '', (text) => {
    if (existing) existing.text = text
    else item.notes.push({ time, text })
    item.inReview = true
    item.notes.sort((a, b) => a.time - b.time)
    windows.collectionsChanged()
    deck.refresh()
    if (browsing()) browser.render()
    save()
    toast('Note saved at ' + fmt(time))
  })
}
function saveRange() {
  const item = active()
  if (!item?.duration) return toast('Choose media first.')
  const { start, end } = deck.currentRange()
  if (end <= start) return toast('Set Out after In.')
  ask(
    'Save range',
    'Range name',
    'Clip ' + (item.ranges.length + 1),
    (name) => {
      item.inReview = true
      item.ranges.push({ start, end, name })
      windows.collectionsChanged()
      save()
      if (page === 'review') browser.render()
      toast('Saved to Review')
    },
    'Save range',
    '<p>' + fmt(start, true) + ' – ' + fmt(end, true) + '</p>',
  )
}
async function exportRanges(item, ranges) {
  if (!item) return toast('Open a file first.')
  if (item.demo != null) await sampleFile(item)
  await restore(item)
  if (!item.file && item.linkedPath) item.file = await bridge.reconnect(item)
  if (!item.file) return toast('Reconnect this file to export it.')
  return openExport({ item, ranges, video: item === active() ? deck.video : null, audio: deck.audio, toast })
}
function clip() {
  const item = active()
  if (!item?.duration) return toast('Open a file first.')
  if (item.markIn == null && item.markOut == null) {
    return modal(
      'Make a clip',
      '<p>Move to the first frame and choose <b>In</b>. Move to the last frame and choose <b>Out</b>. Use A–B to preview the range, then select Clip to export.</p><div class="actions"><button data-close>Close</button><button class="primary" data-act="markIn" data-close>Mark In here</button></div>',
    )
  }
  return exportRanges(item, [{ ...deck.currentRange(), name: 'Clip' }])
}
function reviewNext(item) {
  if (!item) return
  item.status = 'Reviewed'
  if (browsing()) browser.render()
  const following = items.slice(items.indexOf(item) + 1).find((x) => x.inReview && x.status !== 'Reviewed')
  const indexInQueue = item === active() ? state.index : state.queue.indexOf(item.id)
  if (indexInQueue >= 0 && indexInQueue < state.queue.length - 1) list.goto(indexInQueue + 1)
  else if (following && page === 'review') list.open(following)
  else {
    if (browsing()) browser.render()
    toast('Review complete for this file')
  }
  changed()
}
const collectionName = (dest = page) => dest === 'review' ? 'Review' : 'Library'
function share(targets, dest) {
  if (!targets.length) return
  for (const item of targets) item[dest === 'review' ? 'inReview' : 'inLibrary'] = true
  windows.collectionsChanged()
  if (browsing()) browser.render()
  save()
  toast(targets.length + ' added to ' + collectionName(dest))
}
function removeFolder(initial) {
  chooseFolderRemoval(collection(), collectionName(), remove, initial)
}
function manageList(button) {
  popup(button, [
    page==='library' && ['folder','Libraries and workspace…',archivePanel],
    ['files','Add files to ' + collectionName(), () => pick(page)],
    ['folder-plus','Add folder to ' + collectionName(), () => pick(page,true)],
    state.queue.length && ['list-video','Add current queue to ' + collectionName(), () => {
      const ids = new Set(state.queue)
      share(items.filter(item => ids.has(item.id)),page)
    }],
    collection().some(item => item.folder) && ['folder','Remove folder from ' + collectionName(), () => removeFolder()],
    ['server','Locations and saved folders', sources],
  ])
}
function remove(targets) {
  if (!targets.length) return
  const ids = new Set(targets.map(item => item.id))
  const library = page === 'library'
  const choices = []
  if (library) {
    if (state.queue.some(id => ids.has(id)))
      choices.push(['Queue', () => list.removeIds(ids)])
    if (session.count() && session.includes(ids))
      choices.push(['Saved session', () => session.exclude(ids)])
    if (targets.some(item => item.inReview))
      choices.push(['Review', () => { for (const item of targets) item.inReview = false }])
    for (const saved of state.playlists) if (saved.ids.some(id => ids.has(id))) {
      choices.push(['Playlist · ' + saved.name, () => {saved.ids = saved.ids.filter(id => !ids.has(id))}])
    }
  }
  const box = modal('Remove from ' + collectionName() + '?',
    '<p>' + (targets.length === 1 ? esc(targets[0].name) : targets.length + ' files') +
    ' will leave ' + collectionName() + '. Original files stay on disk.</p>' +
    (choices.length ? '<p>Also remove from</p>' + choices.map(([name],i) =>
      '<label class="check"><input type="checkbox" value="' + i + '"> ' + esc(name) + '</label>').join('') : '') +
    '<p>Notes and offline copies stay while a list or saved session still uses the file.</p>' +
    '<div class="actions"><button data-close>Cancel</button><button class="primary">Remove</button></div>')
  box.querySelector('.primary').onclick = () => {
    box.close()
    for (const item of targets) item[library ? 'inLibrary' : 'inReview'] = false
    for (const check of box.querySelectorAll('input:checked')) choices[+check.value][1]()
    list.playlistsChanged()
    windows.collectionsChanged()
    if (!active() && !state.queue.length) deck.stop()
    changed()
    browser.render()
    commit()
    toast('Removed from ' + collectionName())
  }
}
async function locate(item) {
  if (item.sourcePath && (await bridge.locate(item))) return
  if (!item.inLibrary && !item.inReview) return fileDetails(item)
  view(item.inLibrary ? 'library' : 'review')
  browser.locate(item)
}
async function offline(item) {
  if (unavailable) return toast('Reopen your saved library to change offline copies.')
  await restore(item)
  if (!item.file && item.linkedPath) item.file = await bridge.reconnect(item)
  if (!item.file) return connect(item)
  if (!item.offline) toast('Saving a copy on this device…')
  await store.keep(item, !item.offline)
  if (item.offline && !item.inReview && !state.playlists.some(list => list.ids.includes(item.id))) item.inLibrary = true
  windows.collectionsChanged()
  commit()
  if (browsing()) browser.render()
  toast(item.offline ? 'Available offline' : 'Offline copy removed')
}
function menu(e, item, extra = []) {
  const changeStatus = (status) => {
    item.status = status
    if (status === 'Flagged') item.inReview = true
    windows.collectionsChanged()
    changed()
    if (browsing()) browser.render()
  }
  popup(e, [
    item.position > 0 && ['play', 'Resume at ' + fmt(item.position), () => list.open(item, item.position)],
    ['list-restart', 'Play from start', () => list.open(item)],
    canPop() && ['picture-in-picture-2','Play in new window',() => windows.create(item)],
    ['list-start', 'Play next', () => list.add([item], 'next')],
    ['list-end', 'Add to end of queue', () => list.add([item], 'last')],
    ['list-plus', 'Add to playlist', () => list.add([item], 'playlist')],
    '-',
    !item.inLibrary && ['library','Add to Library', () => share([item],'library')],
    !item.inReview && ['list-checks','Add to Review', () => share([item],'review')],
    browsing() && ['x','Remove from ' + collectionName(), () => remove([item])],
    browsing() && item.folder && ['folder','Remove folder from ' + collectionName(), () => removeFolder(item)],
    ['folder-search', 'Locate file', () => locate(item)],
    ['info', 'File details', () => fileDetails(item)],
    item.demo == null && [
      item.offline ? 'cloud-download' : 'download',
      item.offline ? 'Remove offline copy' : item.file || item.linkedPath ? (item.inLibrary || item.inReview || state.playlists.some(list => list.ids.includes(item.id)) ? 'Keep offline' : 'Keep offline in Library') : 'Reconnect file',
      () => offline(item),
    ],
    [
      'flag',
      item.status === 'Flagged' ? 'Clear flag' : 'Flag for review',
      () => changeStatus(item.status === 'Flagged' ? 'In progress' : 'Flagged'),
    ],
    ['circle-check', 'Mark reviewed and play next', () => reviewNext(item)],
    extra.length ? '-' : null,
    ...extra,
  ])
}
function install() {
  if (deferredInstall) {
    deferredInstall.prompt()
    deferredInstall = null
  } else
    modal(
      'Install Queuevid',
      '<p>In Chrome or Edge, open the browser menu and choose Install Queuevid or Add to Home screen. On iPhone or iPad, use Share, then Add to Home Screen.</p><p>Allow the first online load to finish. Use Keep offline on a file to save a separate copy inside the app.</p><div class="actions"><button data-close class="primary">Done</button></div>',
    )
}
function shortcuts() {
  const pairs = [
    ['Space', 'Play or pause'],
    ['← / →', 'Seek 5 seconds'],
    ['Shift + ← / →', 'Seek 30 seconds'],
    ['↑ / ↓', 'Volume'],
    ['Z', 'Undo seek'],
    [', / .', 'Step a frame'],
    ['[ / ]', 'Step thumbnail previews'],
    ['I / O', 'Mark In / Out'],
    ['L', 'Loop range'],
    ['B', 'Add a note'],
    ['R', 'Reviewed and next'],
    ['M', 'Mute'],
    ['F', 'Fullscreen'],
    ['Esc', 'Leave focus view'],
  ]
  modal(
    'Keyboard shortcuts',
    pairs
      .map(([key, text]) => '<div class="item"><span>' + text + '</span><kbd>' + key + '</kbd></div>')
      .join(''),
  )
}
function previewControls() {
  return `<div class="preview-controls">
    <label class="item"><span>Animate thumbnails</span>
      <select id="preview-mode" aria-label="Animate thumbnails">
        <option value="all">All visible clips</option>
        <option value="one">One at a time</option>
        <option value="hover">Hovered or active clip</option>
        <option value="active">Active clip only</option>
        <option value="off">Off</option>
      </select>
    </label>
    <div class="item">
      <label for="preview-speed">Time per image</label>
      <output for="preview-speed" id="preview-seconds"></output>
      <input type="range" id="preview-speed" min="0.5" max="10" step="0.5">
    </div>
    <label class="check"><input type="checkbox" id="preview-fade"> Fade between thumbnails</label>
  </div>`
}

function bindPreviews(box) {
  const mode = box.querySelector('#preview-mode')
  const speed = box.querySelector('#preview-speed')
  const value = box.querySelector('#preview-seconds')
  const fade = box.querySelector('#preview-fade')
  fade.checked = state.previewFade
  mode.value = state.previewMode
  speed.value = state.previewSeconds
  function reflect() {
    speed.disabled = mode.value === 'off'
    value.value = Number(speed.value) + ' s'
    speed.setAttribute('aria-valuetext', value.value)
  }
  function update() {
    if (state.previewMode !== mode.value) previewPaused = false
    state.previewFade = fade.checked
    state.previewMode = mode.value
    state.previewSeconds = Number(speed.value)
    reflect()
    applyPreviewSettings()
    save()
  }
  fade.onchange = update
  mode.onchange = update
  speed.oninput = update
  reflect()
}

function previewSettings() {
  const box = modal('Thumbnail previews', previewControls() +
    '<p>The arrows step through saved images without moving the video. Choose Off to step manually. Reduced motion turns off fades.</p>' +
    '<div class="actions"><button class="primary" data-close>Done</button></div>')
  bindPreviews(box)
}

function showBackgroundStatus() {
  const info = $('#backgroundStatus')
  if (!info) return
  const status = deck.background.status()
  if ($('#stage').dataset.playback === 'software' && status !== 'disabled' && !desktop) {
    info.textContent = 'Software playback uses Web Audio. The browser may pause it when the screen locks.'
    $('#prepareAudio').hidden = true
    return
  }
  info.textContent = {
    disabled: 'Hiding the player pauses playback.',
    desktop: 'The app keeps playing when minimised or when the display turns off.',
    browser: 'Queuevid keeps the current recording playing when you switch tabs.',
    empty: 'Open a file to check background audio.',
    normal: 'No separate audio track is ready. Try Listen only in Playback options if sound stops.',
    ready: 'Background audio ready for this file.',
    waiting: 'Prepare this file before locking the screen, or let Queuevid prepare it during playback.',
    working: 'Preparing background audio on this device…',
  }[status]
  $('#prepareAudio').hidden = status !== 'waiting'
}
deck.video.addEventListener('backgroundstatus', showBackgroundStatus)

function settings() {
  const box = modal(
    'Settings',
    (!playerInstance ? '<button class="option" data-act="archives">Libraries and workspace…</button><button class="option" data-act="players">Player queues…</button>' : '') + updatePanel() + screen.preferences() + '<button class="option" data-act="workspace">' + icon('panel-top') + 'Player layout</button>' +
      '<button class="option" data-act="tapSettings">' + icon('settings-2') + 'Tap controls</button><hr>' +
      '<label class="check"><input id="rememberSession" type="checkbox" '+(state.rememberSession?'checked':'')+'> Remember current session</label>' +
      '<p>Offer to resume this queue next time. Turning this off clears the saved session.</p>' +
      (state.queue.length || session.count() ? '<button class="secondary" id="finishSession">End session</button>' : '') +
      '<label class="check"><input type="checkbox" id="remember" ' +
      (state.restore ? 'checked' : '') +
      '> Restore the last position when resuming</label><label class="check"><input id="background" type="checkbox" '+(state.background?'checked':'')+'> Continue playing in the background</label>' +
      '<p id="backgroundStatus" role="status"></p><button class="secondary" id="prepareAudio" hidden>Prepare background audio</button><hr>' +
      '<label class="check"><input id="softwarePlayback" type="checkbox" '+(state.software?'checked':'')+'> Software playback</label>' +
      '<p>If even the samples fail, try this on your device. It plays audio and draws video up to 480 × 270 at 12 fps.</p><hr>' +
      previewControls() + '<hr><button class="option" id="install">' +
      icon('download') +
      'Install or download Queuevid</button><button class="option" id="keys">' +
      icon('keyboard') +
      'Keyboard shortcuts</button><button class="option" id="samples">' +
      icon('film') +
      'Load sample queue</button><button class="option" id="guide">' +
      icon('server') +
      'Playback and Debian tools</button>',
  )
  bindPreviews(box)
  screen.bind(save)
  if (playerInstance) {
    const label = $('#rememberSession').closest('label')
    label.hidden = true
    label.nextElementSibling.textContent = host?.main
      ? 'Use the original window to change the saved session.'
      : 'This player has its own temporary queue. Save a playlist to keep it in the original window.'
  }
  if ($('#finishSession')) $('#finishSession').onclick = endSession
  $('#rememberSession').onchange = e => {
    state.rememberSession = e.target.checked
    if (!state.rememberSession) {
      state.closedPlayers=[]
      session.forget()
      if (!state.queue.length && !active()) {
        deck.stop()
        list.render()
        if ($('#finishSession')) $('#finishSession').hidden = true
      }
    }
    commit()
  }
  $('#remember').onchange = (e) => {
    state.restore = e.target.checked
    save()
  }
  $('#softwarePlayback').onchange = e => {
    state.software = e.target.checked
    save()
    deck.reloadPlayback()
    showBackgroundStatus()
  }
  $('#install').hidden = desktop
  $('#install').onclick = () => downloads(install)
  $('#keys').onclick = shortcuts
  $('#background').onchange = e => {backgroundSetting(e.target.checked); save()}
  $('#prepareAudio').onclick = deck.background.prepare
  showBackgroundStatus()
  $('#guide').onclick = ()=>run(()=>companionInfo())
  $('#samples').onclick = () => {
    box.close()
    const samples = sampleItems()
    for (const sample of samples)
      if (!items.some((x) => x.id === sample.id)) {
        setupSample(sample)
        items.push(sample)
      }
    list.setQueue(
      samples.map((x) => x.id),
      0,
      false,
    )
  }
  const info = $('#offlineStatus')
  bindUpdates(box, commit)
  const showStatus = () => {
    info.textContent = offlineStatus
    if (unavailable) info.textContent += ' · Temporary library'
  }
  showStatus()
  window.addEventListener('queuevid-cache', showStatus)
  box.addEventListener('close', () => window.removeEventListener('queuevid-cache', showStatus), {once:true})
}
function posterStep(direction) {
  if (!thumbnails.step(direction)) toast('No additional thumbnails in view')
}
const commands = {
  ...list.commands,
  ...Object.fromEntries(Object.keys(localDeck.commands).map(name => [name, (...args) => deck.commands[name](...args)])),
  play() {
    if (!deck.playing() && active() && windows.automatic(true)) return
    deck.commands.play()
  },
  advanced: () => { if(windows.bring()) deck.advanced(true); else deck.advanced() },
  layout:showTabs,
  showTabs,
  newPlayer: () => windows.create(),
  detach: () => { if (windows.detach()) { state.desktopPlacement = 'window'; save() } },
  snap: () => host ? windows.showController(host,true) : windows.dock(),
  players: () => windows.manager(), archives:archivePanel,
  raisePlayer: () => windows.bring(),
  player: () => view('player'),
  library: () => view('library'),
  review: () => view('review'),
  lists: () => view('lists'),
  queue: () => view('queue'),
  pin: layout.togglePin,
  tapSettings, manageList,
  libraryMedia: () => librarySources(state, ids => {
    const wanted = new Set(ids)
    share(items.filter(item=>wanted.has(item.id)), 'library')
  }, folder => pick('library',folder)),
  collectionFiles: () => pick(page),
  collectionFolder: () => pick(page,true),
  appFull: () => screen.toggle(),
  workspace: layout.settings,
  filters(button) {
    const expanded = $('#browse').classList.toggle('showFilters')
    button.setAttribute('aria-expanded',String(expanded))
  },
  posterToggle() {
    if (state.previewMode === 'off') state.previewMode = state.previewResume
    else previewPaused = !previewPaused
    applyPreviewSettings()
    save()
  },
  posterBack: () => posterStep(-1),
  posterNext: () => posterStep(1),
  settings,
  previews: previewSettings,
  downloads: () => downloads(install),
  sources,
  exportReview,
  open: () => pick(),
  addFiles: () => pick('last'),
  bookmark: () => note(active()),
  clip,
  saveRange,
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act]')
  if (!button || !commands[button.dataset.act]) return
  event.preventDefault()
  if (!ready && !['downloads','settings'].includes(button.dataset.act)) {
    toast('Opening your library…')
    return
  }
  run(() => commands[button.dataset.act](button))
})
document.addEventListener('keydown', (e) => {
  if (
    !ready ||
    e.defaultPrevented ||
    (e.key === ' ' && e.target.closest('#workspace button,.paneBar button,#posterControls button') && e.target.matches(':focus-visible')) ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest('input,select,textarea,dialog') ||
    document.querySelector('dialog[open],:popover-open')
  )
    return
  const keys = {
    ' ': commands.play,
    k: commands.play,
    b: commands.bookmark,
    i: commands.markIn,
    o: commands.markOut,
    l: commands.ab,
    z: commands.undo,
    ',': commands.frameBack,
    '.': commands.frameNext,
    '[': commands.posterBack,
    ']': commands.posterNext,
    m: commands.mute,
    f: commands.full,
    r: () => reviewNext(active()),
    arrowleft: () => deck.skip(e.shiftKey ? -30 : -5),
    arrowright: () => deck.skip(e.shiftKey ? 30 : 5),
    arrowup: () => deck.volume(deck.video.volume + 0.05),
    arrowdown: () => deck.volume(deck.video.volume - 0.05),
    escape: () => localDeck.focus(false),
  }
  const action = keys[e.key.toLowerCase()]
  if (action) {
    e.preventDefault()
    run(action)
  }
})
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  deferredInstall = event
})
configureDrops({
  destination(page, index, playerIndex) {
    const playlist = page !== 'lists' ? null : index == null ? list.selectedPlaylist() : state.playlists[index]
    const label = playlist ? playlist.name : {queue:'Queue',library:'Library',review:'Review',lists:'Playlists'}[page]
    const targetPlayer=page==='queue' ? windows.peers()[playerIndex] || windows.pinned() || windows.activeHost() : null
    return {page,playlist,label:targetPlayer ? targetPlayer.label+' queue' : label,targetPlayer}
  },
  prepare() {
    if (ready) return true
    toast('Queuevid is starting. Drop the files again in a moment.')
    return false
  },
  receive(entries, dest) {
    if (dest.page === 'lists')
      return list.appendToPlaylist(dest.playlist, () => importEntries(entries))
    if (dest.page === 'library' || dest.page === 'review') return ingest(entries,dest.page)
    if(dest.targetPlayer && !dest.targetPlayer.alive) return toast('The destination player has closed.')
    const added = importEntries(entries)
    if (!added.length) return
    if(dest.targetPlayer && dest.targetPlayer!==windows.activeHost()) {
      dest.targetPlayer.controls.add(added,'last')
      changed()
      return
    }
    if (!state.queue.length) list.setQueue(added.map(item => item.id))
    else list.add(added,'last')
    if (!$('#player').classList.contains('focus') && page !== 'queue') view('queue')
    if (!active() && state.queue.length && state.index < 0) deck.stop()
    changed()
  }
})
window.addEventListener('focus', () => {
  if (!ready) return
  list.render()
  if (browsing()) browser.render()
})
window.addEventListener('pagehide', event => {
  if (!event.persisted && host) {
    if(hasHost()) host.leave()
    else {
      const prefs = host.catalog.preferences
      if (prefs?.rememberSession && host.childState?.queue.length && windows.peers().some(h=>h!==host)) {
        prefs.closedPlayers = [windows.snapshot(host), ...(prefs.closedPlayers || [])].slice(0,12)
      }
      host.alive=false
      host.catalog.peers.delete(host)
    }
  }
})
window.addEventListener('pagehide', commit)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) commit()
})
setInterval(() => {
  if (deck.playing()) commit()
}, 5000)

async function boot() {
  if (host) {
    items = host.items
    const shared = host.main
      ? ['playlists','pathFolders','restore','rememberSession','software','background']
      : ['playlists','pathFolders']
    // Views, window geometry and transient controls are local to each window.
    // The library and saved playlists always have one persistence owner.
    Object.assign(state,host.state,{tab:'queue',queue:host.target ? [host.target.id] : [],
      index:host.target ? 0 : -1,repeat:0,rememberSession:false})
    Object.assign(state,{positions:{}},host.initialQueue || {})
    if (host.preset) Object.assign(state,{queue:[...host.preset.queue],index:host.preset.index,
      repeat:host.preset.repeat,positions:{...host.preset.positions}})
    for (const key of shared) Object.defineProperty(state,key,{
      get: () => host.state[key],set: value => { host.state[key] = value },enumerable:true,configurable:true
    })
  } else if (recovered) {
    items = recovered.items
    Object.assign(state,recovered.state,{tab:'queue'})
  } else if (playerInstance) {
    state.rememberSession = false
    toast('This player has its own temporary queue.')
  } else {
    let stored = temporary ? null : await within(store.load().catch(() => null), 2800, null)
    if (!stored || !Array.isArray(stored.items) || !stored.session ||
        stored.items.some(item => !item || typeof item.name !== 'string' ||
          !Array.isArray(item.notes) || !Array.isArray(item.ranges))) {
      unavailable = true
      stored = {items: [], session: {}}
      toast('Temporary library · Reload to retry opening your saved library.')
    }
    const first = !Array.isArray(stored.session.queue)
    items = first ? sampleItems() : stored.items
    for (const item of items) if (item.demo != null) setupSample(item)
    if (first) {
      state.queue = items.map((item) => item.id)
      state.index = 0
    } else {
      session.restore(items,stored.session)
      // Double the old thumbnail interval only on the first upgrade from 1.3.
      if (stored.session.previewFade == null && Number.isFinite(stored.session.previewSeconds)) {
        state.previewSeconds = Math.min(10, Math.max(0.5, stored.session.previewSeconds * 2))
      }
    }
    if (!Object.hasOwn(stored.session, 'savedSession')) state.tab = 'queue'
  }
  backgroundSetting(state.background)
  state.filmOpen = false
  layout.init()
  windows.paint()
  configureTabs({state,save,deck})
  applyPreviewSettings()
  list.render()
  deck.volume(state.level, false)
  deck.setSpeed(state.rate)
  view(state.tab)
  ready = true
  document.documentElement.dataset.ready = 'true'
  $('#startup').hidden = true
  if(recovered) {
    windows.restoreController(recovered.preferred)
    if(recovered.snap) windows.dock()
    return
  }
  const handover = host?.connect(localDeck,state,{removeAt:list.removeAt, removeIds:list.removeIds, add:list.add, load})
  if (host) {
    localDeck.focus(true)
    const activate = () => { host.catalog.lastPlayer=host; if(hasHost()) host.activate() }
    window.addEventListener('focus',activate)
    document.addEventListener('pointerdown',activate,true)
    if(host.preset?.name) host.label=host.preset.name
  }
  if (handover) {
    deck.volume(handover.level, false)
    deck.video.muted = handover.muted
    deck.setSpeed(handover.speed)
    if (handover.item) await load(handover.item,handover.time,handover.play,false,handover.picture)
    else stop()
  } else if (host?.preset) {
    const item=items.find(m=>m.id===state.queue[state.index])
    if(item) await load(item,host.preset.time,host.preset.playing)
    else stop()
  } else if (host?.target) {
    await load(host.target,0,true)
  } else {
    const current = items.find((item) => item.id === state.queue[state.index])
    if (current && !state.stopped) await load(current, state.restore ? state.positions?.[current.id] ?? current.position : 0, false)
    else stop()
  }
  if (host) return
  // A pending resume offer should not open queue-only files in the background.
  const visibleIDs = new Set(state.queue)
  for (const list of state.playlists) for (const id of list.ids) visibleIDs.add(id)
  const visible = items.filter(item => item.inReview || item.inLibrary || visibleIDs.has(item.id))
  for (let offset = 0; offset < visible.length; offset += 8) {
    await Promise.all(visible.slice(offset, offset + 8).map(async item => {
      if (item.linkedPath || item.demo != null) return
      if (item.handle && !item.offline && !item.file) {
        await restore(item)
        if (item.file) list.updateItem(item)
      }
      index.schedule(item)
    }))
  }
}

let offlineStatus = desktop ? 'Windows desktop · Ready offline' : 'Preparing offline access…'
function cacheStatus(message) {
  offlineStatus = message
  window.dispatchEvent(new Event('queuevid-cache'))
}

async function cachePlayer() {
  if (desktop) return
  if (location.protocol === 'file:') return cacheStatus('Playing from the extracted folder')
  if (!('serviceWorker' in navigator)) return cacheStatus('App caching requires HTTPS or localhost.')
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'})
    function listen(worker) {
      if (!worker) return
      const reportState = () => {
        if (worker.state === 'activated') cacheStatus('App cached for offline use')
        if (worker.state === 'redundant' && !registration.active) {
          cacheStatus('Offline setup failed. Reopen online after the site finishes updating.')
        }
      }
      worker.addEventListener('statechange', reportState)
      reportState()
    }
    registration.addEventListener('updatefound', () => listen(registration.installing))
    listen(registration.installing || registration.active)
    if (registration.active) cacheStatus('App cached for offline use')
  } catch {
    cacheStatus('Offline caching is unavailable. Reopen online to retry.')
  }
}
cachePlayer()
boot().catch(error => {
  report(error)
  if (!ready) $('#startup').hidden = false
})
