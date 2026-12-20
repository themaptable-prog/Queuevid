import {isMedia, pickFolder, pickFiles} from './storage.js'
import {icon, modal, report, run, toast} from './ui.js'

const order = new Intl.Collator(undefined, {numeric:true})
const compare = (a,b) => order.compare(a.folder,b.folder) || order.compare(a.file.name,b.file.name)
const isFolder = item => item?.kind === 'directory' || item?.isDirectory === true

// Drag data is protected again as soon as the event returns. Ask for every
// handle now, including fallbacks, before awaiting a single one.
function attempt(get) {
  try { return get() } catch { return null }
}
export function captureDrop(transfer) {
  const files = Array.from(transfer.files || [])
  const items = Array.from(transfer.items || []).filter(item => item.kind === 'file')
  if (!items.length) return files.map(file => ({file}))
  return items.map((item, i) => ({
    handle: Promise.resolve(attempt(() => item.getAsFileSystemHandle?.())).catch(() => null),
    entry: attempt(() => item.webkitGetAsEntry?.()),
    file: attempt(() => item.getAsFile?.()) || files[i],
  }))
}

async function* children(directory) {
  if (directory.kind === 'directory') {
    yield* directory.values()
    return
  }
  // Chromium's older directory API may split a folder into batches of 100.
  const reader = directory.createReader()
  for (;;) {
    const batch = await new Promise((resolve,reject) => reader.readEntries(resolve,reject))
    if (!batch.length) return
    yield* batch
  }
}

async function readFile(node) {
  if (node.kind === 'file') return {file:await node.getFile(), handle:node}
  const file = await new Promise((resolve,reject) => node.file(resolve,reject))
  return {file}
}

export async function readDropEntries(roots, progress = () => {}) {
  const entries = []
  let skipped = 0
  let examined = 0
  async function read(node, path, found) {
    const {file,handle} = await readFile(node)
    if (isMedia(file)) found.push({file,handle,folder:path})
  }
  async function visit(directory, parent, found) {
    const path = parent ? parent + '/' + directory.name : directory.name
    // Limit parallel file reads on external drives. Read only file metadata.
    const batch = []
    try {
      for await (const child of children(directory)) {
        if (isFolder(child)) {
          try { await visit(child, path, found) } catch { skipped++ }
        } else {
          batch.push(read(child, path, found).catch(() => { skipped++ }))
        }
        if (batch.length === 8) await Promise.all(batch.splice(0))
        if (++examined % 32 === 0) progress(examined)
      }
    } finally {
      await Promise.all(batch)
    }
  }
  // Keep separate top-level selections in drag order. Sort each directory
  // like the folder picker regardless of the order in which reads complete.
  for (const root of roots) {
    const handle = await root.handle
    const found = []
    let opened = false
    for (const node of [handle, root.entry]) {
      if (!node) continue
      try {
        if (isFolder(node)) await visit(node, '', found)
        else await read(node, '', found)
        opened = true
        break
      } catch {
        // Do not append a second copy of an already partially read tree.
        if (found.length) break
      }
    }
    if (!opened && !isFolder(handle) && !isFolder(root.entry) && root.file) {
      const file = root.file
      const folder = (file.webkitRelativePath || '').split('/').slice(0,-1).join('/')
      if (isMedia(file)) found.push({file,folder})
      opened = true
    }
    if (!opened) skipped++
    for (const media of found.sort(compare)) entries.push(media)
  }
  return {entries, skipped}
}

function external(event) {
  const transfer = event.dataTransfer
  return transfer && (Array.from(transfer.types || []).some(type =>
    ['files','text/uri-list','application/x-moz-file'].includes(type.toLowerCase())) ||
    transfer.files?.length || Array.from(transfer.items || []).some(item => item.kind === 'file'))
}
function targetFor(target, destination) {
  const dialog = document.querySelector('dialog[open]')
  if (dialog) {
    // An open playlist source picker still belongs to its selected playlist.
    // Avoid accidentally queuing media over unrelated dialogs.
    const picker = dialog.querySelector('[data-add-to-selection],.playlistFolders')
    return {dest:picker ? destination(picker.dataset.addToSelection === 'library' ? 'library' : 'lists') : null, picker}
  }
  const queueTab = target.closest?.('[data-queue-view],[data-group]')
  if (queueTab) {
    const index = Number(queueTab.dataset.queueView ?? queueTab.dataset.group)
    return {dest:destination('queue',undefined,index),highlight:queueTab}
  }
  const row = target.closest?.('[data-list]')
  const tab = target.closest?.('[role="tab"]')
  const pane = target.closest?.('#workspace,[role="tabpanel"]')
  const selected = pane && document.querySelector('.paneBar [role="tab"][aria-selected="true"]')
  const page = row ? 'lists' : (tab || selected)?.dataset.act || 'queue'
  const dest = destination(page, row ? Number(row.dataset.list) : undefined)
  return {dest, highlight:row || tab || selected || document.getElementById('queueTab')}
}

export function configureDrops({destination, prepare, receive}) {
  const status = document.getElementById('drop') || document.body.appendChild(document.createElement('div'))
  status.id = 'drop'
  status.hidden = true
  status.setAttribute('role','status')
  status.innerHTML = icon('folder-plus') + '<span></span>'
  const label = status.querySelector('span')
  const listeners = new AbortController()
  const on = (type,fn) => window.addEventListener(type,fn,{capture:true,signal:listeners.signal})
  let marked, leaving, scanning = '', dragging = false
  let pending = Promise.resolve()
  function show(text, top = false) {
    const full = document.fullscreenElement
    const panel = text && (document.querySelector('dialog[open]') || (full !== document.documentElement && full))
    const owner = panel || document.body
    if (status.parentElement !== owner) owner.appendChild(status)
    status.hidden = !text
    status.classList.toggle('dropTop',top)
    if (label.textContent !== text) label.textContent = text
  }
  function clear() {
    clearTimeout(leaving)
    dragging = false
    marked?.removeAttribute('data-drop-target')
    marked = null
    show(scanning)
  }
  function preview(event) {
    if (!external(event)) return
    event.preventDefault()
    clearTimeout(leaving)
    dragging = true
    const {dest,highlight} = targetFor(event.target,destination)
    event.dataTransfer.dropEffect = dest ? 'copy' : 'none'
    if (marked !== highlight) {
      marked?.removeAttribute('data-drop-target')
      marked = highlight
      marked?.setAttribute('data-drop-target','')
    }
    show(dest ? 'Drop to add to ' + dest.label : 'Close this dialog to drop files',event.clientY > innerHeight * .5)
  }
  on('dragenter',preview)
  on('dragover',preview)
  on('dragleave',event => {
    if (!dragging || event.relatedTarget) return
    clearTimeout(leaving)
    leaving = setTimeout(clear,60)
  })
  on('dragend',clear)
  on('blur',clear)
  on('drop',event => {
    if (!external(event)) { clear(); return }
    event.preventDefault()
    clear()
    try {
      const {dest,picker} = targetFor(event.target,destination)
      if (!dest) return
      const roots = captureDrop(event.dataTransfer)
      if (prepare?.(dest) === false) return
      picker?.closest('dialog').close()
      if (!roots.length) {
        const box = modal('Add to ' + dest.label,
          '<p>Chrome supplied a link. Choose the folder or files to give Queuevid access.</p>' +
          '<div class="actions"><button data-drop-files>Choose files</button><button class="primary" data-drop-folder>Choose folder</button></div>')
        function choose(folder) {
          box.close()
          run(async () => {
            const entries = await (folder ? pickFolder(false) : pickFiles())
            if (entries.length) await receive(entries,dest)
          })
        }
        box.querySelector('[data-drop-files]').onclick = () => choose(false)
        box.querySelector('[data-drop-folder]').onclick = () => choose(true)
        return
      }
      // Preserve order when a second drop follows a large folder. Both
      // sets of handles were requested during their own trusted event.
      pending = pending.then(() => processDrop(roots,dest)).catch(report)
    } catch (error) { report(error) }
  })

  async function processDrop(roots,dest) {
    const progress = count => {
      scanning = 'Scanning for ' + dest.label + (count ? ' · ' + count + ' items' : '…')
      if (!dragging) show(scanning)
    }
    const timer = setTimeout(() => { if (!scanning) progress() },200)
    let result
    try { result = await readDropEntries(roots,progress) }
    finally {
      clearTimeout(timer)
      scanning = ''
      if (!dragging) show('')
    }
    const {entries,skipped} = result
    if (!entries.length) {
      toast(skipped ? 'Cannot read this selection. Try opening it with the file or folder picker.' :
        'No supported media found. Try a folder with audio or video files.')
      return
    }
    await receive(entries,dest)
    if (skipped) toast(entries.length + ' media files found · ' + skipped + ' inaccessible entries skipped')
  }
  return () => { listeners.abort(); clear() }
}
