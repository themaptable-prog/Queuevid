import { modal, clamp } from './ui.js'

const key = 'queuevid.gestureTiming'
const fields = [
  { name:'delay', label:'Double-tap window', min:150, max:450, value:250 },
  { name:'chain', label:'Time to continue a skip sequence', min:750, max:3000, value:1500 },
  { name:'interval', label:'Time between held skips', min:350, max:950, value:750 },
]
function read() {
  let saved
  try { saved = JSON.parse(localStorage.getItem(key)) } catch {}
  return Object.fromEntries(fields.map(({name,min,max,value}) => [name,
    Number.isFinite(saved?.[name]) ? clamp(saved[name],min,max) : value]))
}
let prefs = read()
window.addEventListener('storage', e => { if (!e.key || e.key === key) prefs = read() })
export const tapTiming = () => prefs

export function tapSettings() {
  const box = modal('Tap controls', '<div class="tap-options"><p>Tap anywhere to play or pause. Double-tap the left half to rewind or the right half to go forward. Hold the second tap to repeat that skip.</p>' +
    fields.map(({name,label,min,max}) => `<label for="tap-${name}">${label}<output for="tap-${name}"></output></label>
      <input type="range" id="tap-${name}" min="${min}" max="${max}" step="25">`).join('') +
    '<div class="actions"><button id="tap-reset">Reset to defaults</button><button class="primary" data-close>Done</button></div></div>')
  function paint() {
    for (const {name} of fields) {
      const input = box.querySelector('#tap-' + name)
      input.value = prefs[name]
      const label = prefs[name] + ' ms'
      box.querySelector('output[for="tap-' + name + '"]').value = label
      input.setAttribute('aria-valuetext', label)
    }
  }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(prefs)) } catch {}
    paint()
  }
  for (const {name} of fields) {
    box.querySelector('#tap-' + name).oninput = e => { prefs[name] = +e.target.value; save() }
  }
  box.querySelector('#tap-reset').onclick = () => {
    for (const {name,value} of fields) prefs[name] = value
    save()
  }
  paint()
}
