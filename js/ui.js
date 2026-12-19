import { icons } from './icons.js'
export const $ = (selector) => document.querySelector(selector)
export const btn = (action) => document.querySelector('[data-act="' + action + '"]')
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  )
export const icon = (name) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
  (icons[name] || icons.info) +
  '</svg>'
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
export function fmt(time, precise = false) {
  if (!Number.isFinite(time)) return '–:–'
  const ms = Math.round(Math.max(time, 0) * 1000)
  const pad = (number) => String(Math.floor(number)).padStart(2, '0')
  const s = Math.floor(ms / 1000)
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') +
    pad((s % 3600) / 60) +
    ':' +
    pad(s % 60) +
    (precise ? '.' + String(ms % 1000).padStart(3, '0') : '')
  )
}

export function decorate(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon))
    el.removeAttribute('data-icon')
    if (el.title && !el.textContent.trim()) el.setAttribute('aria-label', el.title)
  }
}

let toastTimer
export function toast(text) {
  const area = $('#toast')
  area.textContent = text
  area.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (area.hidden = true), 3300)
}
export function report(error) {
  if (error?.name !== 'AbortError') toast(error?.message || String(error))
}
export function run(fn) {
  try {
    Promise.resolve(fn()).catch(report)
  } catch (error) {
    report(error)
  }
}
export function popup(target, items) {
  const box = $('#popup')
  if (box.matches(':popover-open')) box.hidePopover()
  const entries = items.filter(Boolean)
  box.innerHTML = entries
    .map((entry, i) => {
      if (entry === '-') return '<hr>'
      if (typeof entry === 'string') return '<div class="meta">' + esc(entry) + '</div>'
      const [glyph, label, , cls = ''] = entry
      return '<button data-row="' + i + '" class="' + cls + '">' + icon(glyph) + esc(label) + '</button>'
    })
    .join('')
  const anchor = (target.target?.closest('button') || target.currentTarget || target).getBoundingClientRect()
  box.showPopover()
  const bounds = box.getBoundingClientRect()
  box.style.left = clamp(anchor.right - bounds.width, 8, innerWidth - bounds.width - 8) + 'px'
  const below = anchor.bottom + 6
  const top = below + bounds.height > innerHeight ? anchor.top - bounds.height - 6 : below
  box.style.top = clamp(top, 8, innerHeight - bounds.height - 8) + 'px'
  box.onclick = (e) => {
    const el = e.target.closest('[data-row]')
    if (!el) return
    box.hidePopover()
    run(entries[+el.dataset.row][2])
  }
}
export function modal(title, body, setup) {
  const box = $('#modal')
  box.innerHTML =
    '<div class="flex"><h2>' +
    esc(title) +
    '</h2><button aria-label="Close" title="Close" data-close>' +
    icon('x') +
    '</button></div>' +
    body
  box.onclick = (e) => {
    if (e.target.closest('[data-close]')) box.close()
  }
  setup?.(box)
  if (!box.open) box.showModal()
  return box
}
export function ask(title, label, value, action, submit = 'Save', extra = '') {
  const box = modal(
    title,
    extra +
      '<form><label>' +
      esc(label) +
      '<input name="value" value="' +
      esc(value) +
      '" maxlength="500" required></label><div class="actions"><button type="button" data-close>Cancel</button><button class="primary">' +
      esc(submit) +
      '</button></div></form>',
  )
  const form = box.querySelector('form')
  form.elements.value.select()
  form.onsubmit = (e) => {
    e.preventDefault()
    const text = form.elements.value.value.trim()
    if (!text) return
    box.close()
    run(() => action(text))
  }
}
export function confirmAction(title, message, label, action) {
  const box = modal(
    title,
    '<p>' +
      esc(message) +
      '</p><div class="actions"><button data-close>Cancel</button><button class="primary">' +
      esc(label) +
      '</button></div>',
  )
  box.querySelector('.primary').onclick = () => {
    box.close()
    run(action)
  }
}
