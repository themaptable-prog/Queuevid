import { $, icon, fmt, toast, modal, esc, ask, popup, run } from './ui.js'

// Every instance loads the normal offline player in its own browsing context.
// No media bytes, local paths or handles go into URLs or cross-origin messages.
const windowTag = /^#qv-player-([a-f0-9]{32})$/
const fileView = location.protocol === 'file:' || location.href === 'about:blank'
// Capture only the unmodified bootstrap HTML, before the UI receives any
// user data. Offline windows can start directly from the running version.
const staticDocument = location.protocol === 'queuevid:' ? '' : '<!doctype html>' + document.documentElement.outerHTML
const childID = window.queuevidFileChild || windowTag.exec(location.hash)?.[1]
const playerHost = claimPlayer()
export const playerInstance = !!playerHost
export const desktopControls = matchMedia('(hover: hover) and (pointer: fine)')
export const canPop = () => desktopControls.matches || location.protocol === 'queuevid:' || playerInstance

// The opener hands a replacement tabs window the live catalog only after
// checking the one-use token and the exact window returned by window.open.
export function takeTabs() {
  const id = window.queuevidTabsID || /^#qv-tabs-([a-f0-9]{32})$/.exec(location.hash)?.[1]
  try { return id && window.opener?.takeQueuevidTabs?.(id,window) }
  catch { return null }
}
export const takePlayer = () => playerHost
function claimPlayer() {
  if (!childID) return null
  try { return window.opener?.takeQueuevidPlayer?.(childID,window) || null }
  catch { return null }
}

// A detached primary player shares its queue and media with the list window.
// Additional players use their own queues and playback positions.
export function playerWindows(local, state, callbacks) {
  const pending = new Map()
  const opened = new Set()
  // Players keep the shared catalog alive while the tabs window is closed.
  const catalog = callbacks.catalog || {owner:window, peers:new Set(), save:callbacks.save, alive:true}
  if (!callbacks.catalog) {
    catalog.key = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    catalog.views = new Set()
    catalog.serial = 0
  }
  catalog.views.add(callbacks.renderCollections)
  function collectionsChanged() {
    for (const render of catalog.views) if (render !== callbacks.renderCollections) render()
  }
  let linked, opening, tried = false
  const localQueue = {}
  if (!playerInstance) {
    for (const key of ['queue','index','repeat','positions']) {
      localQueue[key] = state[key]
      Object.defineProperty(state,key,{
        enumerable:true, configurable:true,
        get: () => (linked?.childState || localQueue)[key],
        set: value => { (linked?.childState || localQueue)[key] = value }
      })
    }
  }
  const peers = () => [...catalog.peers].filter(h => h.alive && !h.view.closed)
  function activate(host, raise = false) {
    if (!host?.alive || host.view.closed) return
    catalog.lastPlayer = host
    if (linked !== host) {
      linked = host
      host.used = performance.now()
      local.focus(false)
      paint()
      callbacks.changed()
    }
    if (raise) host.view.focus()
  }
  const standalone = playerInstance || location.protocol === 'queuevid:' ||
    navigator.standalone || matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: minimal-ui)').matches
  const current = () => linked?.player || local
  const deck = new Proxy(local, {get(target, key) {
    if (key === 'focus' || key === 'mode') return local[key]
    return current()[key]
  }})
  const tray = $('#remoteControls')
  function status() {
    if (!linked) return
    const player = current()
    const media = player.active()
    const label = player.playing() ? 'Pause' : 'Play'
    const play = tray.querySelector('[data-act=play]')
    if (play.title !== label) {
      play.innerHTML = icon(label.toLowerCase())
      play.setAttribute('aria-label',label)
      play.title = label
    }
    const title = media?.title || 'Player window'
    const time = media ? fmt(player.media().currentTime) + ' / ' + fmt(media.duration) : ''
    if ($('#remoteName').textContent !== title) $('#remoteName').textContent = title
    if ($('#remoteClock').textContent !== time) $('#remoteClock').textContent = time
  }
  function paint() {
    $('#player').classList.toggle('detached',!!linked)
    tray.hidden = !linked
    if (linked) local.focus(false)
    for (const el of document.querySelectorAll('[data-window-action]')) {
      el.hidden = !canPop() || (el.dataset.act === 'detach' && (linked || playerInstance)) || (el.dataset.act === 'snap' && !playerInstance)
    }
    document.documentElement.toggleAttribute('data-child-player',playerInstance)
    status()
    callbacks.resize()
  }
  function dock(placement = 'scroll', keepPlaying = true) {
    if (peers().length > 1) return toast('Close the other players before snapping this player above the tabs.')
    if (opening) {
      const entry = pending.get(opening)
      pending.delete(opening)
      opening = null
      if (entry && !entry.view.closed) entry.view.close()
    }
    const old = linked
    if (!old) return
    const source = old.player
    let item = old.lastItem, time = item?.position || 0, play = false
    let picture
    try {
      picture = source.pictureView()
      item = source.active()
      time = item ? source.media().currentTime || item.position || 0 : 0
      play = keepPlaying && source.playing()
      source.pause()
    } catch { /* The browser has already closed the renderer. */ }
    for (const key of Object.keys(localQueue)) localQueue[key] = old.childState[key]
    linked = null
    old.alive = false
    opened.delete(old)
    catalog.peers.delete(old)
    state.desktopPlacement = placement
    try {
      local.volume(source.video.volume, false)
      local.video.muted = source.video.muted
      local.setSpeed(source.getSpeed())
    } catch {}
    local.focus(false)
    if (keepPlaying && !old.view.closed) old.view.close()
    if (!keepPlaying) { tried = false; state.desktopPlacement = 'window' }
    paint()
    callbacks.restore(item,time,play,picture)
  }
  function bring() {
    if (linked && !linked.view.closed) {
      linked.view.focus()
      return true
    }
    return false
  }
  function leave(host) {
    if (!host.alive) return
    const remaining = peers().filter(h => h !== host).sort((a,b) => b.used-a.used)
    if (linked === host && remaining.length) activate(remaining[0])
    else if (linked === host) dock('scroll',false)
    if (state.rememberSession && host.childState?.queue.length) {
      state.closedPlayers = [snapshot(host), ...(state.closedPlayers || [])].slice(0,12)
    }
    host.alive = false
    opened.delete(host)
    catalog.peers.delete(host)
    callbacks.save()
  }
  function bindController(host) {
    host.owner = window
    host.state = state
    host.notify = () => { if(host.alive) { host.lastItem=host.player?.active(); callbacks.save(); status() } }
    host.refresh = () => { if(host.alive) callbacks.changed() }
    host.activate = () => activate(host)
    host.leave = () => leave(host)
    host.lists = () => { activate(host); local.focus(false); window.focus() }
    host.snap = () => { activate(host); dock() }
  }
  function restoreController(preferred) {
    for (const host of peers()) {
      bindController(host)
      opened.add(host)
    }
    catalog.owner = window
    catalog.alive = true
    catalog.save = callbacks.save
    catalog.create = create
    catalog.pendingTabs = null
    const active = peers().includes(preferred) ? preferred : peers()[0]
    if(active) activate(active)
    else { local.focus(false); paint() }
  }
  function showController(self, snap = false) {
    if(catalog.alive && !catalog.owner.closed) {
      if(snap) self.snap()
      else self.lists()
      return
    }
    const pending = catalog.pendingTabs
    if(pending && !pending.closed) { pending.focus(); return }
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('')
    const url = new URL(location.href)
    url.hash='qv-tabs-'+token
    const inline = fileView || (!navigator.onLine && !!staticDocument)
    const view = window.open(inline ? 'about:blank' : url.href,'_blank','popup=yes,resizable=yes,width=960,height=680')
    if(!view) return toast('Allow pop-ups for Queuevid to open the tabs window.')
    catalog.pendingTabs = view
    window.takeQueuevidTabs = (id, caller) => {
      if(id!==token || caller!==view || view.closed || catalog.pendingTabs!==view) return null
      delete window.takeQueuevidTabs
      return {catalog,items:callbacks.items(),state:catalog.preferences || state,preferred:self,snap}
    }
    if(inline) {
      view.document.open()
      view.queuevidTabsID=token
      view.document.write(staticDocument)
      view.document.close()
    }
  }
  // A single-use handshake also checks the exact WindowProxy we opened.
  // A second tab visiting the same fragment cannot join a playback session.
  window.takeQueuevidPlayer = (id, view) => {
    const entry = pending.get(id)
    if (!entry || entry.view !== view || view.closed) return null
    pending.delete(id)
    const main = entry.main
    const host = {
      label:'Player ' + entry.number, used:performance.now(), main, alive: true, view, owner: window, state, catalog,
      items: callbacks.items(), target: entry.item, preset:entry.preset, initialQueue:main ? {...localQueue} : null,
      notify() {
        if (!host.alive) return
        callbacks.save()
        host.lastItem = host.player?.active(); status()
      },
      activate: () => activate(host),
      connect(player, childState, controls) {
        host.controls = controls
        host.player = player
        host.childState = childState
        opened.add(host)
        catalog.peers.add(host)
        if (!main) { if (!playerInstance) activate(host); else if(catalog.alive) catalog.adopt(host); return }
        const item = local.active()
        host.lastItem = item
        const time = item ? local.media().currentTime || item.position || 0 : 0
        const play = local.playing() || entry.play
        const picture = local.pictureView()
        const level = local.video.volume
        const muted = local.video.muted
        const speed = local.getSpeed()
        opening = null
        linked = host
        local.pause()
        local.stop()
        local.focus(false)
        paint()
        callbacks.changed()
        return {item,time,play,level,speed,muted,picture}
      },
    }
    if (!playerInstance) bindController(host)
    else if (catalog.alive && catalog.adopt) catalog.adopt(host)
    return host
  }
  function spawn(main, item = null, play = false, quiet = false, preset = null) {
    if (main && (bring() || opening)) return true
    if (main && playerInstance) return false
    if (main) tried = true
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('')
    const url = new URL(location.href)
    url.hash = 'qv-player-' + id
    const w = Math.min(preset?.width || 880,window.screen.availWidth - 24)
    const h = Math.min(preset?.height || 520,window.screen.availHeight - 80)
    const delta = 26 * (catalog.serial++ % 6)
    const x = preset?.x ?? Math.round(Math.max(0,(window.screen.availWidth-w)/2 + delta))
    const y = preset?.y ?? Math.round(Math.max(0,(window.screen.availHeight-h)/2 + delta))
    const inline = fileView || (!navigator.onLine && !!staticDocument)
    let view
    try {
      view = window.open(inline ? 'about:blank' : url.href, '_blank',
        'popup=yes,resizable=yes,width='+w+',height='+h+',left='+x+',top='+y)
    } catch {}
    if (!view || view.closed) {
      if (!quiet) toast('Allow pop-ups for Queuevid to open a separate player. The current player is still available.')
      return false
    }
    pending.set(id,{view,main,item,play,preset,number:catalog.serial})
    if (main) opening = id
    if (inline) {
      // Local file URLs have opaque origins. Use the same-origin empty
      // document with a copy of the original pre-boot static page.
      view.document.open()
      view.queuevidFileChild = id
      view.document.write(staticDocument)
      view.document.close()
    }
    setTimeout(() => {
      const pendingEntry = pending.get(id)
      if (!pendingEntry && opening !== id) return
      pending.delete(id)
      if (opening === id) opening = null
      if (main && play && local.active() && !local.playing()) local.play()
      if (!view.closed) toast('The player window did not connect. Playback is available here.')
    },10000)
    return true
  }
  function automatic(play = false, openingLists = false) {
    if (tried || playerInstance || (standalone && !openingLists) || !canPop() || state.desktopPlacement !== 'window' ||
        (navigator.userActivation && !navigator.userActivation.isActive)) return false
    return spawn(true,null,play)
  }
  function maintain() {
    for (const host of opened) {
      if (host.view.closed) { if(!playerInstance && host.alive) leave(host); opened.delete(host); catalog.peers.delete(host) }
    }
    const allowDock=peers().length<=1
    for(const el of document.querySelectorAll('[data-act=snap]')) {
      el.disabled=!allowDock
      el.title=allowDock ? 'Snap player above tabs' : 'Close other players to snap above tabs'
    }
    status()
    if (linked) {
      const clock = current().media()
      const seek = $('#remoteSeek')
      seek.max = Number.isFinite(clock.duration) ? clock.duration : current().active()?.duration || 0
      if (!seek.matches(':active')) seek.value = clock.currentTime || 0
      $('#playersButton').textContent = linked.label + ' ▾'
      const signature = peers().map(h => [h.label,h.player.active()?.id,h.player.playing(),h===linked].join('/')).join('|')
      if (signature !== lastSignature) { lastSignature = signature; callbacks.changed() }
    }
  }
  let lastSignature = ''
  $('#remoteSeek').oninput = e => current().seek(+e.target.value,false)
  function snapshot(h) {
    const s = h.childState
    return {name:h.label,queue:[...s.queue],index:s.index,repeat:s.repeat,positions:{...s.positions},
      time:h.player.media().currentTime || 0,playing:h.player.playing(),
      width:h.view.outerWidth,height:h.view.outerHeight,x:h.view.screenX,y:h.view.screenY}
  }
  function describe(h) {
    const item = h.player.active()
    return h.label + ' · ' + (item ? (h.player.playing() ? 'Playing' : 'Paused') + ' · ' + fmt(h.player.media().currentTime) + ' · ' + item.title : 'Empty')
  }
  function choose(button, matches) {
    if (!matches.length) return false
    if (matches.length === 1) activate(matches[0],true)
    else popup(button,[...matches.map(h => ['monitor',describe(h),() => activate(h,true)]),
      ['monitor','Bring all forward',() => { for (const h of matches) h.view.focus(); linked?.view.focus() }]])
    return true
  }
  let pinnedQueue
  function pinQueue(h) {
    pinnedQueue=h
    callbacks.changed()
  }
  function pinned() { return pinnedQueue?.alive && !pinnedQueue.view.closed ? pinnedQueue : null }
  function manager() {
    const players = peers()
    const closed = state.closedPlayers || []
    const box = modal('Player queues', players.map((h,i) =>
      '<section class="playerQueue"><button data-select="'+i+'" class="option">'+esc(describe(h))+'</button>'+
      '<button data-pin="'+i+'">Pin queue in tabs</button> <button data-name="'+i+'">Rename</button> <button data-copy="'+i+'">Duplicate queue</button>'+
      '<ol data-drop="'+i+'">'+h.childState.queue.map((id,j) => '<li draggable="true" data-source="'+i+'" data-index="'+j+'">'+esc(callbacks.items().find(m=>m.id===id)?.title || id)+'</li>').join('')+'</ol></section>').join('')+
      '<p>Drag a file between queues to move it. Hold Ctrl to copy.</p><button id="followPlayer">Follow active queue</button> <button id="raisePlayers">Bring all forward</button> <button id="emptyWindow">New empty player</button>'+closed.map((s,i)=>'<button class="option" data-restore="'+i+'">Reopen '+esc(s.name)+'</button>').join(''))
    box.querySelector('#followPlayer').onclick=()=>{pinQueue(null);box.close()}
    box.querySelector('#raisePlayers').onclick=()=>{box.close();for(const h of players)h.view.focus();linked?.view.focus()}
    for(const el of box.querySelectorAll('[data-pin]')) el.onclick=()=>{pinQueue(players[+el.dataset.pin]);box.close()}
    box.querySelector('#emptyWindow').onclick=()=>{box.close();create()}
    for (const el of box.querySelectorAll('[data-select]')) el.onclick=()=>{box.close();activate(players[+el.dataset.select],true)}
    for (const el of box.querySelectorAll('[data-name]')) el.onclick=()=>{const h=players[+el.dataset.name]; ask('Rename player','Name',h.label,value=>{h.label=value;manager()})}
    for (const el of box.querySelectorAll('[data-copy]')) el.onclick=()=>{box.close();create(null,snapshot(players[+el.dataset.copy]))}
    for (const el of box.querySelectorAll('[data-restore]')) el.onclick=()=>{box.close();create(null,closed[+el.dataset.restore])}
    const lists = box.querySelectorAll('[data-drop]')
    let source
    for (const list of lists) {
      list.ondragstart=e=>{const row=e.target.closest('li');if(row) source={h:players[+row.dataset.source],i:+row.dataset.index,id:players[+row.dataset.source].childState.queue[+row.dataset.index]}}
      list.ondragover=e=>{if(source)e.preventDefault()}
      list.ondrop=e=>{e.preventDefault();const dest=players[+list.dataset.drop]
        if(!source || dest===source.h || !dest.alive || !source.h.alive || source.h.childState.queue[source.i]!==source.id)return
        dest.childState.queue.push(source.id)
        if(!e.ctrlKey)source.h.controls.removeAt(source.i)
        callbacks.changed();manager()}
    }
  }
  function create(item,preset) {
    if (playerInstance && catalog.alive && catalog.create) return catalog.create(item,preset)
    if (playerInstance) return spawn(false,item,false,false,preset)
    if (!linked && !opening) {
      if (!spawn(true)) return false
      // A browser may grant only one popup per click.
      if (!spawn(false,item,false,true,preset)) {
        const box=modal('Open independent player','<p>Your current player is moving to its own window.</p><button class="primary">Open new player</button>')
        box.querySelector('.primary').onclick=()=>{box.close();spawn(false,item,false,false,preset)}
      }
      return true
    }
    return spawn(false,item,false,false,preset)
  }
  if (!playerInstance) {
    catalog.create = create
    catalog.adopt = host => { bindController(host); if(host.player) { opened.add(host); activate(host) } }
  }
  function keepIDs(set) {
    for (const host of catalog.peers) {
      if (!host.alive) continue
      for (const id of host.childState.queue) set.add(id)
    }
    for (const entry of pending.values()) if (entry.item) set.add(entry.item.id)
  }
  window.addEventListener('pagehide', e => {
    if (e.persisted) return
    catalog.views.delete(callbacks.renderCollections)
    if (catalog.owner === window) {
      catalog.preferences = {...state}
      catalog.lastPlayer = linked
      catalog.alive = false
      catalog.pendingTabs = null
    }
  })
  desktopControls.addEventListener('change',paint)
  setInterval(maintain,400)
  return {deck,paint,automatic,dock,bring,keepIDs,status,catalog,collectionsChanged,
    detached: () => !!linked,
    detach: preset => spawn(true,null,false,false,preset),
    showController,restoreController,create,manager,pinned,pinQueue,activate,snapshot,peers,activeHost:()=>linked,choose,describe,
  }
}
