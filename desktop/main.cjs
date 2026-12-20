const { app, BrowserWindow, dialog, protocol, session, Menu } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

const site = path.join(__dirname, 'web')
const home = 'queuevid://player/'
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css',
  '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webm': 'video/webm', '.txt': 'text/plain'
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

let player
async function start() {
  app.setAppUserModelId('Queuevid.Player')
  protocol.handle('queuevid', respond)
  session.defaultSession.setPermissionRequestHandler((_web, _permission, answer) => answer(false))
  Menu.setApplicationMenu(null)
  player = new BrowserWindow({
    width: 1366, height: 890, minWidth: 700, minHeight: 510, title: 'Queuevid',
    backgroundColor: '#0d0e11', icon: path.join(site, 'assets', 'icon-512.png'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  })
  player.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  player.webContents.on('will-navigate', (event, url) => {
    if (url !== home) event.preventDefault()
  })
  await player.loadURL(home)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (player?.isMinimized()) player.restore()
    player?.focus()
  })
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Queuevid could not open', error.message)
    app.quit()
  })
  app.on('window-all-closed', () => app.quit())
}
