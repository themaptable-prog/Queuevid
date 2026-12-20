const { app, BrowserWindow, dialog, protocol, session, Menu, powerMonitor, powerSaveBlocker } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

const site = path.join(__dirname, 'web')
const home = 'queuevid://player/'
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css',
  '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.txt': 'text/plain'
}
protocol.registerSchemesAsPrivileged([{
  scheme: 'queuevid', privileges: { standard: true, secure: true, supportFetchAPI: true,
    corsEnabled: true, stream: true, codeCache: true }
}])

async function respond(request) {
  const url = new URL(request.url)
  if (url.host !== 'player' || request.method !== 'GET') return new Response(null, {status: 403})
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
  if (!/^(?:assets\/|js\/|codecs\/)?[A-Za-z0-9_.-]+$/.test(name)) {
    return new Response(null, {status: 404})
  }
  const contentType = types[path.extname(name)]
  if (!contentType) return new Response(null, {status: 404})
  try {
    const data = await fs.readFile(path.join(site, name))
    return new Response(data, {headers: {
      'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'"
    }})
  } catch {
    return new Response(null, {status: 404})
  }
}

// Each player owns its own suspension blocker. Pausing or closing one window
// must not interrupt the others.
function manageBackgroundPlayback(window, page) {
  const view = window.webContents
  let blocker = null
  let locked = false
  function release() {
    if (blocker === null) return
    powerSaveBlocker.stop(blocker)
    blocker = null
    if (!view.isDestroyed()) view.setBackgroundThrottling(true)
  }
  view.ipc.on('queuevid:background-playback', (event, keepPlaying) => {
    if (event.senderFrame !== view.mainFrame || event.senderFrame?.url !== page) return
    if (keepPlaying === false) return release()
    if (keepPlaying === true && blocker === null) {
      blocker = powerSaveBlocker.start('prevent-app-suspension')
      view.setBackgroundThrottling(false)
    }
  })
  view.on('did-start-loading', release)
  view.on('render-process-gone', release)
  view.once('destroyed', release)

  // With background throttling off, Electron reports the page as visible.
  // Send real window state so previews can still pause behind the lock screen.
  function sendVisibility() {
    if (window.isDestroyed() || view.isDestroyed()) return
    view.send('queuevid:native-hidden', locked || !window.isVisible() || window.isMinimized())
  }
  const lock = () => { locked = true; sendVisibility() }
  const unlock = () => { locked = false; sendVisibility() }
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('unlock-screen', unlock)
  for (const type of ['hide', 'show', 'minimize', 'restore']) window.on(type, sendVisibility)
  view.on('did-finish-load', sendVisibility)
  window.once('closed', () => {
    powerMonitor.removeListener('lock-screen', lock)
    powerMonitor.removeListener('unlock-screen', unlock)
    release()
  })
}

function playerOptions() {
  return {
    minWidth: 340, minHeight: 220, resizable: true, title: 'Queuevid',
    backgroundColor: '#0d0e11', icon: path.join(site, 'assets', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, webviewTag: false
    }
  }
}

const childURL = /^queuevid:\/\/player\/#qv-(?:player|tabs)-[a-f0-9]{32}$/

function configurePlayer(window, page) {
  const view = window.webContents
  manageBackgroundPlayback(window, page)
  view.setWindowOpenHandler(({url, postBody}) => {
    if (view.getURL() !== page || postBody || !childURL.test(url)) return {action: 'deny'}
    return {
      action: 'allow',
      outlivesOpener: true,
      overrideBrowserWindowOptions: playerOptions()
    }
  })
  view.on('did-create-window', (child, {url}) => {
    if (!childURL.test(url)) return child.destroy()
    configurePlayer(child, url)
  })
  view.on('will-navigate', (event, url) => {
    if ((event.url ?? url) !== page) event.preventDefault()
  })
}

async function start() {
  app.setAppUserModelId('Queuevid.Player')
  protocol.handle('queuevid', respond)
  session.defaultSession.setPermissionRequestHandler((_web, _permission, answer) => answer(false))
  Menu.setApplicationMenu(null)
  const player = new BrowserWindow({width: 880, height: 535, ...playerOptions()})
  configurePlayer(player, home)
  if (process.platform === 'win32') require('./updates.cjs').attachUpdates(player, app, home)
  await player.loadURL(home)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const player = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
    if (player?.isMinimized()) player.restore()
    player?.focus()
  })
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Queuevid could not open', error.message)
    app.quit()
  })
  app.on('window-all-closed', () => app.quit())
}
