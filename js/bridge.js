// The companion is deliberately same-origin. GitHub Pages never receives files or passwords.
const localOrigin = location.protocol === 'http:' && location.hostname === '127.0.0.1'
const sources = new WeakMap()
const originalLocations = new WeakMap()
let statusPromise

async function call(operation, data, signal) {
  if (!localOrigin) throw new Error('Launch the local Queuevid companion to use this feature.')
  const binary = data instanceof Blob
  const response = await fetch('/api/' + operation, {
    method: 'POST',
    headers: {
      'X-Queuevid-Request': '1',
      'Content-Type': binary ? 'application/octet-stream' : 'application/json',
    },
    body: binary ? data : JSON.stringify(data),
    signal,
    cache: 'no-store',
    redirect: 'error',
  })
  if (!response.ok) {
    const details = await response.json().catch(() => ({}))
    throw new Error(details.error || 'The local service did not complete this request.')
  }
  return response
}

async function query(operation, data, signal) {
  return (await call(operation, data, signal)).json()
}

export const setupStatus = () => query('setup/status', {})
export const installTools = packages => query('setup/install', {packages})
export const isLocal = () => localOrigin

export async function available() {
  if (!localOrigin) return false
  if (!statusPromise) {
    statusPromise = query('status', {})
      .then((info) => info.app === 'Queuevid' && info.version === 1)
      .catch(() => {
        statusPromise = null
        return false
      })
  }
  return statusPromise
}

async function sourceID(file, signal) {
  if (!(file instanceof Blob)) throw new Error('Reopen the source file to continue.')
  if (!sources.has(file)) {
    const job = query('stage', file, signal).then((result) => result.id)
    sources.set(file, job)
    job.catch(() => sources.delete(file))
  }
  return sources.get(file)
}

export async function frameAt(item, time, direction = 0) {
  const id = await sourceID(item.file)
  return (await query('frame', { id, time, direction })).time
}

async function render(item, options, label) {
  const { signal, ...settings } = options
  const id = await sourceID(item.file, signal)
  const response = await call('media', { id, ...settings }, signal)
  const suffix = response.headers.get('X-Queuevid-Type')
  const name = (item.name || item.file.name).replace(/\.[^.]*$/, '') + label + suffix
  const output = await response.blob()
  if (!output.size) throw new Error('No frames were exported. Check the selected range.')
  return new File([output], name, { type: output.type })
}

// Times are in seconds. The end boundary is exclusive.
export function exportClip(item, { start, end, fast = false, signal, audioTrack = 0 }) {
  return render(item, { start, end, fast, signal, audioTrack }, '-clip')
}

export async function transcode(item, signal, webm = false) {
  const file = await render(item, { signal, webm, audioTrack: item.track || 0 }, '-compatible')
  const original = originalLocations.get(item.file)
  if (original) {
    originalLocations.set(file, original)
    file.queuevidPath = item.file.queuevidPath
    file.queuevidCreated = item.file.queuevidCreated
  }
  return file
}

export async function locate(item) {
  const original = originalLocations.get(item.file) || savedLocation(item.sourcePath)
  if (!original || !(await available())) return false
  if (!original.remote && original.id && (await query('locate', { id: original.id })).found) return true
  await picker(original.remote, original)
  return true
}

function savedLocation(path) {
  if (!path) return null
  if (path.startsWith('sftp://')) {
    const place = remembered('remote').find((entry) => path.startsWith(entry.label.replace(/\/$/, '') + '/'))
    if (!place) return null
    return { ...place, remote: true, path: path.slice(path.indexOf('/', 7)) }
  }
  if (!/^(\/|[a-z]:[\\/])/i.test(path)) return null
  const split = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return { remote: false, path, directory: path.slice(0, split + 1) }
}

export async function reconnect(item) {
  const place = savedLocation(item.sourcePath)
  if (!place || place.remote || !(await available())) return null
  try {
    const file = await openEntry(place, { path: place.path, name: item.name })
    if (file.size === item.size && file.lastModified === item.modified) return file
  } catch {
    // A removable drive may have gone offline.
  }
  return null
}

async function openEntry(where, entry, session, signal) {
  const mode = where.remote ? 'remote' : 'local'
  const response = await call(mode + '/open', { session, path: entry.path }, signal)
  const blob = await response.blob()
  const modified = entry.modified || Number(response.headers.get('X-Queuevid-Modified'))
  const file = new File([blob], entry.name, { type: blob.type, lastModified: modified })
  const id = response.headers.get('X-Queuevid-ID')
  file.queuevidPath = where.remote ? 'sftp://' + where.host + ':' + where.port + entry.path : entry.path
  file.queuevidCreated = Number(response.headers.get('X-Queuevid-Created')) || null
  originalLocations.set(file, { ...where, id, path: entry.path })
  sources.set(file, Promise.resolve(id))
  return file
}

export function pickSFTP() {
  return picker(true)
}
export function pickLocal(onFolder) {
  return picker(false, null, onFolder)
}

function formatSize(bytes) {
  if (!bytes) return ''
  return bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + ' GB' : Math.ceil(bytes / 1024 ** 2) + ' MB'
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

function remembered(mode) {
  try {
    return JSON.parse(localStorage.getItem('queuevid.sources.' + mode)) || []
  } catch {
    return []
  }
}

function remember(mode, place) {
  const saved = remembered(mode).filter((entry) => entry.label !== place.label)
  try {
    localStorage.setItem('queuevid.sources.' + mode, JSON.stringify([place, ...saved].slice(0, 20)))
  } catch {
    // Browsing still works with disabled storage.
  }
}

export function scanFolder(directory, recursive, signal) {
  return query('local/scan', {directory, recursive}, signal)
}

export async function folderThumbs(item, signal, update) {
  let start = 0
  const thumbs = []
  while (true) {
    const result = await query('local/thumbs', {
      path:item.sourcePath, size:item.size, modified:item.modified, start
    }, signal)
    thumbs.push(...result.thumbs)
    update({duration:result.duration, thumbs:thumbs.slice()})
    if (!result.more) return
    start += 8
  }
}

async function picker(remote, original, onFolder) {
  if (!(await available())) throw new Error('Start the Queuevid companion and open its local URL.')
  const mode = remote ? 'remote' : 'local'
  const saved = remembered(mode)
  const dialog = document.createElement('dialog')
  dialog.className = 'qv-bridge'
  dialog.setAttribute('aria-label', remote ? 'SFTP location' : 'Local location')
  dialog.innerHTML = `
    <style>
      dialog.qv-bridge { box-sizing:border-box; width:min(570px,94vw); max-height:90dvh; padding:20px; background:#191c23;
        color:#fafafa; border-radius:16px; border:1px solid #363a41; font:14px/1.45 system-ui; overflow:auto }
      .qv-bridge::backdrop { background:#050608bf }
      .qv-bridge [hidden] { display:none!important }
      .qv-bridge .qv-row,.qv-bridge .qv-path { display:flex; gap:10px; align-items:center; margin:10px 0 }
      .qv-bridge h2 { flex:1; margin:0; font-size:19px; letter-spacing:-.02em }
      .qv-bridge button { width:auto; border:none; min-height:36px; padding:7px 12px; border-radius:8px; cursor:pointer; color:#fff; background:#30343c }
      .qv-bridge button.primary { background:#ff6046; color:#100c0b; font-weight:650 }
      .qv-bridge button:disabled { opacity:.45; cursor:default }
      .qv-bridge label { display:block; color:#c3c7ce; margin:8px 0; min-width:0 }
      .qv-bridge input:not([type=checkbox]),.qv-bridge select { display:block; box-sizing:border-box; margin-top:4px;
        width:100%; height:38px; font-size:16px; color:#fff; background:#101319; padding:0 10px; border:1px solid #373b44; border-radius:7px }
      .qv-bridge .qv-row>label:first-child,.qv-bridge .qv-path input { flex:1; min-width:0; margin:0 }
      .qv-bridge .qv-list { max-height:min(42dvh,370px); overflow:auto; margin:12px 0; border-block:1px solid #383c43 }
      .qv-bridge .qv-list>* { display:flex; gap:10px; width:100%; margin:0; padding:10px 6px; cursor:pointer; align-items:center;
        text-align:left; background:none; box-sizing:border-box; color:#fff; font-size:14px }
      .qv-bridge .qv-list>*:hover,.qv-bridge .qv-list .target { background:#383e49 }
      .qv-bridge .qv-list span { flex:1; min-width:0; white-space:normal; overflow-wrap:anywhere }
      .qv-bridge small,.qv-bridge .qv-status { color:#b7bdc9; font-size:13px; overflow-wrap:anywhere }
      .qv-bridge .qv-status[data-error] { color:#ff9988 }
      .qv-bridge input[type=checkbox] { accent-color:#ff6046; width:18px; height:18px }
      .qv-bridge .qv-key { overflow-wrap:anywhere; padding:12px; background:#101319; border-radius:10px; margin:12px 0 }
      .qv-bridge .qv-key code { display:block; margin-top:10px; color:#e7edf5 }
    </style>
    <div class="qv-row"><h2></h2><button type="button" class="qv-close">Close</button></div>
    <select aria-label="Recent locations" hidden><option value="">Recent locations</option></select>
    <form>
      <div class="qv-auth">
        <div class="qv-row">
          <label>Host<input name="host" autocapitalize="none" required></label>
          <label style="width:90px">Port<input name="port" type="number" value="22" min="1" max="65535" required></label>
        </div>
        <label>Username<input name="username" autocapitalize="none" autocomplete="off" required></label>
        <label>Password<input name="password" type="password" autocomplete="off" required></label>
        <div class="qv-key" hidden>Confirm this fingerprint with the server owner before connecting.<code></code></div>
      </div>
      <div class="qv-path">
        <button type="button" class="qv-up" hidden>Up</button>
        <input name="directory" aria-label="Folder path" placeholder="Folder path" autocapitalize="none">
        <button type="submit" class="qv-go">Open</button>
      </div>
    </form>
    <div role="status" class="qv-status"></div>
    <div class="qv-folder" hidden>
      <button type="button" class="qv-import primary">Add this folder to library</button>
      <label><input type="checkbox" class="qv-recursive"> Include subfolders</label>
    </div>
    <div class="qv-list" hidden></div>
    <div class="qv-row qv-actions" hidden>
      <label><input type="checkbox" class="qv-all"> All files</label>
      <button type="button" class="primary qv-add" disabled>Add files</button>
    </div>`
  document.body.append(dialog)
  const find = (selector) => dialog.querySelector(selector)
  const form = find('form')
  const inputs = form.elements
  const recent = find('select')
  const status = find('.qv-status')
  const list = find('.qv-list')
  const add = find('.qv-add')
  const all = find('.qv-all')
  const go = find('.qv-go')
  const up = find('.qv-up')
  const controller = new AbortController()
  const signal = controller.signal
  let session,
    fingerprint,
    directory,
    parent,
    place,
    busy = false
  let files = []
  const selected = new Set()
  const close = () => dialog.close()

  find('h2').textContent = original ? 'File location' : remote ? 'SFTP location' : 'Local location'
  find('.qv-close').onclick = close
  find('.qv-auth').hidden = !remote
  for (const field of find('.qv-auth').querySelectorAll('input')) field.disabled = !remote
  if (remote) go.textContent = 'Connect'
  if (saved.length && !original) {
    recent.hidden = false
    saved.forEach((entry, index) => recent.add(new Option(entry.label, String(index))))
    recent.onchange = () => {
      if (recent.value === '') return
      inputs.password.value = ''
      fill(saved[Number(recent.value)])
      if (!remote) form.requestSubmit()
    }
  }

  function fill(where) {
    inputs.host.value = where.host || ''
    inputs.port.value = where.port || 22
    inputs.username.value = where.username || ''
    inputs.directory.value = where.directory || ''
    resetTrust()
  }

  function resetTrust() {
    fingerprint = ''
    find('.qv-key').hidden = true
    if (remote && !session) go.textContent = 'Connect'
  }
  find('.qv-auth').oninput = resetTrust

  function report(text, error = false) {
    status.textContent = text
    status.toggleAttribute('data-error', error)
  }

  function refresh() {
    const checks = list.querySelectorAll('input')
    all.checked = !!checks.length && selected.size === checks.length
    all.disabled = !checks.length || busy
    find('.qv-import').disabled = busy || inputs.directory.value !== directory
    add.disabled = !selected.size || busy
    add.textContent = selected.size
      ? 'Add ' + selected.size + (selected.size === 1 ? ' file' : ' files')
      : 'Add files'
    for (const checkbox of checks) checkbox.checked = selected.has(checkbox.entry)
  }

  async function perform(task) {
    if (busy) return
    busy = true
    form.inert = list.inert = true
    recent.disabled = true
    refresh()
    try {
      await task()
    } catch (error) {
      if (!signal.aborted) report(error.message, true)
    } finally {
      busy = false
      form.inert = list.inert = false
      recent.disabled = false
      refresh()
    }
  }

  async function browse(path) {
    report('Reading folder…')
    const result = await query(mode + '/list', { session, directory: path }, signal)
    find('.qv-folder').hidden = !onFolder
    directory = result.directory
    parent = result.parent
    inputs.directory.value = directory
    up.hidden = !parent || parent === directory
    const entries = result.entries.sort(
      (a, b) =>
        Number(b.directory) - Number(a.directory) ||
        a.name.localeCompare(b.name, undefined, { numeric: true }),
    )
    selected.clear()
    list.replaceChildren()
    list.hidden = false
    find('.qv-actions').hidden = !!original
    let target
    for (const entry of entries) {
      const row = element(entry.directory ? 'button' : 'label', '')
      if (entry.directory) {
        row.type = 'button'
        row.append(element('small', 'Folder'))
        row.onclick = () => perform(() => browse(entry.path))
      } else if (!original) {
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.entry = entry
        box.onchange = () => {
          if (box.checked) selected.add(entry)
          else selected.delete(entry)
          refresh()
        }
        row.append(box)
      }
      row.append(
        element('span', entry.name),
        element('small', entry.directory ? '›' : formatSize(entry.size)),
      )
      if (original?.path === entry.path) {
        target = row
        row.classList.add('target')
      }
      list.append(row)
    }
    if (target) target.scrollIntoView({ block: 'center' })
    report(
      original
        ? original.path
        : !entries.length
          ? 'No media or folders here.'
          : remote
            ? 'Selected files download to this device before playback.'
            : 'Select files to add to your library.',
    )
  }

  form.onsubmit = (event) => {
    event.preventDefault()
    perform(async () => {
      if (remote && !session) {
        report('Connecting…')
        place = {
          host: inputs.host.value.trim(),
          port: Number(inputs.port.value),
          username: inputs.username.value,
        }
        const result = await query(
          'remote/connect',
          { ...place, password: inputs.password.value, fingerprint },
          signal,
        )
        if (result.fingerprint) {
          fingerprint = result.fingerprint
          find('.qv-key').hidden = false
          find('code').textContent = fingerprint
          go.textContent = 'Trust & connect'
          report('New server key for ' + place.host)
          return
        }
        session = result.session
        inputs.password.value = ''
        recent.hidden = true
        find('.qv-auth').hidden = true
        for (const field of find('.qv-auth').querySelectorAll('input')) field.disabled = true
        go.textContent = 'Open'
      }
      await browse(inputs.directory.value)
    })
  }
  inputs.directory.oninput = refresh
  find('.qv-import').onclick = () => perform(async () => {
    report('Scanning folder…')
    const result = await scanFolder(directory, find('.qv-recursive').checked, signal)
    signal.throwIfAborted()
    onFolder(result)
    close()
  })
  up.onclick = () => perform(() => browse(parent))
  all.onchange = () => {
    selected.clear()
    if (all.checked) for (const box of list.querySelectorAll('input')) selected.add(box.entry)
    refresh()
  }

  add.onclick = () =>
    perform(async () => {
      const label = remote ? 'sftp://' + place.host + ':' + place.port + directory : directory
      const where = { ...place, directory, label, remote }
      const result = []
      for (const box of list.querySelectorAll('input')) {
        const entry = box.entry
        if (!selected.has(entry)) continue
        report('Opening ' + (result.length + 1) + ' of ' + selected.size + ' · ' + entry.name)
        result.push(await openEntry(where, entry, session, signal))
      }
      remember(mode, where)
      files = result
      close()
    })

  if (original) fill(original)
  if (remote)
    report('The password stays in this session. Recent locations remember the address and username.')
  const closed = new Promise((resolve) => {
    dialog.onclose = resolve
  })
  dialog.showModal()
  if (!remote) form.requestSubmit()
  await closed
  controller.abort()
  inputs.password.value = ''
  if (session) query('remote/close', { session }).catch(() => {})
  dialog.remove()
  return files
}
