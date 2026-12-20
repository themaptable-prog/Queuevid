// Isolated preload. No Node or IPC functions are exposed to the page.
const { ipcRenderer } = require('electron')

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
