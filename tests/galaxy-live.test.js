const test = require('node:test'), assert = require('node:assert/strict')
const {createLiveFeed} = require('../src/service/galaxy-live')

test('cursor reads are incremental, bounded and age out', () => {
  let t = 1000000
  const f = createLiveFeed({capacity: 3, windowMs: 60000, now: () => t})
  for (let i = 0; i < 4; i++) f.push({type: 'jump', position: [i, 0, 0], at: t})
  const a = f.since(0, 10)
  assert.deepEqual(a.events.map(e => e.position[0]), [1, 2, 3])
  assert.deepEqual(f.since(a.cursor).events, [])
  f.push({type: 'scan', position: [9, 9, 9], at: t})
  assert.equal(f.since(a.cursor).events.length, 1)
  assert.equal(f.since(0, 2).events.length, 2)
  t += 60001
  assert.deepEqual(f.since(0).events, [])
})

test('a cursor from before a service restart does not hide new events', () => {
  const f = createLiveFeed({})
  f.push({type: 'dock', position: [0, 0, 0], at: Date.now()})
  assert.equal(f.since(99999).events.length, 1)
})
