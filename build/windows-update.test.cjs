const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const {createHash} = require('node:crypto')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const {EventEmitter} = require('node:events')
const script = '../desktop/updates.cjs'
const u = require(script)
const body = Buffer.from('MZ fake package, never executed')
const digest = 'sha256:' + createHash('sha256').update(body).digest('hex')
const version = '2026.12.21.1', newerVersion = '2027.01.01.1'
const assetName = (version,kind) => 'Queuevid-' + kind + '-' + version + '-x64.exe'
const baseURL='https://github.com/themaptable-prog/Queuevid/releases/download/'
function release(version='2027.01.01.1') {
  const tag_name = 'v' + version
  return {tag_name,draft:false,prerelease:false,published_at:'2027-01-01',
    assets:['Setup','Portable'].map(kind=>{
      const name = assetName(version,kind)
      return {name,digest,size:body.length,browser_download_url:baseURL+tag_name+'/'+name,state:'uploaded'}
    })}
}
test('calendar ordering handles month.day and daily reset correctly',()=>{
  assert.ok(u.newer('2027.02.01.1','2027.01.31.9'))
  assert.ok(u.newer('2027.02.03.10','2027.02.03.9'))
  assert.ok(u.newer('2028.02.29.1','2028.02.28.1'))
  for(const bad of ['2027.02.29.1','2026.12.21.1','2027.01.32.1','2027.04.31.1','2026.01.01.0','2027.1.1.1','1.5.0','2027.01.01.1/../test']) assert.equal(u.newer(bad,version),false,bad)
})
test('accepts only latest stable release with exact names, URL and digest',()=>{
  assert.equal(u.selectRelease([],version,'setup'),null)
  assert.equal(u.selectRelease([release('1.5.0'),release(version),{...release(),draft:true},{...release(),prerelease:true}],version,'setup'),null)
  for(const [kind,label] of [['setup','Setup'],['portable','Portable']]){
    const chosen = u.selectRelease([release('2026.12.22.1'),release(),release('2026.12.31.5')],version,kind)
    assert.equal(chosen.name,assetName(newerVersion,label))
  }
  for (const changes of [{state:'pending'},{name:'malicious.exe'},{digest:null},{size:0},{size:2**31},{browser_download_url:'https://example.org/payload.exe'}]) {
    const r=release();Object.assign(r.assets[0],changes)
    assert.throws(()=>u.selectRelease([r],version,'setup'),/publish|package/)
  }
})
test('network errors are clear',async ()=>{
  await assert.rejects(u.releases(async()=>{throw Error('offline')}),/Offline/)
  await assert.rejects(u.releases(async()=>new Response(null,{status:403})),/limited/)
  const result=await u.releases(async url=>{assert.match(url,/^https:\/\/api.github.com\/repos\/themaptable-prog\/Queuevid\/releases/);return Response.json([release()])})
  assert.equal(result[0].tag_name,'v'+newerVersion)
})
test('verified streaming download and failed, redirected, altered or oversized packages',async t=>{
  const d=await fs.mkdtemp(path.join(os.tmpdir(),'qvu-'))
  t.after(()=>fs.rm(d,{recursive:true,force:true}))
  const selected=u.selectRelease([release()],version,'portable')
  let counter=0
  const file=()=>path.join(d,String(++counter))
  for(const url of ['https://example.org/','http://release-assets.githubusercontent.com/path','https://release-assets.githubusercontent.com.evil.local','https://x@objects.githubusercontent.com/path']) {
    await assert.rejects(u.download(selected,file(),()=>{},async()=>Response.redirect(url)),/location/)
  }
  for(const invalid of [Buffer.alloc(body.length+1),Buffer.alloc(body.length-1),Buffer.alloc(body.length)]) {
    await assert.rejects(u.download(selected,file(),()=>{},async()=>new Response(invalid)),/size|verification/)
  }
  const progress=[],out=file()
  await u.download(selected,out,value=>progress.push(value),async url=>{
    if(url===selected.url) return Response.redirect('https://release-assets.githubusercontent.com/file')
    return new Response(body)
  })
  assert.deepEqual(await fs.readFile(out),body)
  assert.equal(progress.at(-1),100)
})
test('preload denies untrusted triggers, progress callback carries no raw IPC',async()=>{
  const calls=[],ipc=new EventEmitter()
  ipc.invoke=async(...args)=>{calls.push(args);return {available:false}}
  let api
  const context={process:{platform:'win32',isMainFrame:true},window:{location:{href:'queuevid://player/'},addEventListener(){}},navigator:{userActivation:{isActive:false}},require:()=>({ipcRenderer:ipc,contextBridge:{exposeInMainWorld:(name,obj)=>{assert.equal(name,'queuevidUpdates');api=obj}}})}
  vm.runInNewContext(await fs.readFile(path.resolve(__dirname,'../desktop/preload.cjs'),'utf8'),context)
  assert.throws(()=>api.install(newerVersion),/confirm/)
  await api.check()
  context.navigator.userActivation.isActive=true
  await api.install(newerVersion)
  assert.deepEqual(calls,[['queuevid:update-check'],['queuevid:update-install',newerVersion]])
  let progress
  const off=api.onProgress((...args)=>{progress=args})
  ipc.emit('queuevid:update-progress',{secret:true},30);off()
  ipc.emit('queuevid:update-progress',{secret:true},50)
  assert.deepEqual(progress,[30])
})
test('main process restricts origin, version and handoff, no restart before verification',async t=>{
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'qv-main-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  let quit=false, corrupt=false
  const launched=[]
  const childProcess={spawn(exe,args,opts){
    assert.match(exe,/powershell.exe$/)
    assert.equal(opts.env.QV_UPDATE_HASH,digest.slice(7))
    assert.match(args[args.length-1],/Verify-QueuevidPackage/)
    launched.push(opts.env.QV_UPDATE_FILE)
    require('node:fs').writeFileSync(opts.env.QV_UPDATE_READY,'ready')
    return {exitCode:null,unref(){},once(){}}
  }}
  const context={require:mod=>mod==='node:child_process'?childProcess:mod==='./package.json'?{queuevidVersion:version}:require(mod),
    __dirname:path.dirname(require.resolve(script)),module:{exports:{}},setTimeout,clearTimeout,URL,Buffer,AbortController,AbortSignal,
    process:{platform:'win32',pid:32,argv:[],env:{SystemRoot:'C:/Windows'}},
    fetch:async url=>url.includes('api.github.com')?Response.json([release()]):new Response(corrupt?Buffer.alloc(body.length):body)}
  vm.runInNewContext(await fs.readFile(require.resolve(script),'utf8'),context)
  const handlers={},frame={url:'queuevid://player/'}
  const view={send(){},isDestroyed:()=>false,mainFrame:frame,ipc:{handle:(name,cb)=>{handlers[name]=cb}}}
  context.module.exports.attachUpdates({webContents:view},{quit:()=>{quit=true},getPath:()=>dir},frame.url)
  const call=(action,...args)=>handlers['queuevid:update-'+action]({senderFrame:frame},...args)
  assert.ok((await handlers['queuevid:update-check']({senderFrame:{url:frame.url}})).error)
  assert.ok((await call('install',newerVersion)).error)
  assert.equal((await call('check')).version,newerVersion)
  assert.ok((await call('install',version)).error)
  corrupt=true
  assert.match((await call('install',newerVersion)).error,/verification/)
  assert.equal(launched.length,0)
  assert.equal(quit,false)
  corrupt=false
  assert.equal((await call('install',newerVersion)).restarting,true)
  assert.equal(launched.length,1)
  assert.deepEqual(await fs.readFile(launched[0]),body)
  await new Promise(resolve=>setTimeout(resolve,500))
  assert.equal(quit,true)
})
