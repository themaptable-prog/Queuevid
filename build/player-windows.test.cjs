// Exercise the main process and isolated preloads without a packaged runtime.
const test = require('node:test')
const assert = require('node:assert/strict')
const {EventEmitter} = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const desktop = path.resolve(__dirname, '../desktop')
const main = fs.readFileSync(path.join(desktop, 'main.cjs'), 'utf8')
const preload = fs.readFileSync(path.join(desktop, 'preload.cjs'), 'utf8')
const home = 'queuevid://player/'
const playerURL = n => home + '#qv-player-' + n.repeat(32)

async function launch() {
  const open = new Set(), awake = new Set(), updates = []
  const powerMonitor = new EventEmitter()
  let next = 0
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      open.add(this)
      const frame = {}
      const ipc = new EventEmitter()
      this.webContents = Object.assign(new EventEmitter(), {
        ipc, mainFrame:frame, getURL:()=>frame.url, isDestroyed:()=>!open.has(this),
        setWindowOpenHandler(fn){ this.windowOpen = fn },
        setBackgroundThrottling(enabled){ this.throttled = enabled },
        send(key, value){ this.lastMessage = [key,value] },
      })
    }
    loadURL(url){ this.webContents.mainFrame.url = url }
    spawn(url) {
      const reply = this.webContents.windowOpen({url})
      assert.equal(reply.action, 'allow')
      assert.ok(reply.outlivesOpener)
      const child = new BrowserWindow(reply.overrideBrowserWindowOptions)
      this.webContents.emit('did-create-window', child, {url})
      child.loadURL(url)
      return child
    }
    playing(on) {
      const {ipc,mainFrame} = this.webContents
      ipc.emit('queuevid:background-playback',{senderFrame:mainFrame},on)
    }
    static getFocusedWindow() {return null}
    static getAllWindows() {return [...open]}
    isVisible() {return true}
    isMinimized() {return false}
    focus(){ this.focused = true }
    isDestroyed(){ return !open.has(this) }
    destroy(){ open.delete(this); this.webContents.emit('destroyed'); this.emit('closed') }
  }
  const app = Object.assign(new EventEmitter(), {
    requestSingleInstanceLock:()=>true, setAppUserModelId(){}, whenReady:()=>Promise.resolve()
  })
  const electron = {
    app, BrowserWindow, powerMonitor, Menu:{setApplicationMenu(){}},
    powerSaveBlocker:{
      start(){ awake.add(++next); return next },
      stop(id){ assert.ok(awake.delete(id)) }
    },
    protocol:{handle(){},registerSchemesAsPrivileged(){}},
    session:{defaultSession:{setPermissionRequestHandler(){}}}
  }
  vm.runInNewContext(main, {
    process:{platform:'win32'}, __dirname:desktop,
    require(name) {
      if (name === 'electron') return electron
      if (name === './updates.cjs') return {attachUpdates:player=>updates.push(player)}
      return require(name)
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  return {app, root:[...open][0], open, awake, powerMonitor, updates}
}

test('sandboxed, resizable Queuevid players can open other players but cannot navigate elsewhere', async () => {
  const {root, open, updates} = await launch()
  assert.equal(root.options.width, 880)
  assert.equal(root.options.height, 535)
  const child = root.spawn(playerURL('a'))
  root.spawn(playerURL('b'))
  child.spawn(playerURL('3'))
  assert.equal(open.size,4)
  assert.equal(updates.length,1)
  assert.equal(updates[0],root)
  for (const window of open) {
    const {webPreferences, minWidth, minHeight, resizable} = window.options
    assert.ok(resizable && minWidth === 340 && minHeight === 220)
    assert.ok(webPreferences.sandbox && webPreferences.contextIsolation && webPreferences.webSecurity)
    assert.ok(!webPreferences.nodeIntegration && !webPreferences.webviewTag)
    const view = window.webContents
    for (const url of [home,'about:blank','https://example.org/',playerURL('A'),playerURL('b')+'00',
        playerURL('1').slice(0,-1),playerURL('f').replace('player/', 'player/files/')]) {
      assert.equal(view.windowOpen({url}).action,'deny')
      let blocked = false
      view.emit('will-navigate',{url, preventDefault(){blocked = true}})
      assert.equal(blocked, url !== view.getURL())
    }
    assert.equal(view.windowOpen({url:playerURL('a'),postBody:{}}).action,'deny')
  }
})

test('a surviving player can open a replacement tabs window and another player', async () => {
  const {root} = await launch()
  const player = root.spawn(playerURL('a'))
  root.destroy()
  const tabs = player.spawn(playerURL('b').replace('#qv-player-', '#qv-tabs-'))
  const extra = tabs.spawn(playerURL('c'))
  assert.ok(extra && tabs)
  assert.equal(player.webContents.windowOpen({url:playerURL('b').replace('#qv-player-', '#qv-tabs-')+'x'}).action,'deny')
})

test('players independently hold background playback and can outlive their opener', async () => {
  const {app, root, awake, powerMonitor} = await launch()
  const first = root.spawn(playerURL('a'))
  const second = root.spawn(playerURL('b'))
  first.webContents.ipc.emit('queuevid:background-playback', {senderFrame:second.webContents.mainFrame}, true)
  assert.equal(awake.size,0)
  first.playing(true)
  first.playing(true)
  second.playing(true)
  assert.equal(awake.size,2)
  first.playing(false)
  assert.equal(awake.size,1)
  assert.equal(first.webContents.throttled,true)
  assert.equal(second.webContents.throttled,false)
  root.destroy()
  first.destroy()
  app.emit('second-instance')
  assert.ok(second.focused)
  assert.equal(awake.size,1)
  powerMonitor.emit('lock-screen')
  assert.deepEqual(second.webContents.lastMessage,['queuevid:native-hidden',true])
  second.destroy()
  assert.equal(awake.size,0)
  assert.equal(powerMonitor.listenerCount('lock-screen'),0)
})

test('extra players receive playback observers without desktop update controls', () => {
  const ipcRenderer = new EventEmitter(), observed = []
  ipcRenderer.send = (...args) => observed.push(args)
  const document = {getElementById:()=>({addEventListener(){},paused:false}),
    documentElement:{dataset:{backgroundPlayback:'true'}}}
  vm.runInNewContext(preload,{
    process:{platform:'win32',isMainFrame:true},document,
    window:{location:{href:playerURL('a')},addEventListener:(_,fn)=>fn()},
    MutationObserver:class {observe(){}},
    require:()=>({ipcRenderer,contextBridge:{exposeInMainWorld:()=>assert.fail('Unexpected updates API')}})
  })
  assert.deepEqual(observed,[['queuevid:background-playback',true]])
})
