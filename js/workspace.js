import { $, btn, clamp, icon, modal, toast } from './ui.js'
import { tapSettings } from './touch-controls.js'
import { playerInstance } from './player-window.js'

// One media surface stays mounted while the lower pane changes.
export function workspace(state, deck, save, windows) {
  const player = $('#player')
  const workspace = $('#workspace')
  const stage = $('#stage')
  const pin = btn('pin')
  const tabs = Array.from(document.querySelectorAll('.paneBar [role="tab"]'))
  const sizes = {compact: 28, balanced: 43, large: 62}
  const offsets = new Map()

  const timeline = $('#timeline')
  const desk = $('#desk')
  const paneBar = $('.paneBar')
  const header = $('#bar')
  const desktop = matchMedia('(hover: hover) and (pointer: fine)')

  let confirmPop
  const blank = $('#blank')
  // Only the file pane scrolls in pinned mode. Prevent Chrome from restoring
  // a previous page offset on launch, including after a rotation or upgrade.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  blank.setAttribute('data-controls', '')
  let revealTimeline = false

  function resize() {
    // App fullscreen still includes the tabs. Only stage fullscreen and
    // player-only mode should suspend workspace sizing.
    const focused = player.classList.contains('focus') || document.fullscreenElement === stage
    const detached = windows.detached()
    const pinned = detached || (desktop.matches ? state.desktopPlacement !== 'scroll' : state.pinned !== false)
    player.classList.toggle('pinned', pinned)
    if (focused || !desktop.matches) cancelConfirmation()
    updatePin(detached, pinned)
    const viewport = window.visualViewport
    // Chrome's address bar and keyboard can resize the visible part of the
    // page independently of the layout viewport. Leave pinch zoom alone.
    const height = viewport && viewport.scale === 1 && viewport.height > 265
      ? Math.floor(Math.min(innerHeight, viewport.height)) : innerHeight
    const available = height - header.offsetHeight - parseFloat(getComputedStyle(player.parentElement).paddingTop)
    const budget = available - $('#sharedTools').offsetHeight - paneBar.offsetHeight
    // Separate title and transport bars can occupy the entire picture in
    // landscape. Temporarily overlay them and restore the preference on return.
    const bars = !!state.bars && (focused || !pinned || budget >= (detached ? 400 : 338))
    if (stage.classList.contains('bars') !== bars) deck.mode(bars)
    if (focused) return
    player.style.setProperty('--room', available + 'px')
    if (pinned && window.scrollY && (!viewport || viewport.scale === 1)) window.scrollTo(0, 0)
    const barSpace = bars ? $('#topOverlay').offsetHeight + $('#bottomOverlay').offsetHeight : 0
    const minimum = Math.max(100, Math.min(150, budget - 96), barSpace + 80,
      blank.hidden ? 0 : Math.min(200, budget - 96))
    const fullWidth = Math.round(player.clientWidth * 9 / 16)
    const wanted = state.playerSize === 'custom' ? state.playerPercent : sizes[state.playerSize]
    let picture = Math.round(height * (wanted || sizes.balanced) / 100)
    if (state.playerSize === 'balanced') picture = Math.min(fullWidth, picture)
    if (state.playerSize === 'compact') picture = Math.min(Math.round(fullWidth * .74), picture)
    const reserve = clamp(Math.floor(budget * .42), 96, 184)
    const strip = timeline.offsetHeight
    // Keep all four tabs and the shared step buttons visible even with the
    // waveform open. Only the optional strip moves, never the media element.
    const inList = pinned && !timeline.hidden && budget - strip < (detached ? 280 + barSpace : minimum + reserve)
    if (inList && timeline.parentNode !== workspace) workspace.prepend(timeline)
    else if (!inList && timeline.parentNode !== desk) desk.append(timeline)
    if (inList && revealTimeline) workspace.scrollTop = 0
    revealTimeline = false
    if (detached) {
      player.classList.remove('short-player','short-list')
      return
    }
    const limit = budget - (inList ? 0 : strip) - reserve
    const stageHeight = Math.max(minimum, Math.min(picture + barSpace, pinned ? limit : Infinity))
    player.style.setProperty('--stage-height', stageHeight + 'px')
    player.classList.toggle('short-player', pinned && stageHeight < 156)
    player.classList.toggle('short-list', pinned && budget - stageHeight - (inList ? 0 : strip) < 200)
  }

  function updatePin(detached, pinned) {
    const action = detached ? 'snap' : confirmPop ? 'pop' : pinned ? 'unpin' : 'pin'
    if (pin.dataset.action === action) return
    pin.dataset.action = action
    pin.innerHTML = icon(detached ? 'arrow-down' : confirmPop ? 'arrow-up' : 'pin')
    pin.classList.toggle('on', !detached && pinned)
    pin.setAttribute('aria-pressed', String(!detached && pinned))
    pin.title = {
      snap: 'Snap player above tabs',
      pop: 'Tap again to pop out the player',
      unpin: 'Unpin player while browsing',
      pin: 'Pin player at the top',
    }[action]
    pin.setAttribute('aria-label', pin.title)
  }

  let pending
  function schedule() {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(resize)
  }
  const observer = new ResizeObserver(schedule)
  for (const el of [$('#bar'), $('#sharedTools'), $('#timeline'), $('#topOverlay'), $('#bottomOverlay'), $('.paneBar')]) observer.observe(el)
  // Apply the correct size before the first paint after leaving player-only
  // mode. Waiting for an unrelated media event could leave a phone at 100dvh.
  let focusMode = player.classList.contains('focus')
  new MutationObserver(() => {
    if (focusMode === player.classList.contains('focus')) return
    focusMode = !focusMode
    resize()
  }).observe(player, {attributes:true, attributeFilter:['class']})
  desktop.addEventListener('change', () => {
    if ($('#placement')) syncPlacement()
    schedule()
  })
  $('#modal').addEventListener('close', schedule)
  new MutationObserver(schedule).observe($('#blank'), {attributes:true, attributeFilter:['hidden']})
  window.addEventListener('resize', schedule)
  window.addEventListener('pageshow', schedule)
  window.visualViewport?.addEventListener('resize', schedule)
  const range = $('#rangeInfo')
  let rangeHidden = range.hidden
  new MutationObserver(() => {
    if (rangeHidden === range.hidden) return
    rangeHidden = range.hidden
    if (!rangeHidden) revealTimeline = true
    schedule()
  }).observe(range, {attributes:true, attributeFilter:['hidden']})
  document.addEventListener('fullscreenchange', schedule)

  function paint() {
    stage.classList.toggle('ambient', state.ambient)
    resize()
  }
  function surface(item) {
    const layer = $('#ambience')
    const url = item?.thumbs?.[0]?.url || item?.poster || ''
    if (layer.dataset.image === url) return
    layer.dataset.image = url
    layer.style.backgroundImage = url ? 'url(' + JSON.stringify(url) + ')' : ''
  }
  function select(name, previous) {
    if (previous) offsets.set(previous, workspace.scrollTop)
    const files = name === 'library' || name === 'review'
    $('#browse').hidden = !files
    $('#side').hidden = files
    for (const tab of tabs) {
      const on = tab.dataset.act === name
      tab.classList.toggle('active', on)
      tab.setAttribute('aria-selected',String(on))
      tab.tabIndex = on ? 0 : -1
      if (on) $(files ? '#browse' : '#side').setAttribute('aria-labelledby', tab.id)
    }
    return () => { workspace.scrollTop = offsets.get(name) || 0 }
  }
  function components() {
    return `<div class="layoutOptions">
      <div class="item"><label for="sizing">Player size</label>
        <select id="sizing"><option value="compact">Compact</option><option value="balanced">Balanced</option><option value="large">Large</option><option value="custom">Custom</option></select>
      </div>
      <div id="customHeight">
        <label for="pictureHeight">Picture height</label><output for="pictureHeight"></output>
        <input id="pictureHeight" type="range" min="20" max="85" step="1">
      </div>
      <div class="item"><label for="mode">Player controls</label><select id="mode"><option value="overlay">Video overlay</option><option value="bars">Menu bars</option></select></div>
      <div class="item"><label for="placement">Player position</label>
        <select id="placement">
          ${playerInstance ? '' : '<option value="window">Separate window</option>'}
          <option value="scroll">Scroll with list</option>
          <option value="pinned">Pinned above tabs</option>
        </select>
      </div>
      <label class="check"><input id="pinned" type="checkbox"> Pin player at the top</label>
      <label class="check"><input id="ambient" type="checkbox"> Soft background beside video</label>
      <label class="check"><input id="filmOpen" type="checkbox"> Show timeline and waveform</label>
      <p id="layoutHint"></p>
      <button type="button" id="tapSettings" class="option">${icon('sliders-vertical')}Tap controls</button>
      <button type="button" id="resetLayout" class="secondary">${icon('rotate-ccw')}Reset layout</button>
    </div>`
  }
  function syncPlacement() {
    $('#placement').parentElement.hidden = !desktop.matches
    $('#placement').value = state.desktopPlacement
    $('#pinned').parentElement.hidden = desktop.matches
    $('#pinned').checked = state.pinned
    $('#layoutHint').textContent = desktop.matches
      ? 'Pop out opens a resizable player window. New player opens another with its own queue.'
      : 'On short screens the timeline can scroll with the list. Controls may overlay the video to keep the tabs visible.'
  }
  function bind() {
    const field = $('#sizing')
    const height = $('#pictureHeight')
    function sync() {
      field.value = state.playerSize
      $('#customHeight').hidden = state.playerSize !== 'custom'
      height.value = state.playerPercent
      $('#customHeight output').value = state.playerPercent + '%'
      $('#mode').value = state.bars ? 'bars' : 'overlay'
      syncPlacement()
      $('#ambient').checked = state.ambient
      $('#filmOpen').checked = state.filmOpen
    }
    sync()
    $('#resetLayout').onclick = () => {
      if (state.filmOpen) deck.commands.film()
      Object.assign(state, {playerSize:'balanced', playerPercent:43, bars:false, pinned:true, ambient:true})
      cancelConfirmation()
      state.desktopPlacement = playerInstance ? 'pinned' : 'window'
      if (!playerInstance && desktop.matches && !windows.detached()) windows.detach()
      offsets.clear()
      workspace.scrollTop = 0
      window.scrollTo(0, 0)
      sync()
      paint()
      save()
      $('#modal').close()
      toast('Layout reset')
    }
    field.onchange = () => {
      state.playerSize = field.value
      sync()
      resize()
      save()
    }
    height.oninput = () => {
      state.playerPercent = clamp(+height.value, 20, 85)
      sync()
      resize()
      save()
    }
    $('#mode').onchange = e => { state.bars = e.target.value === 'bars'; paint(); save() }
    $('#tapSettings').onclick = () => tapSettings()
    $('#placement').onchange = event => {
      cancelConfirmation()
      const placement = event.target.value
      if (placement === 'window') {
        if (!windows.detached() && !windows.detach()) { sync(); return }
      } else if (windows.detached()) windows.dock(placement)
      state.desktopPlacement = placement
      window.scrollTo(0, 0)
      resize()
      save()
    }
    $('#pinned').onchange = e => { state.pinned = e.target.checked; resize(); save() }
    $('#ambient').onchange = e => { state.ambient = e.target.checked; paint(); save() }
    $('#filmOpen').onchange = e => {
      if (e.target.checked !== state.filmOpen) deck.commands.film()
    }
  }
  function settings() {
    const label = player.classList.contains('focus') ? 'Show controls and tabs' : 'Focus on video'
    modal('Player layout',components() + '<div class="actions"><button data-act="layout" data-close>' +
      icon('panel-right') + label + '</button><button class="primary" data-close>Done</button></div>')
    bind()
  }
  function cancelConfirmation() {
    clearTimeout(confirmPop)
    confirmPop = null
  }
  function togglePin() {
    if (windows.detached()) {
      windows.dock()
    } else if (!desktop.matches) {
      state.pinned = !state.pinned
      if (state.pinned) window.scrollTo(0, 0)
      toast(state.pinned ? 'Player pinned' : 'Player scrolls with the list')
    } else if (confirmPop) {
      cancelConfirmation()
      if (windows.detach()) state.desktopPlacement = 'window'
    } else if (playerInstance) {
      state.desktopPlacement = state.desktopPlacement === 'scroll' ? 'pinned' : 'scroll'
    } else if (state.desktopPlacement === 'scroll') {
      state.desktopPlacement = 'pinned'
      toast('Player pinned')
    } else {
      state.desktopPlacement = 'scroll'
      confirmPop = setTimeout(() => {
        cancelConfirmation()
        resize()
      }, 3300)
      toast('Player unpinned. Tap ↗ again to pop out.')
    }
    resize()
    save()
  }
  btn('film').addEventListener('timelinechange', () => {
    state.filmOpen = btn('film').getAttribute('aria-expanded') === 'true'
    revealTimeline = state.filmOpen
    schedule()
    save()
  })
  function init() {
    if (!Object.hasOwn(sizes, state.playerSize) && state.playerSize !== 'custom') state.playerSize = 'balanced'
    if (typeof state.pinned !== 'boolean') state.pinned = true
    if (!['window','pinned','scroll'].includes(state.desktopPlacement)) state.desktopPlacement = 'window'
    if (playerInstance) state.desktopPlacement = 'pinned'
    delete state.floatingWindow
    if (!Number.isFinite(state.playerPercent)) state.playerPercent = 43
    state.playerPercent = clamp(state.playerPercent, 20, 85)
    paint()
    if (state.filmOpen) deck.commands.film()
  }
  return { init, select, togglePin, settings, components, bind, surface, resize }
}
