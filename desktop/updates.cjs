// The renderer can request a release check and confirm one exact result.
// It cannot supply a repository, URL, filename, checksum, command or path.
const fs = require('node:fs/promises')
const { createWriteStream } = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')

const repository = 'themaptable-prog/Queuevid'
const metadataURL = 'https://api.github.com/repos/' + repository + '/releases?per_page=30'
const storageHosts = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com'])
const headers = { 'User-Agent': 'Queuevid-Desktop-Updater', 'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity' }
const maxBytes = 512 * 1024 * 1024
class Notice extends Error {}

// Public release format is year.month.day.sequence. Never compare it as
// SemVer or as text, especially across the end of a month.
function components(version) {
  const match = /^(\d{4})\.(\d{2})\.(\d{2})\.([1-9]\d{0,4})$/.exec(version)
  if (!match) return null
  let [,year,month,day,sequence] = match.map(Number)
  if (year===2026 && month===21 && day===12) [month,day]=[day,month]
  const date = new Date(Date.UTC(year,month-1,day))
  if (year < 2026 || sequence > 65535 || date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month-1 || date.getUTCDate() !== day) return null
  return [year,month,day,sequence]
}
function newer(left,right) {
  const a = components(left), b = components(right)
  if (!a || !b) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
function selectRelease(releases, current, kind) {
  if (!Array.isArray(releases) || !components(current) || !['setup','portable'].includes(kind))
    throw new Notice('Could not read the Queuevid release information.')
  let latest = current, release
  for (const entry of releases) {
    if (entry?.draft !== false || entry?.prerelease !== false || !entry?.published_at ||
        typeof entry.tag_name !== 'string' || !entry.tag_name.startsWith('v')) continue
    const version = entry.tag_name.slice(1)
    if (newer(version,latest)) {
      latest = version
      release = entry
    }
  }
  if (!release) return null
  const name = 'Queuevid-' + (kind === 'setup' ? 'Setup' : 'Portable') + '-' + latest + '-x64.exe'
  const url = 'https://github.com/' + repository + '/releases/download/v' + latest + '/' + name
  const asset = release.assets?.find(a => a.name === name && a.state === 'uploaded')
  if (!asset) throw new Notice('The new Windows package has not finished publishing. Check again later.')
  if (asset.browser_download_url !== url || !Number.isSafeInteger(asset.size) ||
      asset.size < 2 || asset.size > maxBytes || !/^sha256:[a-f\d]{64}$/i.test(asset.digest))
    throw new Notice('The release is missing verified Windows package information. Queuevid will keep this version.')
  return {version: latest, kind, url, name, size: asset.size, digest: asset.digest.slice(7).toLowerCase()}
}

async function releases(fetcher = fetch) {
  try {
    const response = await fetcher(metadataURL, {redirect:'error',signal:AbortSignal.timeout(18000),
      headers:{...headers,Accept:'application/vnd.github+json'}})
    if ([403,429].includes(response.status))
      throw new Notice('GitHub temporarily limited release checks. Try again later.')
    if (!response.ok) throw new Error()
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > 4*1024*1024) throw new Error()
      chunks.push(chunk)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    if (error instanceof Notice) throw error
    throw new Notice('Cannot reach GitHub Releases. Check your connection and try again. Offline playback still works.')
  }
}

async function download(release, file, progress, fetcher = fetch) {
  let url = release.url
  const abort = new AbortController()
  let timeout
  const guard = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => abort.abort(),45000)
  }
  try {
    guard()
    let response
    for (let i=0; i<4; i++) {
      response = await fetcher(url,{headers,redirect:'manual',signal:abort.signal})
      if (![301,302,303,307,308].includes(response.status)) break
      await response.body?.cancel()
      const next = new URL(response.headers.get('location'),url)
      if (next.protocol !== 'https:' || !storageHosts.has(next.hostname) ||
          next.username || next.password || next.port)
        throw new Notice('GitHub returned an unexpected download location. Update cancelled.')
      url = next.href
    }
    if (response.status !== 200 || !response.body) throw new Error('download')
    const hash = createHash('sha256')
    let received = 0, last = -1
    async function* verify() {
      for await (const chunk of response.body) {
        guard()
        received += chunk.length
        if (received > release.size) throw new Notice('The package size was unexpected. Update cancelled.')
        hash.update(chunk)
        const percent = Math.min(99,Math.floor(100 * received / release.size))
        if (percent !== last) progress(last = percent)
        yield chunk
      }
    }
    await pipeline(verify(),createWriteStream(file,{flags:'wx', mode:0o600}))
    if (received !== release.size || hash.digest('hex') !== release.digest)
      throw new Notice('The Windows download failed verification. Your current app is unchanged.')
    progress(100)
  } catch (error) {
    abort.abort()
    if (error instanceof Notice) throw error
    if (error.code === 'ENOSPC') throw new Notice('Free some disk space and try updating again.')
    throw new Notice('The Windows download was interrupted. Check your connection and try again.')
  } finally { clearTimeout(timeout) }
}

function edition() {
  const read = prefix => process.argv.find(a => a.startsWith(prefix))?.slice(prefix.length)
  const target = read('--queuevid-portable=')
  const launcher = read('--queuevid-launcher-pid=')
  if (target === undefined && launcher === undefined) return {kind:'setup'}
  if (!target || !path.win32.isAbsolute(target) || path.win32.extname(target).toLowerCase() !== '.exe' ||
      !/^[1-9]\d{0,9}$/.test(launcher)) throw new Notice('Start Queuevid from its portable EXE to update it.')
  return {kind:'portable',target,launcher}
}

// Read the fixed helper shipped with this app. Pass changing values as
// environment variables only. No renderer-supplied commands are accepted.
async function handoff(dir, file, edition, release, current) {
  const script = await fs.readFile(path.join(__dirname,'finish-update.ps1'),'utf8')
  const ready = path.join(dir,'ready')
  const powershell = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const environment = { ...process.env, QV_UPDATE_FILE:file, QV_UPDATE_HASH:release.digest,
    QV_UPDATE_TARGET:edition.target || '', QV_UPDATE_PARENT:String(process.pid),
    QV_UPDATE_LAUNCHER:edition.launcher || '', QV_UPDATE_READY:ready, QV_UPDATE_CURRENT:current }
  const child = spawn(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {cwd:dir,env:environment,windowsHide:true,detached:true,stdio:'ignore'})
  let failed = false
  child.once('error',()=>{failed=true})
  try {
    for (let i=0;i<200;i++) {
      if (failed || child.exitCode !== null) break
      try {
        if ((await fs.readFile(ready,'utf8')) === 'ready') {
          child.unref()
          return
        }
      } catch {}
      await delay(100)
    }
  } catch {}
  child.kill()
  throw new Notice('Windows could not prepare this update. Check PowerShell availability and folder permissions.')
}

function attachUpdates(window, app, home) {
  const view = window.webContents
  const current = require('./package.json').queuevidVersion
  let busy = false, candidate
  function register(action, handler) {
    view.ipc.handle('queuevid:update-' + action, async (event,...args) => {
      if (event.senderFrame !== view.mainFrame || event.senderFrame.url !== home || process.platform !== 'win32')
        return {error:'Windows updates are available only in the Queuevid desktop app.'}
      if (busy) return {error:'An update is already in progress.'}
      busy = true
      try { return await handler(...args) }
      catch (error) {
        return {error:error instanceof Notice ? error.message :
          'Windows could not prepare this update. Check disk space and folder access.'}
      } finally { busy = false }
    })
  }
  register('check',async () => {
    candidate = null
    const {kind} = edition()
    candidate = selectRelease(await releases(),current,kind)
    return {available:!!candidate,version:candidate?.version || current,kind,size:candidate?.size || 0}
  })
  register('install',async version => {
    const info = edition(), release = candidate
    if (!release || release.version !== version || release.kind !== info.kind || !newer(version,current))
      throw new Notice('Check for updates again before installing.')
    const base = info.target ? path.dirname(info.target) : app.getPath('temp')
    const dir = await fs.mkdtemp(path.join(base,'.Queuevid-update-'))
    const file = path.join(dir,release.name + '.part')
    try {
      await download(release,file,percent => {
        if (!view.isDestroyed()) view.send('queuevid:update-progress',percent)
      })
      if (view.isDestroyed()) throw new Error('closed')
      const exe = path.join(dir,release.name)
      await fs.rename(file,exe)
      await handoff(dir,exe,info,release,current)
    } catch (error) {
      await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
      throw error
    }
    candidate = null
    setTimeout(()=>app.quit(),450)
    return {restarting:true}
  })
}

module.exports = {attachUpdates, components, newer, selectRelease, releases, download, edition}
