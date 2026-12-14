const test = require('node:test'), assert = require('node:assert/strict')
const {EventEmitter} = require('node:events')
const {createFrameParser, createView} = require('../src/service/flight-view')

const framed = bytes => { const b = Buffer.alloc(4 + bytes.length); b.writeUInt32BE(bytes.length); Buffer.from(bytes).copy(b, 4); return b }
function fakeHelper() {
  const spawned = []
  const spawn = (cmd, args) => { const c = new EventEmitter(); c.args = args; c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = {end() { c.ended = true }, on() {}}; c.kill = () => { c.killed = true; c.emit('exit', 0) }; spawned.push(c); return c }
  return {spawn, spawned}
}

test('frames are cut out of the stream however the bytes arrive', () => {
  const got = [], parse = createFrameParser(f => got.push(f.toString()))
  const stream = Buffer.concat([framed('first'), framed('second frame'), framed('3')])
  for (let i = 0; i < stream.length; i += 3) parse(stream.subarray(i, i + 3))
  assert.deepEqual(got, ['first', 'second frame', '3'])
})

test('an absurd frame length stops the stream instead of eating memory', () => {
  const parse = createFrameParser(() => assert.fail('no frame expected'))
  const bad = Buffer.alloc(8); bad.writeUInt32BE(900_000_000)
  assert.throws(() => parse(bad), /frame/i)
})

test('the helper starts on the first request and the newest frame is served', () => {
  let t = 0; const h = fakeHelper()
  const view = createView({spawn: h.spawn, ready: () => true, now: () => t, setTimer: () => 0, clearTimer: () => {}})
  assert.equal(h.spawned.length, 0, 'nothing is captured until someone asks')
  assert.deepEqual(view.frame(), {status: 'starting'})
  assert.equal(h.spawned.length, 1)
  h.spawned[0].stdout.emit('data', framed('one')); h.spawned[0].stdout.emit('data', framed('two'))
  const f = view.frame()
  assert.equal(f.status, 'ok'); assert.equal(f.jpeg.toString(), 'two')
  assert.equal(h.spawned.length, 1, 'one helper serves every request')
})

test('capture stops a few seconds after the last request, and a stale frame is never served', () => {
  let t = 0, tick = null; const h = fakeHelper()
  const view = createView({spawn: h.spawn, ready: () => true, now: () => t, setTimer: fn => { tick = fn; return 1 }, clearTimer: () => {}, idleMs: 5000})
  view.frame(); h.spawned[0].stdout.emit('data', framed('one'))
  t = 4000; tick(); assert.equal(h.spawned[0].killed, undefined)
  assert.equal(view.frame().status, 'starting', 'a four-second-old frame is too old to show')
  t = 9500; tick(); assert.equal(h.spawned[0].killed, true)
  assert.deepEqual(view.frame(), {status: 'starting'}); assert.equal(h.spawned.length, 2)
})

test('the helper\'s reasons for showing nothing are passed on', () => {
  let t = 0; const h = fakeHelper()
  const view = createView({spawn: h.spawn, ready: () => true, now: () => t, setTimer: () => 0, clearTimer: () => {}})
  view.frame(); h.spawned[0].stderr.emit('data', Buffer.from('nowindow\n'))
  assert.equal(view.frame().status, 'nowindow')
  h.spawned[0].stderr.emit('data', Buffer.from('permission\n')); h.spawned[0].emit('exit', 3)
  t = 1000
  assert.equal(view.frame().status, 'permission'); assert.equal(h.spawned.length, 1, 'it does not respawn in a loop without permission')
  t = 20000; view.frame(); assert.equal(h.spawned.length, 2, 'but tries again later')
  assert.deepEqual(createView({spawn: h.spawn, ready: () => false}).frame(), {status: 'missing'})
})

test('a subscriber is handed each frame as it arrives, and keeps capture alive until it leaves', () => {
  let t = 0, tick = null; const h = fakeHelper(), got = []
  const view = createView({spawn: h.spawn, ready: () => true, now: () => t, setTimer: fn => { tick = fn; return 1 }, clearTimer: () => {}, idleMs: 5000})
  const leave = view.subscribe(jpeg => got.push(jpeg.toString()))
  assert.equal(h.spawned.length, 1, 'subscribing starts capture')
  h.spawned[0].stdout.emit('data', framed('one')); h.spawned[0].stdout.emit('data', framed('two'))
  assert.deepEqual(got, ['one', 'two'])
  t = 60000; tick(); assert.equal(h.spawned[0].killed, undefined, 'a watcher keeps capture running with no other requests')
  leave(); h.spawned[0].stdout.emit('data', framed('three')); assert.deepEqual(got, ['one', 'two'], 'nothing after leaving')
  t = 66000; tick(); assert.equal(h.spawned[0].killed, true, 'capture stops once nobody is watching')
})

test('a new subscriber gets the current frame at once if it is fresh, and capture runs at 20 frames a second', () => {
  let t = 0; const h = fakeHelper(), got = []
  const view = createView({spawn: h.spawn, ready: () => true, now: () => t, setTimer: () => 0, clearTimer: () => {}})
  view.frame(); h.spawned[0].stdout.emit('data', framed('now'))
  view.subscribe(jpeg => got.push(jpeg.toString()))
  assert.deepEqual(got, ['now'])
  assert.deepEqual(h.spawned[0].args.slice(0, 2), ['--fps', '20'])
})
