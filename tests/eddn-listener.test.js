const test = require('node:test'), assert = require('node:assert/strict')
const zlib = require('node:zlib')
const {startEddnListener} = require('../src/service/eddn-listener')
const {normalize} = require('../src/service/eddn-normalize')
const {createLiveFeed} = require('../src/service/galaxy-live')

function fakeConnect(messages, {hold = 5} = {}) {
  let connects = 0
  const connect = () => {
    connects++
    let closed = false
    return {close() { closed = true }, async *[Symbol.asyncIterator]() {
      for (const m of messages) { if (closed) return; yield typeof m === 'string' ? Buffer.from(m) : zlib.deflateSync(JSON.stringify(m)) }
      const until = Date.now() + hold
      while (!closed && Date.now() < until) await new Promise(r => setTimeout(r, 2))
    }}
  }
  connect.count = () => connects
  return connect
}
const recorder = calls => new Proxy({}, {get: (_, k) => (...a) => { calls.push(k) }})
const wait = ms => new Promise(r => setTimeout(r, ms))

test('routes records to store and live feed, drops while paused', async () => {
  const calls = [], live = createLiveFeed({})
  const jump = structuredClone(require('./fixtures/eddn/fsdjump.json'))
  jump.message.timestamp = new Date().toISOString() // the captured jump was a late upload; stale events never reach the live ring
  const msgs = [jump, require('./fixtures/eddn/commodity.json'), 'not zlib']
  const l = startEddnListener({store: recorder(calls), live, normalize, connect: fakeConnect(msgs)})
  await wait(30)
  assert.ok(calls.includes('upsertSystem') && calls.includes('upsertMarket'))
  assert.equal(live.since(0).events.length, 1)
  assert.equal(l.status().received, 3)
  l.stop()
  calls.length = 0
  const p = startEddnListener({store: recorder(calls), live: createLiveFeed({}), normalize, connect: fakeConnect(msgs), paused: true})
  await wait(30)
  assert.deepEqual(calls, [])
  p.resume()
  assert.equal(p.status().paused, false)
  p.stop()
})

test('scans feed exploration heat', async () => {
  const calls = []
  const l = startEddnListener({store: recorder(calls), live: createLiveFeed({}), normalize, connect: fakeConnect([require('./fixtures/eddn/scan.json')])})
  await wait(30)
  assert.ok(calls.includes('addHeat'))
  l.stop()
})

test('silence closes the socket and reconnects', async () => {
  const connect = fakeConnect([require('./fixtures/eddn/fsdjump.json')], {hold: 1000})
  const l = startEddnListener({store: recorder([]), live: createLiveFeed({}), normalize, connect, silenceMs: 40, checkMs: 10, retryMs: 5})
  await wait(150)
  assert.ok(connect.count() >= 2, `connected ${connect.count()} times`)
  l.stop()
})

test('live events carry receive time; late uploads never reach the live ring', async () => {
  const live = createLiveFeed({})
  const fresh = structuredClone(require('./fixtures/eddn/fsdjump.json')), late = structuredClone(fresh)
  fresh.message.timestamp = new Date(Date.now() - 5000).toISOString()
  late.message.timestamp = new Date(Date.now() - 3600000).toISOString()
  const before = Date.now()
  const l = startEddnListener({store: recorder([]), live, normalize, connect: fakeConnect([late, fresh])})
  await wait(30)
  const events = live.since(0).events
  assert.equal(events.length, 1)
  assert.ok(events[0].at >= before)
  l.stop()
})

test('a feed that connects but never delivers reads as disconnected, not connected', async () => {
  let clock = 0
  const connect = () => ({close() {}, async *[Symbol.asyncIterator]() { await new Promise(r => setTimeout(r, 1000)) }})
  const l = startEddnListener({store: recorder([]), live: createLiveFeed({}), normalize, connect, now: () => clock})
  await wait(10)
  clock = 5000
  assert.equal(l.status().connected, false)
  l.stop()
})
