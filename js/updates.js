import {version} from './version.js'
import {checkWebUpdate,applyWebUpdate} from './web-update.js'

const desktop = location.protocol === 'queuevid:'
const folder = location.protocol === 'file:'
const local = /^127(?:\.\d{1,3}){3}$/.test(location.hostname) || ['localhost','[::1]'].includes(location.hostname)
const view = new EventTarget()
let pending, busy = false, status = '', phase = 'check'
const changed = () => view.dispatchEvent(new Event('change'))

export function updatePanel() {
  return '<section class="releaseBox" aria-label="Application updates">' +
    '<div><strong>Queuevid</strong><span id="releaseVersion">v'+version+'</span></div>' +
    '<p id="offlineStatus">Checking offline availability…</p>' +
    '<p role="status" id="updateStatus"></p><div class="updateActions">' +
    '<button class="secondary" id="checkUpdates">Check for updates</button>' +
    '<button class="primary" id="applyUpdate" hidden></button></div></section>'
}
export function bindUpdates(box, commit) {
  const section=box.querySelector('.releaseBox')
  const check=section.querySelector('#checkUpdates')
  const apply=section.querySelector('#applyUpdate')
  const info=section.querySelector('#updateStatus')
  if (/^#qv-player-[0-9a-f]{32}$/.test(location.hash) || window.queuevidFileChild) {
    check.hidden = true
    info.textContent = 'Check for updates in the original Queuevid window.'
    return
  }
  if (folder) {
    check.hidden = true
    info.textContent='Open the installed app or the GitHub Pages site to update. Extracted folders are updated by replacing the files.'
    return
  }
  const channel = desktop ? 'GitHub Releases' : local ? 'the local server' : 'the published site'
  const hint = local ? 'Debian uses Git. Sync the repository, restart the local server, then check for changes here.' : ''
  function reflect() {
    if (!section.isConnected) return
    check.disabled = apply.disabled = busy
    check.textContent=local ? 'Check local files' : 'Check for updates'
    apply.hidden = !pending || phase==='check'
    apply.textContent = phase==='reload' ? 'Restart Queuevid' : desktop ? 'Update and restart' : 'Download update'
    info.textContent=status || hint
    info.hidden=!info.textContent
  }
  async function perform(action) {
    if (busy) return
    busy=true
    try { await action() }
    catch (error) {
      status=error.message || 'The update could not be completed. Your existing player is still available.'
    } finally { busy=false; changed() }
  }
  check.onclick=()=>perform(async()=>{
    phase='check'
    pending=null
    status='Checking '+channel+'…'
    changed()
    if (desktop && !window.queuevidUpdates) throw Error('The desktop updater is unavailable. Reopen the complete Windows application.')
    const release=desktop ? await window.queuevidUpdates.check() : await checkWebUpdate(version)
    if (!release.available) {
      status='Up to date · v'+version+(local ? ' · Synced with the local server' : '')
      return
    }
    pending=release
    phase=release.ready && !desktop ? 'reload' : 'apply'
    const source = desktop ? (release.kind==='portable' ? 'portable Windows app' : 'Windows installer') : 'web player'
    status='v'+release.version+' · '+source+(phase==='reload' ? ' is ready. Restart when playback is finished.' : desktop
      ? ' is available. Updating will close and reopen Queuevid.' : ' is available. You can keep playing while it downloads.')
  })
  apply.onclick=()=>perform(async()=>{
    if (!pending) return
    if (phase==='reload') {
      await commit()
      location.reload()
      return
    }
    status='Downloading and verifying v'+pending.version+'…'
    changed()
    if (desktop) {
      const stop=window.queuevidUpdates.onProgress(percent=>{
        status = percent>=100 ? 'Checking the Windows download…' : 'Downloading v'+pending.version+' · '+percent+'%'
        changed()
      })
      try {
        commit()
        await window.queuevidUpdates.install(pending.version)
        status='Restarting Queuevid…'
      } finally { if (typeof stop==='function') stop() }
    } else {
      pending=await applyWebUpdate()
      phase='reload'
      status='v'+pending.version+' is ready. Restart when playback is finished.'
    }
  })
  view.addEventListener('change', reflect)
  const observer=new MutationObserver(()=>{
    if (!section.isConnected || !box.open) {
      view.removeEventListener('change', reflect)
      observer.disconnect()
    }
  })
  observer.observe(box,{childList:true,attributes:true,attributeFilter:['open']})
  reflect()
}
