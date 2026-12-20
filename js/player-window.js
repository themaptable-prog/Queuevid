import { $, icon, fmt, toast } from './ui.js'

// Every instance loads the normal offline player in its own browsing context.
// No media bytes, local paths or handles go into URLs or cross-origin messages.
const windowTag = /^#qv-player-([a-f0-9]{32})$/
const fileView = location.protocol === 'file:' || location.href === 'about:blank'
// Capture only the unmodified bootstrap HTML, before the UI receives any
// user data. Offline windows can start directly from the running version.
const staticDocument = location.protocol === 'queuevid:' ? '' : '<!doctype html>' + document.documentElement.outerHTML
const childID = window.queuevidFileChild || windowTag.exec(location.hash)?.[1]
export const playerInstance = !!childID
export const desktopControls = matchMedia('(hover: hover) and (pointer: fine)')
export const canPop = () => desktopControls.matches || location.protocol === 'queuevid:' || playerInstance

export function takePlayer() {
  if (!childID) return null
  try { return window.opener?.takeQueuevidPlayer?.(childID,window) || null }
  catch { return null }
}

// A detached primary player shares its queue and media with the list window.
// Additional players use their own queues and playback positions.
export function playerWindows(local, state, callbacks) {
  const pending = new Map()
  const opened = new Set()
  // One catalog owner keeps references to every live child queue, including
  // children of children. Only its own session is ever written to IndexedDB.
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
    for (const el of document.querySelectorAll('[data-window-action]')) {
      el.hidden = !canPop() || (el.dataset.act === 'detach' && (linked || playerInstance))
    }
    document.documentElement.toggleAttribute('data-child-player',playerInstance)
    status()
    callbacks.resize()
  }
  function dock(placement = 'scroll', keepPlaying = true) {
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
    try {
      item = source.active()
      time = item ? source.media().currentTime || item.position || 0 : 0
      play = keepPlaying && source.playing()
      source.pause()
    } catch { /* The browser has already closed the renderer. */ }
    linked = null
    old.alive = false
    opened.delete(old)
    catalog.peers.delete(old)
    state.desktopPlacement = placement
    try {
      local.volume(source.video.volume)
      local.video.muted = source.video.muted
      local.setSpeed(source.getSpeed())
    } catch {}
    local.focus(false)
    if (keepPlaying && !old.view.closed) old.view.close()
    if (!keepPlaying) { tried = false; state.desktopPlacement = 'window' }
    paint()
    callbacks.restore(item,time,play)
  }
  function bring() {
    if (linked && !linked.view.closed) {
      linked.view.focus()
      return true
    }
    return false
  }
  // A single-use handshake also checks the exact WindowProxy we opened.
  // A second tab visiting the same fragment cannot join a playback session.
  window.takeQueuevidPlayer = (id, view) => {
    const entry = pending.get(id)
    if (!entry || entry.view !== view || view.closed) return null
    pending.delete(id)
    const main = entry.main
    const host = {
      main, alive: true, view, owner: window, state, catalog,
      items: callbacks.items(), target: entry.item,
      notify() {
        if (!host.alive) return
        callbacks.save()
        if (main) { host.lastItem = current().active(); status() }
      },
      connect(player, childState) {
        host.player = player
        host.childState = childState
        opened.add(host)
        catalog.peers.add(host)
        if (!main) return
        const item = local.active()
        host.lastItem = item
        const time = item ? local.media().currentTime || item.position || 0 : 0
        const play = local.playing() || entry.play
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
        return {item,time,play,level,speed,muted}
      },
      leave() {
        if (!host.alive) return
        if (linked === host) dock('scroll',false)
        host.alive = false
        opened.delete(host)
        catalog.peers.delete(host)
        callbacks.save()
      },
      lists() { window.focus() },
      snap() { if (linked === host) dock() },
      refresh() { if (host.alive) callbacks.changed() },
    }
    return host
  }
  function spawn(main, item = null, play = false, quiet = false) {
    if (main && (bring() || opening)) return true
    if (main && playerInstance) return false
    if (main) tried = true
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('')
    const url = new URL(location.href)
    url.hash = 'qv-player-' + id
    const w = Math.min(880,window.screen.availWidth - 24)
    const h = Math.min(520,window.screen.availHeight - 80)
    const delta = 26 * (catalog.serial++ % 6)
    const x = Math.round(Math.max(0,(window.screen.availWidth-w)/2 + delta))
    const y = Math.round(Math.max(0,(window.screen.availHeight-h)/2 + delta))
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
    pending.set(id,{view,main,item,play})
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
      if (host.view.closed) host.leave()
    }
    status()
  }
  function keepIDs(set) {
    for (const host of catalog.peers) {
      if (host.view.closed) { catalog.peers.delete(host); continue }
      if (!host.main) for (const id of host.childState.queue) set.add(id)
    }
    for (const entry of pending.values()) if (entry.item) set.add(entry.item.id)
  }
  window.addEventListener('pagehide', e => {
    if (e.persisted) return
    catalog.views.delete(callbacks.renderCollections)
    if (catalog.owner === window) catalog.alive = false
    for (const host of opened) host.alive = false
  })
  desktopControls.addEventListener('change',paint)
  setInterval(maintain,400)
  return {deck,paint,automatic,dock,bring,keepIDs,status,catalog,collectionsChanged,
    detached: () => !!linked,
    detach: () => spawn(true),
    create: item => spawn(false,item),
  }
}
