// Only explicit collections outlive a session. A saved session is a separate
// snapshot. Reloading the current tab can reattach it without creating a new
// live queue in a newly opened tab.
export function sessions(state) {
  let pending = null
  const tokenKey = 'queuevid.tab:' + new URL('.', document.baseURI).pathname
  let token
  try {
    token = sessionStorage.getItem(tokenKey) || crypto.randomUUID()
    sessionStorage.setItem(tokenKey, token)
  } catch { /* Without tab storage a reload offers manual resume. */ }

  function restore(items, saved) {
    const legacy = !Object.hasOwn(saved, 'savedSession')
    Object.assign(state, saved)
    for (const item of items) {
      // Old releases exposed every file in both views.
      item.inLibrary ??= legacy
      item.inReview ??= legacy
    }
    const snapshot = legacy
      ? {queue:state.queue, index:state.index, stopped:state.stopped, repeat:state.repeat}
      : saved.savedSession
    delete state.savedSession
    reset()
    if (!state.rememberSession || !snapshot?.queue?.length) return
    const known = new Set(items.map(item => item.id))
    pending = {...snapshot, queue:snapshot.queue.filter(id => known.has(id))}
    if (!pending.queue.length) return forget()
    pending.index = Math.max(0, Math.min(pending.index || 0, pending.queue.length - 1))
    if (legacy || (token && pending.owner === token)) resume()
  }

  function reset() {
    state.queue = []
    state.index = -1
    state.repeat = 0
    state.stopped = true
    forget()
  }
  function forget() { pending = null }
  function count() {
    return state.rememberSession && !state.queue.length ? pending?.queue.length || 0 : 0
  }
  function resume() {
    if (!count()) return false
    const {queue, index, stopped, repeat} = pending
    Object.assign(state, {queue, index, stopped, repeat: repeat || 0})
    forget()
    return true
  }
  function exclude(ids) {
    if (!pending) return
    const before = pending.queue.slice(0,pending.index).filter(id => !ids.has(id)).length
    pending.queue = pending.queue.filter(id => !ids.has(id))
    pending.index = Math.min(before, pending.queue.length - 1)
    if (!pending.queue.length) forget()
  }
  function snapshot(items) {
    if (state.queue.length || !state.rememberSession) forget()
    const {queue, index, repeat, stopped, ...settings} = state
    const savedSession = !state.rememberSession ? null : queue.length
      ? {queue: [...queue], index, repeat, stopped, owner:token}
      : pending
    const kept = new Set(savedSession?.queue)
    for(const library of state.libraryShelf || []) for(const id of library.ids) kept.add(id)
    for (const list of state.playlists) for (const id of list.ids) kept.add(id)
    return {
      items: items.filter(item => item.inReview || item.inLibrary || kept.has(item.id)),
      session: {...settings, queue:[], index:-1, repeat:0, stopped:true, savedSession},
    }
  }
  return {includes: ids => pending?.queue.some(id => ids.has(id)), restore, count, resume, reset, forget, exclude, snapshot}
}
