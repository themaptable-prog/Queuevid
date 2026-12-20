// Isolated preload. No Node or IPC functions are exposed to the page.
const { ipcRenderer, contextBridge } = require('electron')

window.addEventListener('DOMContentLoaded', () => {
  const media = document.getElementById('video')
  if (!media || !process.isMainFrame) return
  const root = document.documentElement
  let holding = false

  function update() {
    const enabled = root.dataset.backgroundPlayback === 'true'
    if (!enabled && root.dataset.nativeHidden === 'true' && !media.paused) media.pause()
    const running = enabled && (root.dataset.softwarePlaying === 'true' || (!media.paused && !media.ended && !media.error))
    if (running === holding) return
    holding = running
    ipcRenderer.send('queuevid:background-playback', running)
  }
  for (const type of ['play', 'playing', 'pause', 'ended', 'error', 'emptied', 'abort']) {
    media.addEventListener(type, update)
  }
  new MutationObserver(update).observe(root, { attributeFilter: ['data-background-playback', 'data-software-playing'] })
  ipcRenderer.on('queuevid:native-hidden', (_, hidden) => {
    root.dataset.nativeHidden = String(hidden)
    document.dispatchEvent(new Event('queuevid-visibilitychange'))
    update()
  })
  update()
}, { once: true })

// Only the original window can start an update. Extra players only need the
// isolated playback observer above.
if (process.isMainFrame && process.platform === 'win32' && window.location.href === 'queuevid://player/') {
  async function invoke(action,...args) {
    const reply = await ipcRenderer.invoke('queuevid:update-' + action,...args)
    if (reply?.error) throw new Error(reply.error)
    return reply
  }
  contextBridge.exposeInMainWorld('queuevidUpdates',{
    check: () => invoke('check'),
    install: version => {
      if (!navigator.userActivation.isActive || typeof version !== 'string')
        throw new Error('Use the Update and restart button to confirm this update.')
      return invoke('install',version)
    },
    onProgress(callback) {
      if (typeof callback !== 'function') throw new TypeError('Expected a progress callback.')
      const listener = (_event,percent) => callback(percent)
      ipcRenderer.on('queuevid:update-progress',listener)
      return () => ipcRenderer.removeListener('queuevid:update-progress',listener)
    }
  })
}
