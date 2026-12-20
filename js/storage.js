import { materialize } from './bridge.js'
// Only the user's explicit "Keep offline" choice writes media bytes.
// File handles and review state survive permission expiry independently.
const scope = new URL('../', import.meta.url).pathname
const fields = [
  'id',
  'inLibrary',
  'inReview',
  'name',
  'title',
  'folder',
  'size',
  'type',
  'modified',
  'created',
  'opened',
  'watched',
  'duration',
  'status',
  'notes',
  'ranges',
  'position',
  'track',
  'demo',
  'offline',
  'handle',
  'sourcePath',
  'linkedPath',
  'frameDuration',
  'markIn',
  'markOut',
]
const extensions = [
  'mp4',
  'webm',
  'mov',
  'm4v',
  'mkv',
  'avi',
  'mpg',
  'mpeg',
  'm2ts',
  'mts',
  'ts',
  'wmv',
  'flv',
  '3gp',
  '3g2',
  'ogv',
  'vob',
  'hevc',
  'mxf',
  'mp3',
  'wav',
  'aif',
  'aiff',
  'flac',
  'm4a',
  'm4b',
  'aac',
  'ogg',
  'oga',
  'opus',
  'wma',
  'weba',
  'ac3',
  'dts',
  'amr',
  'caf',
  ...'asf divx rm rmvb mka wv ape au m2v m1v m2t m2a mp2 f4v 3gpp 3gpp2 avc h264 h265 ivf w64 voc tta dsf mpv eac3 asf'.split(' '),
]

export function isMedia(file) {
  return /^(video|audio)\//.test(file.type) || extensions.includes(file.name.split('.').pop().toLowerCase())
}

let opening
function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('queuevid-library:' + scope, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('state')
        db.createObjectStore('copies')
        db.createObjectStore('folders', { autoIncrement: true })
      }
      request.onblocked = () => reject(new Error('Another Queuevid window is using the library.'))
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          opening = null
        }
        resolve(db)
      }
    })
  }
  return opening
}

async function transaction(names, mode, start) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode)
    tx.onabort = () => reject(tx.error || new Error('Storage operation interrupted'))
    try {
      const readResult = start(...names.map((name) => tx.objectStore(name)))
      tx.oncomplete = () => resolve(readResult?.())
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}

// Store the queue, metadata and removals as a single commit. Never persist
// object URLs, live preview arrays, playing elements or in-memory files.
function recordsFor(items) {
  return items.map(item => {
    const record = {}
    for (const key of fields) if (item[key] !== undefined) record[key] = item[key]
    return record
  })
}
function write(state, copies, items, session, owner) {
  const ids = new Set(items.map(record => record.id))
  state.put({items,session,owner}, 'current')
  const keys = copies.getAllKeys()
  keys.onsuccess = () => {
    for (const id of keys.result) if (!ids.has(id)) copies.delete(id)
  }
}
export function save(items, session, owner, originals = []) {
  const records = recordsFor(items)
  return transaction(['state','copies'],'readwrite',(state,copies) => {
    write(state,copies,records,session,owner)
    for(const m of originals) copies.put(m.file,m.id)
  })
}

// A player that outlives its list window can still save explicit changes.
// Guard the read + write in one transaction. Leave the original queue and
// preferences untouched, and never overwrite a newer window's profile.
export function saveCollections(items, {playlists,pathFolders}, owner, liveIDs = [], checkpoint) {
  const records = recordsFor(items)
  return transaction(['state','copies'],'readwrite',(state,copies) => {
    let saved = false
    const read = state.get('current')
    read.onsuccess = () => {
      if (read.result?.owner !== owner) return
      const session = {...read.result.session,...checkpoint,playlists,pathFolders}
      const keep = new Set([...(session.savedSession?.queue || []),...liveIDs])
      for(const library of session.libraryShelf || [])for(const id of library.ids)keep.add(id)
      for(const player of session.closedPlayers || [])for(const id of player.queue)keep.add(id)
      for (const list of playlists) for (const id of list.ids) keep.add(id)
      const referenced = records.filter(item => item.inReview || item.inLibrary || keep.has(item.id))
      try {
        write(state,copies,referenced,session,owner)
        saved = true
      } catch { state.transaction.abort() }
    }
    return () => saved
  })
}

export async function keep(item, enabled = true) {
  if (enabled && !item.file) throw new Error('Reconnect this file before keeping a copy.')
  const copy = enabled && await materialize(item.file)
  await transaction(['copies'], 'readwrite', (copies) => {
    if (enabled) copies.put(copy, item.id)
    else copies.delete(item.id)
  })
  item.offline = enabled
}

async function permitted(handle, prompt) {
  if (!handle.queryPermission) return true
  const options = { mode: 'read' }
  if ((await handle.queryPermission(options)) === 'granted') return true
  return prompt && (await handle.requestPermission(options)) === 'granted'
}

async function readFile(handle, prompt) {
  try {
    if (handle && (await permitted(handle, prompt))) return await handle.getFile()
  } catch {
    // Removable storage disconnected, file moved, or access revoked.
  }
  return null
}

async function originalFile(item, prompt) {
  const file = await readFile(item.handle, prompt)
  // A path can be reused for a new recording. Keep the saved annotations
  // and thumbnail index tied to the same identity used at import.
  if (!file || file.name !== item.name) return null
  if (item.size != null && file.size !== item.size) return null
  if (item.modified != null && file.lastModified !== item.modified) return null
  return file
}

export function reconnect(item) {
  return originalFile(item, true)
}

// A disconnected drive must never hold up menus, playback or app installation.
export async function load() {
  return transaction(['state', 'copies'], 'readonly', (state, copies) => {
    const saved = state.get('current')
    const copiesById = copies.getAllKeys()
    return () => {
      const data = saved.result || {items: [], session: {}}
      const ids = new Set(copiesById.result)
      for (const item of data.items) {
        item.offline = ids.has(item.id)
        item.file = null
      }
      return data
    }
  })
}

export async function restoreFile(item) {
  if (item.file || (!item.offline && !item.handle)) return item.file
  if (item.offline) {
    const copy = await transaction(['copies'], 'readonly', copies => {
      const entry = copies.get(item.id)
      return () => entry.result
    })
    if (copy) return copy
  }
  return originalFile(item, false)
}

function inputFiles(directory) {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    if (directory) input.webkitdirectory = true
    else input.accept = ['audio/*', 'video/*', ...extensions.map((ext) => '.' + ext)].join(',')
    input.oncancel = () => resolve([])
    input.onchange = () =>
      resolve(
        [...input.files].filter(isMedia).map((file) => ({
          file,
          handle: null,
          folder: (file.webkitRelativePath || '').split('/').slice(0, -1).join('/'),
        })),
      )
    input.click()
  })
}

export async function pickFiles() {
  if (location.protocol === 'queuevid:' || !window.showOpenFilePicker) return inputFiles(false)
  try {
    const handles = await window.showOpenFilePicker({ multiple: true })
    const entries = []
    for (const handle of handles) {
      const file = await readFile(handle, false)
      if (file && isMedia(file)) entries.push({ file, handle, folder: '' })
    }
    return entries
  } catch (error) {
    if (error.name === 'AbortError') return []
    if (error.name === 'SecurityError') return inputFiles(false)
    throw error
  }
}

export async function scanFolder(handle) {
  if (!(await permitted(handle, true))) throw new Error('Allow access to this folder to scan it.')
  const entries = []
  async function visit(directory, folder) {
    for await (const child of directory.values()) {
      if (child.kind === 'directory') {
        try {
          await visit(child, folder + '/' + child.name)
        } catch (error) {
          if (!['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error.name)) throw error
        }
      } else {
        const file = await readFile(child, false)
        if (file && isMedia(file)) entries.push({ file, handle: child, folder })
      }
    }
  }
  await visit(handle, handle.name)
  const collator = new Intl.Collator(undefined, { numeric: true })
  return entries.sort(
    (a, b) => collator.compare(a.folder, b.folder) || collator.compare(a.file.name, b.file.name),
  )
}

function folderEntries() {
  return transaction(['folders'], 'readonly', (folders) => {
    const keys = folders.getAllKeys()
    const handles = folders.getAll()
    return () => handles.result.map((handle, index) => ({ handle, key: keys.result[index] }))
  })
}

export async function getFolders() {
  return (await folderEntries()).map((entry) => entry.handle)
}

async function folderKey(handle) {
  for (const entry of await folderEntries()) {
    if (await entry.handle.isSameEntry(handle)) return entry.key
  }
}

export async function forgetFolder(handle) {
  const key = await folderKey(handle)
  if (key !== undefined)
    await transaction(['folders'], 'readwrite', (folders) => {
      folders.delete(key)
    })
}

export async function pickFolder(remember = false) {
  if (location.protocol === 'queuevid:' || !window.showDirectoryPicker) return inputFiles(true)
  let handle
  try {
    handle = await window.showDirectoryPicker({ mode: 'read' })
  } catch (error) {
    if (error.name === 'AbortError') return []
    if (error.name === 'SecurityError') return inputFiles(true)
    throw error
  }
  const entries = await scanFolder(handle)
  if (!remember) return entries
  try {
    const key = await folderKey(handle)
    await transaction(['folders'], 'readwrite', (folders) => {
      if (key === undefined) folders.add(handle)
      else folders.put(handle, key)
    })
  } catch {
    // A browser without durable storage can still play the selection.
  }
  return entries
}
