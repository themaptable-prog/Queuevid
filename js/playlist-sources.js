import { esc, icon, modal, run, toast } from './ui.js'
import { pickFiles, pickFolder } from './storage.js'

const countText = count => count + (count === 1 ? ' file' : ' files')

// Add snapshots of the source lists. Later edits to the queue, another
// playlist or the library do not change this playlist's contents or order.
export function playlistSources({ target, state, library, folderPaths, addIDs, addEntries }) {
  const others = state.playlists.filter(list => list !== target)
  const hasFolders = library.some(file => file.folder)
  const available = others.filter(list => list.ids.length)
  const options = [
    ['queue', 'list-video', 'Current queue', countText(state.queue.length), state.queue.length, () => addIDs(state.queue)],
    ['playlist', 'list-music', 'Another playlist', available.length ? 'Choose one' : 'No other playlists with files', available.length,
      () => pickPlaylist(others,state,addIDs)],
    ['library', 'library', 'Entire library', countText(library.length), library.length,
      () => addIDs(library.map(file => file.id))],
    ['folders', 'folder', 'Library folders', hasFolders ? 'Choose one or more' : 'No folders in Library', hasFolders,
      () => pickLibraryFolders(library,folderPaths,addIDs)],
    ['files', 'files', 'Choose files', 'From this device', true, async () => addEntries(await pickFiles())],
    ['folder', 'folder-open', 'Choose a folder', 'Includes subfolders', true, async () => addEntries(await pickFolder(false))],
  ]
  const box = modal('Add to ' + target.name,
    '<div class="playlistSources" data-add-to-selection>' +
    options.map(([key,glyph,label,detail,enabled]) =>
      '<button class="option" data-source="' + key + '"' + (enabled ? '' : ' disabled') + '>' +
      icon(glyph) + '<span>' + label + '<small>' + detail + '</small></span></button>',
    ).join('') + '</div><p>Files are added at the end. Repeated entries are kept.</p>')
  box.querySelectorAll('[data-source]').forEach((button,i) => {
    button.onclick = () => {
      box.close()
      run(options[i][5])
    }
  })
}

export function librarySources(state, addIDs, pick) {
  const box = modal('Add to Library',
    '<div class="playlistSources" data-add-to-selection="library">' +
    '<button class="option" data-source="queue">' + icon('list-video') + 'Current queue · ' + countText(state.queue.length) + '</button>' +
    '<button class="option" data-source="playlist">' + icon('list-music') + 'Choose a playlist</button>' +
    '<button class="option" data-source="files">' + icon('files') + 'Choose files</button>' +
    '<button class="option" data-source="folder">' + icon('folder-open') + 'Choose a folder</button></div>')
  const source = key => box.querySelector('[data-source="' + key + '"]')
  source('queue').disabled = !state.queue.length
  source('playlist').disabled = !state.playlists.some(list=>list.ids.length)
  source('queue').onclick = () => { box.close(); addIDs(state.queue) }
  source('playlist').onclick = () => pickPlaylist([...state.playlists],state,addIDs,'library')
  for(const key of ['files','folder']) source(key).onclick = () => { box.close(); run(()=>pick(key==='folder')) }
}

function pickPlaylist(lists, state, addIDs, destination = 'lists') {
  const box = modal(destination === 'library' ? 'Add playlist to Library' : 'Add another playlist',
    '<div class="playlistSources" data-add-to-selection="' + destination + '">' +
    lists.map(list =>
      '<button class="option"' + (list.ids.length ? '' : ' disabled') + '>' + icon('list-music') +
      '<span>' + esc(list.name) + '<small>' + countText(list.ids.length) + '</small></span></button>',
    ).join('') + '</div>')
  box.querySelectorAll('.option').forEach((button,i) => {
    button.onclick = () => {
      box.close()
      if (!state.playlists.includes(lists[i])) return toast('Source playlist already removed')
      addIDs(lists[i].ids)
    }
  })
}

function pickLibraryFolders(library, folderPaths, addIDs) {
  const paths = new Map()
  const rows = []
  for (const file of library) {
    if (!file.folder) continue
    const parents = folderPaths(file.folder)
    const direct = parents.at(-1)
    if (!direct) continue
    rows.push({id:file.id, parents, direct})
    for (const path of parents) {
      if (!paths.has(path)) paths.set(path, {direct:0, total:0})
      paths.get(path).total++
    }
    paths.get(direct).direct++
  }
  if (!paths.size) return toast('No folders in Library')
  const collator = new Intl.Collator(undefined, {numeric:true})
  const sorted = [...paths.keys()].sort((a,b) => {
    const x = a.split('/')
    const y = b.split('/')
    for (let i = 0; i < Math.min(x.length,y.length); i++) {
      const order = collator.compare(x[i],y[i])
      if (order) return order
    }
    return x.length - y.length
  })
  const box = modal('Add library folders',
    (paths.size > 8 ? '<input type="search" placeholder="Find folders" aria-label="Find library folders">' : '') +
    '<label class="check"><input id="includeNested" type="checkbox" checked>Include subfolders</label>' +
    '<div class="playlistFolders">' +
    sorted.map(path => '<label class="check"><input type="checkbox"><span>' + esc(path) +
      '</span><small></small></label>').join('') +
    '<p hidden>No matching folders</p></div><div class="actions"><button data-close>Cancel</button><button class="primary" aria-live="polite"></button></div>')
  const recursive = box.querySelector('#includeNested')
  const confirm = box.querySelector('.primary')
  const checks = [...box.querySelectorAll('.playlistFolders input')]
  const search = box.querySelector('input[type=search]')
  if (search) search.oninput = () => {
    const term = search.value.trim().toLocaleLowerCase()
    let matches = 0
    checks.forEach((input,i) => {
      const match = sorted[i].toLocaleLowerCase().includes(term)
      if (match) matches++
      input.parentElement.hidden = !match
    })
    box.querySelector('.playlistFolders p').hidden = !!matches
  }
  const chosen = new Set()
  let ids
  function update() {
    // Filter the Library once, ensuring overlapping parent and child
    // selections add each file just once, in the original Library order.
    ids = rows.filter(row => recursive.checked
      ? row.parents.some(path => chosen.has(path))
      : chosen.has(row.direct)).map(row => row.id)
    confirm.textContent = 'Add ' + countText(ids.length)
    confirm.disabled = !ids.length
  }
  checks.forEach((input,i) => {
    input.onchange = () => {
      if (input.checked) chosen.add(sorted[i])
      else chosen.delete(sorted[i])
      update()
    }
  })
  recursive.onchange = () => {
    checks.forEach((input,i) => {
      const counts = paths.get(sorted[i])
      const count = recursive.checked ? counts.total : counts.direct
      input.parentElement.querySelector('small').textContent = count
      input.disabled = !count
    })
    update()
  }
  recursive.onchange()
  confirm.onclick = () => {
    box.close()
    addIDs(ids)
  }
}
