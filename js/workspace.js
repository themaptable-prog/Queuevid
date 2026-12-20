import { $, btn, clamp, icon, modal, toast } from './ui.js'

// One media surface stays mounted while the lower pane changes.
export function workspace(state, deck, save) {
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
  const blank = $('#blank')
  // Only the file pane scrolls in pinned mode. Prevent Chrome from restoring
  // a previous page offset on launch, including after a rotation or upgrade.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  blank.setAttribute('data-controls', '')
  let revealTimeline = false

  function resize() {
    const focused = player.classList.contains('focus') || !!document.fullscreenElement
    const pinned = state.pinned !== false
    const viewport = window.visualViewport
    // Chrome's address bar and keyboard can resize the visible part of the
    // page independently of the layout viewport. Leave pinch zoom alone.
    const height = viewport && viewport.scale === 1 && viewport.height > 265
      ? Math.floor(Math.min(innerHeight, viewport.height)) : innerHeight
    const available = height - header.offsetHeight - parseFloat(getComputedStyle(player.parentElement).paddingTop)
    const budget = available - $('#sharedTools').offsetHeight - paneBar.offsetHeight
    // Separate title and transport bars can occupy the entire picture in
    // landscape. Temporarily overlay them and restore the preference on return.
    const bars = state.bars && (focused || !pinned || budget >= 338)
    if (stage.classList.contains('bars') !== bars) deck.mode(bars)
    if (focused) return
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
    const inList = pinned && !timeline.hidden && budget - strip < minimum + reserve
    if (inList && timeline.parentNode !== workspace) workspace.prepend(timeline)
    else if (!inList && timeline.parentNode !== desk) desk.append(timeline)
    if (inList && revealTimeline) workspace.scrollTop = 0
    revealTimeline = false
    const limit = budget - (inList ? 0 : strip) - reserve
    const stageHeight = Math.max(minimum, Math.min(picture + barSpace, pinned ? limit : Infinity))
    player.style.setProperty('--stage-height', stageHeight + 'px')
    player.style.setProperty('--room', available + 'px')
    player.classList.toggle('pinned', pinned)
    player.classList.toggle('short-player', pinned && stageHeight < 156)
    player.classList.toggle('short-list', pinned && budget - stageHeight - (inList ? 0 : strip) < 200)
    if (pinned && window.scrollY && (!viewport || viewport.scale === 1)) window.scrollTo(0, 0)
    pin.classList.toggle('on', pinned)
    pin.setAttribute('aria-pressed', String(pinned))
    pin.title = pinned ? 'Unpin player while browsing' : 'Pin player at the top'
    pin.setAttribute('aria-label', pin.title)
  }

  let pending
  function schedule() {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(resize)
  }
  const observer = new ResizeObserver(schedule)
  for (const el of [$('#bar'), $('#sharedTools'), $('#timeline'), $('#topOverlay'), $('#bottomOverlay'), $('.paneBar')]) observer.observe(el)
  new MutationObserver(schedule).observe(player, {attributes:true, attributeFilter:['class']})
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
  $('.paneBar nav').onkeydown = event => {
    const index = tabs.indexOf(event.target)
    const next = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:tabs.length-1}[event.key]
    if (index < 0 || next == null) return
    event.preventDefault()
    event.stopPropagation()
    const tab = tabs[(next+tabs.length)%tabs.length]
    tab.focus({preventScroll:true})
    tab.click()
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
      <label class="check"><input id="pinned" type="checkbox"> Pin player at the top</label>
      <label class="check"><input id="ambient" type="checkbox"> Soft background beside video</label>
      <label class="check"><input id="filmOpen" type="checkbox"> Show timeline and waveform</label>
      <p>On short screens the timeline can scroll with the list. Player controls may overlay the video to keep the tabs visible.</p>
      <button type="button" id="resetLayout" class="secondary">${icon('rotate-ccw')}Reset layout</button>
    </div>`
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
      $('#pinned').checked = state.pinned
      $('#ambient').checked = state.ambient
      $('#filmOpen').checked = state.filmOpen
    }
    sync()
    $('#resetLayout').onclick = () => {
      if (state.filmOpen) deck.commands.film()
      Object.assign(state, {playerSize:'balanced', playerPercent:43, bars:false, pinned:true, ambient:true})
      offsets.clear()
      workspace.scrollTop = 0
      window.scrollTo(0, 0)
      sync()
      paint()
      save()
      $('#modal').close()
      toast('Layout reset · Player pinned at the top')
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
    $('#pinned').onchange = e => { state.pinned = e.target.checked; resize(); save() }
    $('#ambient').onchange = e => { state.ambient = e.target.checked; paint(); save() }
    $('#filmOpen').onchange = e => {
      if (e.target.checked !== state.filmOpen) deck.commands.film()
    }
  }
  function settings() {
    modal('Player layout',components() + '<div class="actions"><button data-act="layout" data-close>' +
      icon('expand') + 'Focus on video</button><button class="primary" data-close>Done</button></div>')
    bind()
  }
  function togglePin() {
    state.pinned = !state.pinned
    if (state.pinned) window.scrollTo(0,0)
    resize()
    save()
    toast(state.pinned ? 'Player pinned' : 'Player scrolls with the list')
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
    if (!Number.isFinite(state.playerPercent)) state.playerPercent = 43
    state.playerPercent = clamp(state.playerPercent, 20, 85)
    paint()
    if (state.filmOpen) deck.commands.film()
  }
  return { init, select, togglePin, settings, components, bind, surface }
}
