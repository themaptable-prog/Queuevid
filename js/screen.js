import { $, icon, toast } from './ui.js'

// Fullscreen for the whole app keeps the controls, dialogs and tabs usable.
// Stage fullscreen is separately available from the docked video.
export function screenMode(state) {
  const root = document.documentElement
  const installed = ['standalone','minimal-ui','window-controls-overlay'].map(
    mode => matchMedia('(display-mode: '+mode+')'))
  const browser = () => location.protocol !== 'queuevid:' && !navigator.standalone &&
    !installed.some(query => query.matches)
  const supported = () => browser() && !!document.fullscreenEnabled && !!root.requestFullscreen
  const touch = matchMedia('(pointer: coarse)')
  let offered = false
  function paint() {
    const active = document.fullscreenElement === root
    for (const button of document.querySelectorAll('[data-act="appFull"]')) {
      button.hidden = !active && !supported()
      button.title = active ? 'Show browser bars' : 'Hide browser bars'
      button.setAttribute('aria-label',button.title)
      button.innerHTML = icon(active ? 'minimize' : 'maximize')
    }
  }
  async function toggle(silent = false) {
    offered = true
    if (document.fullscreenElement) return document.exitFullscreen()
    try {
      await root.requestFullscreen({navigationUI:'hide'})
    } catch {
      if (!silent) toast('This browser could not enter fullscreen. Try installing Queuevid.')
    }
  }
  function onPlayerTap() {
    if (offered || !state.hideBrowser || !supported() ||
        !touch.matches || document.fullscreenElement || !$('#blank').hidden) return
    // Touch gestures consume synthetic clicks. Run directly in the tap
    // handler while the browser's transient activation is still available.
    toggle(true)
  }
  document.addEventListener('click', event => {
    if (event.isTrusted && event.target.closest('#stage [data-act=play]')) onPlayerTap()
  },true)
  document.addEventListener('fullscreenchange', () => { offered = true; paint() })
  for (const query of installed) query.addEventListener('change',paint)
  function preferences() {
    if (!supported()) return ''
    return '<button class="option" data-close data-act="appFull"></button>' +
      (touch.matches ? '<label class="check"><input type="checkbox" id="autoFull" '+
        (state.hideBrowser?'checked':'')+'> Hide browser bars on the first player tap</label>' : '')
  }
  function bind(save) {
    paint()
    const action = $('#modal [data-act=appFull]')
    if (action) action.append(action.title)
    const input = $('#autoFull')
    if (input) input.onchange = () => {
      state.hideBrowser = input.checked
      if (input.checked) offered = false
      save()
    }
  }
  paint()
  return {supported, toggle, preferences, bind, onPlayerTap}
}
