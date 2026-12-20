// The release channel is the site that installed this app. A Debian server
// therefore always reads the Git working tree, including when offline.
const webOrigin = /^https?:$/.test(location.protocol)
const webRoot = new URL('./', location.href)
const workerURL = new URL('sw.js', webRoot)
const service = webOrigin && navigator.serviceWorker
const pending = 'The complete update is not ready yet. Check again after the site finishes publishing.'
const offline = 'Reconnect to check for updates. You can keep using Queuevid offline.'

function identify(worker) {
  if (!worker) return Promise.resolve(null)
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(null), 4000)
    function finish(result) {
      clearTimeout(timer)
      channel.port1.close()
      resolve(result)
    }
    channel.port1.onmessage = event => finish(event.data)
    try {
      worker.postMessage('queuevid-version', [channel.port2])
    } catch { finish(null) }
  })
}

// Capture the worker that loaded this window before Chrome's automatic update
// check can take over. Playback in open windows is never reloaded by a worker.
const openedWith = service?.controller ? identify(service.controller) : null

async function published() {
  if (!service) throw Error('Open the installed player over HTTPS or localhost to check for updates.')
  const url = new URL(workerURL)
  url.searchParams.set('check', Date.now())
  let response
  try {
    response = await fetch(url, {
      cache:'no-store', mode:'same-origin', redirect:'error',
      signal:AbortSignal.timeout(20000)
    })
  } catch {
    throw Error(navigator.onLine ? 'Could not reach the Queuevid update site. Check your connection and try again.' : offline)
  }
  if (!response.ok) throw Error(pending)
  const source = await response.text()
  const version = /^const version = '([a-f0-9]{12})'/m.exec(source)?.[1]
  const release = /^const release = "(\d+(?:\.\d+){2,3})"/m.exec(source)?.[1]
  if (!version || !release) throw Error(pending)
  return {version,release}
}

function sameBuild(first, second) {
  return first?.version === second.version && first.release === second.release
}

export async function checkWebUpdate(currentRelease) {
  const target = await published()
  const installed = await identify(service.controller)
  const loaded = await openedWith
  const changed = (currentRelease && String(currentRelease).replace(/^v/,'') !== target.release) ||
    (loaded && !sameBuild(loaded,target))
  const cached = sameBuild(installed,target)
  return {available: !!changed || !cached, version: target.release, ready: cached}
}

function activated(worker) {
  if (!worker) throw Error(pending)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(false),180000)
    function finish(ok) {
      clearTimeout(timer)
      worker.removeEventListener('statechange', check)
      service.removeEventListener('controllerchange', check)
      if (ok) resolve()
      else reject(Error(pending))
    }
    function check() {
      if (worker.state === 'activated' && service.controller === worker) finish(true)
      else if (worker.state === 'redundant') finish(false)
    }
    worker.addEventListener('statechange', check)
    service.addEventListener('controllerchange', check)
    check()
  })
}

async function update() {
  const target = await published()
  let reg = await service.getRegistration(webRoot.href)
  if (reg?.scope === webRoot.href && reg.active?.scriptURL === workerURL.href) {
    if (!reg.installing && !reg.waiting && !sameBuild(await identify(reg.active),target)) {
      try { await reg.update() } catch { throw Error(navigator.onLine ? pending : offline) }
    }
  } else {
    reg = await service.register(workerURL.href, {scope:webRoot.href, updateViaCache:'none'})
  }
  const worker = reg.installing || reg.waiting || reg.active
  await activated(worker)
  if (reg.active !== worker || !sameBuild(await identify(worker),target)) throw Error(pending)
  return {available:false, version:target.release, ready:true}
}

let applying
export function applyWebUpdate() {
  // A second click or a reopened Settings dialog should observe the same job.
  return applying ??= update().finally(() => { applying = null })
}
