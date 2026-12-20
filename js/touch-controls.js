import { $, clamp, icon, modal } from './ui.js'

const key = 'queuevid.tapControls'
const shifts = [-5, -10, -15, -30, 5, 10, 15, 30]
const defaults = { ratio: 13, minimum: 76, centre: true, enabled: shifts }
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(key))
    if (!data) return defaults
    return {
      ratio: Number.isInteger(data.ratio) ? clamp(data.ratio, 8, 32) : defaults.ratio,
      minimum: Number.isInteger(data.minimum) ? clamp(data.minimum, 32, 96) : defaults.minimum,
      centre: data.centre !== false,
      enabled: Array.isArray(data.enabled) ? shifts.filter(n => data.enabled.includes(n)) : shifts,
    }
  } catch {
    return defaults
  }
}
let prefs = read()
const changes = new EventTarget()
function apply(value) {
  prefs = value
  changes.dispatchEvent(new Event('change'))
}
window.addEventListener('storage', e => {
  if (e.key === key || e.key === null) apply(read())
})

export function tapSettings() {
  const options = (direction, sign) => `<div class="tap-row" role="group" aria-label="${direction}">
    <span>${direction}</span>${shifts.filter(n => n * sign > 0).map(n =>
      `<label><input type="checkbox" value="${n}" name="jump" aria-label="${direction} ${Math.abs(n)} seconds"><span>${Math.abs(n)}s</span></label>`,
    ).join('')}</div>`
  const box = modal('Tap controls', `
    <div class="tap-options">
      <label for="tap-ratio">Button size <output for="tap-ratio"></output></label>
      <input type="range" id="tap-ratio" min="8" max="32">
      <label for="tap-minimum">Minimum size <output for="tap-minimum"></output></label>
      <input type="range" id="tap-minimum" min="32" max="96" step="2">
      <p>Size follows the shorter side of the player. Buttons can shrink below the minimum to fit.</p>
      <output id="tap-result" for="tap-ratio tap-minimum tap-centre"></output>
      <hr>
      <label class="check"><input type="checkbox" id="tap-centre"> Show the centre play/pause button</label>
      <p>Turn this off to tap the picture to play or pause. You can still use the skip buttons below.</p>
      ${options('Back', -1)}
      ${options('Forward', 1)}
      <div class="actions"><button id="tap-reset">Reset to defaults</button><button class="primary" data-close>Done</button></div>
    </div>`)
  const root = box.querySelector('.tap-options')
  const ratio = root.querySelector('#tap-ratio')
  const minimum = root.querySelector('#tap-minimum')
  const centre = root.querySelector('#tap-centre')
  const checks = [...root.querySelectorAll('input[name=jump]')]
  function show(value) {
    ratio.value = value.ratio
    minimum.value = value.minimum
    centre.checked = value.centre
    for (const el of checks) el.checked = value.enabled.includes(+el.value)
    root.querySelector('output[for=tap-ratio]').value = ratio.value + '%'
    root.querySelector('output[for=tap-minimum]').value = minimum.value + ' px'
    ratio.setAttribute('aria-valuetext', ratio.value + ' percent')
    minimum.setAttribute('aria-valuetext', minimum.value + ' pixels')
  }
  function save(value) {
    show(value)
    apply(value)
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Keep this session usable even when browser storage is disabled.
    }
  }
  show(prefs)
  changes.dispatchEvent(new Event('preview'))
  root.oninput = () => save({
    ratio: +ratio.value,
    minimum: +minimum.value,
    centre: centre.checked,
    enabled: checks.filter(el => el.checked).map(el => +el.value),
  })
  root.querySelector('#tap-reset').onclick = () => save(defaults)
}

export function tapOverlay(jumps) {
  const surface = jumps.parentElement
  const stage = $('#stage')
  const top = $('#topOverlay')
  const scrub = $('#scrub')
  const transport = $('#transport')
  let label = 'Play', longest = 0
  function fit() {
    const result = $('#modal[open] #tap-result')
    const centreButton = $('#pictureTransport [data-act=play]')
    centreButton.hidden = !prefs.centre
    const bounds = surface.getBoundingClientRect()
    const buttonSize = Math.min(bounds.width / 5, bounds.height * .34, Math.max(prefs.minimum, Math.min(bounds.width,bounds.height)*prefs.ratio/100))
    surface.style.setProperty('--transport-size', buttonSize + 'px')
    if (jumps.hidden && !result) return
    const { width, height, top: y } = surface.getBoundingClientRect()
    if (!width || !height) return
    const bars = stage.classList.contains('bars')
    const above = Math.max(0, ...Array.from(top.children, el => el.getBoundingClientRect().bottom - y))
    const lowerBar = scrub.offsetHeight ? scrub : transport
    const below = lowerBar.getBoundingClientRect().top - y
    let start = bars ? 4 : above + 4
    const end = (bars || !lowerBar.offsetHeight ? height : Math.min(height, below)) - 4
    const requested = Math.max(prefs.minimum, Math.min(width, height) * prefs.ratio / 100)
    const gap = clamp(width * .012, 4, 12)
    // Prefer two rows, but use vertical strips on narrow phones or a single
    // row on shallow players if it gives larger, reachable targets. Keep an
    // open centre for tapping the video even when its button is disabled.
    function plan(columns) {
      const rows = Math.ceil(longest / columns) || 1
      const side = (width - (2 * columns + 2) * gap) / (2 * columns + 1.35)
      const vertical = (end - start - (rows - 1) * gap) / Math.max(rows, prefs.centre ? 1.35 : 1)
      return { columns, size: Math.min(requested, side, vertical) }
    }
    function best() {
      if (!longest) return { columns: 0, size: Math.min(requested, (width - 8) / 1.35, (end - start) / 1.35) }
      return [plan(Math.ceil(longest / 2)), plan(longest), plan(1)]
        .reduce((a, b) => a.size >= b.size ? a : b)
    }
    let layout = best()
    let compact = false
    if (!bars && layout.size < Math.min(requested, 60)) {
      const original = start
      start = 4
      const larger = best()
      compact = larger.size > layout.size + 2
      if (compact) layout = larger
      else start = original
    }
    const size = Math.max(1, Math.floor(layout.size))
    if (result) {
      const sizes = []
      if (longest) sizes.push(`Skip ${size} px`)
      if (prefs.centre) sizes.push(`Play/pause ${Math.round(size * 1.35)} px`)
      result.value = sizes.join('  ·  ') || 'All tap buttons hidden'
    }
    jumps.toggleAttribute('data-compact', compact)
    jumps.style.setProperty('--jump-size', size + 'px')
    jumps.style.setProperty('--jump-gap', gap + 'px')
    jumps.style.setProperty('--jump-cols', Math.max(1, layout.columns))
    jumps.style.setProperty('--jump-y', (start + end) / 2 + 'px')
  }
  function render() {
    const back = prefs.enabled.filter(n => n < 0)
    const forward = prefs.enabled.filter(n => n > 0)
    longest = Math.max(back.length, forward.length)
    const bank = numbers => '<div class="bank">' + numbers.map(n =>
      `<button data-skip="${n}" aria-label="${n < 0 ? 'Back' : 'Forward'} ${Math.abs(n)} seconds">${n < 0 ? '−' : '+'}${Math.abs(n)}</button>`,
    ).join('') + '</div>'
    const centre = prefs.centre
      ? `<button data-act="play" title="${label}" aria-label="${label}">${icon(label.toLowerCase())}</button>`
      : '<span></span>'
    jumps.innerHTML = bank(back) + centre + bank(forward)
    if (!prefs.centre && !longest) jumps.hidden = true
    fit()
  }
  changes.addEventListener('change', render)
  changes.addEventListener('preview', fit)
  const resize = new ResizeObserver(fit)
  for (const el of [surface, top, $('#bottomOverlay')]) resize.observe(el)
  render()
  return {
    get centre() { return prefs.centre },
    setPlayback(next) {
      if (label === next) return
      label = next
      const centre = jumps.querySelector('[data-act=play]')
      if (!centre) return
      centre.title = label
      centre.setAttribute('aria-label', label)
      centre.innerHTML = icon(label.toLowerCase())
    },
    show() {
      jumps.hidden = !(prefs.centre || longest)
      fit()
    },
  }
}
