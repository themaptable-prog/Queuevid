import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sessions} from '../js/session.js'

globalThis.document = {baseURI:'https://example.test/Queuevid/'}
function tab(owner, saved) {
  const state = {queue:[],index:-1,playlists:[],rememberSession:true}
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem(){return owner}, setItem(){}
  }})
  const session = sessions(state)
  if (saved) session.restore(saved.items,saved.session)
  return {state,session}
}
const media = () => ['one','two','three','four'].map(id => ({id, notes:[]}))
test('first upgrade retains both membership lists, queue order and review data', () => {
  const items = media()
  items[1].notes.push('take 2')
  const {state,session} = tab('old', {items,session:{queue:['two','one'],index:1,repeat:2}})
  assert.deepEqual(state.queue,['two','one'])
  assert.equal(state.index,1)
  assert.ok(items.every(item => item.inReview && item.inLibrary))
  assert.deepEqual(session.snapshot(items).items[1].notes,['take 2'])
})
test('reload reattaches, new tab starts empty and resume can exclude a shared file', () => {
  const {state,session} = tab('A')
  state.queue = ['one','two','one','three']
  state.index = 3
  const data = session.snapshot(media())
  assert.deepEqual(data.session.queue,[])
  assert.deepEqual(tab('A',data).state.queue,state.queue)
  const fresh = tab('B',data)
  assert.deepEqual(fresh.state.queue,[])
  assert.equal(fresh.session.count(),4)
  fresh.session.exclude(new Set(['one']))
  assert.equal(fresh.session.count(),2)
  assert.ok(fresh.session.resume())
  assert.deepEqual(fresh.state.queue,['two','three'])
  assert.equal(fresh.state.index,1)
  fresh.session.reset()
  assert.deepEqual(fresh.session.snapshot(data.items).items,[])
  assert.equal(fresh.session.snapshot(data.items).session.savedSession,null)
})
test('remember off keeps the live queue and preferences, but persists only explicitly kept items', () => {
  const {state,session} = tab('A')
  const items = media()
  state.queue = ['one','two']
  state.rememberSession = false
  state.tabOrder = ['lists','library','review','queue']
  state.playlists = [{ids:['three']}]
  items[1].inReview = true
  items[3].inLibrary = true
  const data = session.snapshot(items)
  assert.equal(data.session.savedSession,null)
  assert.deepEqual(data.items.map(item => item.id),['two','three','four'])
  assert.deepEqual(data.session.tabOrder,state.tabOrder)
  assert.deepEqual(state.queue,['one','two'])
  assert.deepEqual(tab('A',data).state.queue,[])
})
test('a replacement queue supersedes any pending session, even when cleared later', () => {
  const {state,session} = tab('A')
  state.queue = ['one']
  const data = session.snapshot(media())
  const next = tab('B',data)
  next.state.queue = ['three']
  assert.deepEqual(next.session.snapshot(media()).session.savedSession.queue,['three'])
  next.state.queue = []
  assert.equal(next.session.snapshot(media()).session.savedSession,null)
})
