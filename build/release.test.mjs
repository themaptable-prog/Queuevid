import test from 'node:test'
import assert from 'node:assert/strict'
import {nextRelease,npmVersion} from './release.mjs'

test('format and multiple same-day releases',()=>{
  const day = new Date('2026-12-21T03:00:00Z')
  assert.equal(nextRelease('1.5.0',day),'2026.12.21.1')
  assert.equal(nextRelease('v2026.12.21.9',day),'2026.12.21.10')
  assert.equal(npmVersion('2026.07.01.10'),'2026.7.1-10')
  assert.throws(()=>npmVersion('2026.02.31.1'))
})
test('reset at Sydney midnight and across month and year boundaries',()=>{
  assert.equal(nextRelease('2026.12.21.2',new Date('2026-12-21T13:00:00Z')),'2026.12.22.1')
  assert.equal(nextRelease('2026.12.31.12',new Date('2026-12-31T14:00:00Z')),'2027.01.01.1')
  assert.equal(nextRelease('2026.06.30.3',new Date('2026-06-30T14:00:00Z')),'2026.07.01.1')
})
