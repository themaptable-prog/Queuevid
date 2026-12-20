import {test} from 'node:test'
import assert from 'node:assert/strict'
globalThis.location = new URL('https://example.org/Queuevid/')
const {captureDrop, readDropEntries} = await import('../js/drop.js')

const file = name => ({name,type:''})
const entry = name => ({kind:'file',getFile:async () => file(name)})
const directory = (name,children) => ({kind:'directory',name,values:async function*(){yield* children}})
test('all drag handles are captured synchronously before the first read', async () => {
  let reads = 0
  const folder = directory('Field trip',[entry('clip 12.mp4'),entry('clip 2.mp4'),
    directory('Day 2',[entry('sound.wav'),entry('notes.txt')])])
  const roots = captureDrop({items:[folder,entry('append.wmv')].map(handle => ({
    kind:'file',getAsFileSystemHandle(){reads++;return Promise.resolve(handle)}
  }))})
  assert.equal(reads,2)
  const {entries,skipped} = await readDropEntries(roots)
  assert.equal(skipped,0)
  assert.deepEqual(entries.map(e => [e.folder,e.file.name]),[
    ['Field trip','clip 2.mp4'],['Field trip','clip 12.mp4'],
    ['Field trip/Day 2','sound.wav'],['','append.wmv'],
  ])
})
test('legacy readers process every directory batch, including entries over 100',async () => {
  const children = Array.from({length:129},(_,i)=>({file:ok => ok(file(i+'.webm'))}))
  const entry = {isDirectory:true,name:'Film',createReader(){
    return {readEntries:resolve => resolve(children.splice(0,100))}
  }}
  const roots = captureDrop({items:[{kind:'file',webkitGetAsEntry:()=>entry}]})
  const {entries} = await readDropEntries(roots)
  assert.equal(entries.length,129)
  assert.equal(entries[128].file.name,'128.webm')
})
test('inaccessible siblings do not prevent importing readable media',async () => {
  const unavailable = {kind:'file',getFile:async()=>{ throw Error('offline') }}
  const items = [{kind:'file',getAsFileSystemHandle:()=>directory('USB',[unavailable,entry('good.mkv')])}]
  const {entries,skipped} = await readDropEntries(captureDrop({items}))
  assert.equal(skipped,1)
  assert.equal(entries.length,1)
  assert.equal(entries[0].folder,'USB')
})
test('a files-only drop preserves relative folders',async () => {
  const {entries} = await readDropEntries(captureDrop({files:[
    {...file('voice.flac'),webkitRelativePath:'Local/Audio/voice.flac'}, file('picture.jpg')
  ]}))
  assert.equal(entries.length,1)
  assert.equal(entries[0].folder,'Local/Audio')
})
