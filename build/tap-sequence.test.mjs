import test from 'node:test'
import assert from 'node:assert/strict'
import { tapSequence } from '../js/tap-sequence.mjs'

function player() {
  const timers = new Map()
  let now = 0, id = 0, toggles = 0, visible = false
  const clock = {
    setTimeout(fn, delay) { timers.set(++id, { at: now + delay, fn }); return id },
    clearTimeout(id) { timers.delete(id) },
  }
  function advance(ms) {
    const end = now + ms
    while (timers.size) {
      const [key, timer] = [...timers].sort((a,b) => a[1].at - b[1].at)[0]
      if (timer.at > end) break
      now = timer.at
      timers.delete(key)
      timer.fn()
    }
    now = end
  }
  const jumps = []
  const settings = { delay:250, chain:1500, interval:750 }
  const seq = tapSequence({ clock, settings: () => settings, toggle: () => toggles++,
    clear: () => { visible = false }, jump: (applied,next) => { visible = true; jumps.push([applied,next]) } })
  function tap(side) { seq.down(side); seq.up() }
  function pair(side) { tap(side); advance(60); tap(side) }
  return { ...seq, tap, pair, advance, jumps, settings, get toggles() { return toggles }, get visible() { return visible } }
}

test('single tap waits for the configured delay and never displays a skip', () => {
  const p = player()
  p.settings.delay = 350
  p.tap(-1); p.advance(349)
  assert.equal(p.toggles, 0)
  assert.equal(p.visible, false)
  p.advance(1)
  assert.equal(p.toggles, 1)
  assert.deepEqual(p.jumps, [])
})

test('pairs advance to 60, switch sides at 5 and expire after the last pair', () => {
  const p = player()
  for (let i = 0; i < 6; i++) p.pair(1)
  assert.deepEqual(p.jumps, [[5,10],[10,15],[15,30],[30,60],[60,60],[60,60]])
  p.pair(-1); p.pair(-1)
  assert.deepEqual(p.jumps.slice(-2), [[-5,-10],[-10,-15]])
  p.advance(1499); assert.equal(p.visible,true)
  p.advance(1); assert.equal(p.visible,false)
  p.pair(-1); assert.deepEqual(p.jumps.at(-1),[-5,-10])
  assert.equal(p.toggles,0)
})

test('holding the second tap latches the selected step until release', () => {
  for (const afterPair of [false,true]) {
    const p = player()
    p.settings.interval = 550
    if (afterPair) p.pair(1)
    const step = afterPair ? [10,15] : [5,10]
    p.tap(1); p.down(1); p.advance(320)
    const count = p.jumps.length
    p.advance(549); assert.equal(p.jumps.length,count)
    p.advance(551); assert.deepEqual(p.jumps.slice(-3),[step,step,step])
    p.up(); p.advance(1000); assert.equal(p.jumps.length,count+2)
    p.pair(1); assert.equal(p.jumps.at(-1)[0],step[1])
    assert.equal(p.toggles,0)
  }
})

test('cancellation discards a pending tap, a pending pair and an active repeat', () => {
  for (const stage of ['single','pair','hold']) {
    const p = player()
    p.tap(1)
    if (stage !== 'single') p.down(1)
    if (stage === 'hold') p.advance(350)
    const count = p.jumps.length
    p.reset(); p.up(); p.advance(3000)
    assert.equal(p.jumps.length,count)
    assert.equal(p.visible,false)
    assert.equal(p.toggles,0)
    p.pair(1); assert.deepEqual(p.jumps.at(-1),[5,10])
  }
})
