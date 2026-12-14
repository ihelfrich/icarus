const test = require('node:test'), assert = require('node:assert/strict')
const http = require('node:http')
const {createFlightService, sameOrigin} = require('../src/service/flight-service')

async function serve(deck) {
  const svc = createFlightService({deck})
  const server = http.createServer((req, res) => svc.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const post = (p, body, headers = {}) => fetch(base + p, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json', ...headers}})
  return {base, post, close: () => new Promise(r => server.close(r))}
}
const fakeDeck = log => ({
  status: async () => ({armed: false, actions: []}),
  press: async p => { log.push(['press', p]); return {ok: true} },
  arm: ms => { log.push(['arm', ms]); return {armed: true} },
  disarm: () => { log.push(['disarm']); return {armed: false} },
})

test('status, press, arm and disarm reach the deck', async () => {
  const log = [], s = await serve(fakeDeck(log))
  try {
    assert.equal((await (await fetch(s.base + '/cockpit/flight/status')).json()).armed, false)
    assert.equal((await s.post('/cockpit/flight/arm', {minutes: 30})).status, 200)
    assert.equal((await s.post('/cockpit/flight/press', {action: 'HyperSuperCombination', phase: 'tap'})).status, 200)
    assert.equal((await s.post('/cockpit/flight/disarm', {})).status, 200)
    assert.deepEqual(log, [['arm', 1800000], ['press', {action: 'HyperSuperCombination', phase: 'tap'}], ['disarm']])
  } finally { await s.close() }
})

test('a page on another website cannot press keys or arm the deck', async () => {
  const log = [], s = await serve(fakeDeck(log))
  try {
    for (const p of ['/cockpit/flight/press', '/cockpit/flight/arm', '/cockpit/flight/disarm'])
      assert.equal((await s.post(p, {action: 'HyperSuperCombination', phase: 'tap'}, {Origin: 'https://evil.example'})).status, 403)
    assert.equal(log.length, 0)
    assert.equal((await fetch(s.base + '/cockpit/flight/press')).status, 405)
  } finally { await s.close() }
})

test('the deck refusing a press is passed on with its status and reason', async () => {
  const s = await serve({...fakeDeck([]), press: async () => { throw Object.assign(new Error('Fly-by-wire is not armed. Arm it on the Mac.'), {status: 423}) }})
  try {
    const r = await s.post('/cockpit/flight/press', {action: 'X', phase: 'tap'})
    assert.equal(r.status, 423)
    assert.match((await r.json()).error, /not armed/)
    assert.equal((await s.post('/cockpit/flight/press', 'nonsense')).status, 400)
  } finally { await s.close() }
})

test('only this computer counts as the same origin', () => {
  assert.equal(sameOrigin({headers: {}}), true)
  assert.equal(sameOrigin({headers: {origin: 'http://localhost:3300', host: 'localhost:3300'}}), true)
  assert.equal(sameOrigin({headers: {origin: 'http://127.0.0.1:3300', host: '127.0.0.1:3300'}}), true)
  assert.equal(sameOrigin({headers: {origin: 'http://localhost:3300', host: 'evil.example'}}), false)
  assert.equal(sameOrigin({headers: {origin: 'null', host: 'localhost:3300'}}), false)
})

test('instruments are served read-only, and their absence is reported plainly', async () => {
  const svc = createFlightService({deck: fakeDeck([]), instruments: () => ({live: true, advice: {key: 'scooping'}})})
  const server = http.createServer((req, res) => svc.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/cockpit/flight/instruments`
  try {
    const r = await fetch(url); assert.equal(r.status, 200); assert.equal((await r.json()).advice.key, 'scooping')
    assert.equal((await fetch(url, {method: 'POST'})).status, 405)
  } finally { await new Promise(r => server.close(r)) }
  const s = await serve(fakeDeck([]))
  try { assert.equal((await fetch(s.base + '/cockpit/flight/instruments')).status, 503) } finally { await s.close() }
})

test('the live view is served as a picture, with a plain reason when there is none', async () => {
  let state = {status: 'ok', jpeg: Buffer.from([0xff, 0xd8, 0xff, 1, 2])}
  const svc = createFlightService({deck: fakeDeck([]), view: {frame: () => state, stop() {}}})
  const server = http.createServer((req, res) => svc.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/cockpit/flight/view.jpg`
  try {
    const r = await fetch(url + '?t=1'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg')
    assert.equal(Buffer.from(await r.arrayBuffer()).length, 5)
    state = {status: 'nowindow'}
    const none = await fetch(url); assert.equal(none.status, 503); assert.match((await none.json()).error, /Elite window/)
    assert.equal((await fetch(url, {headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403)
  } finally { await new Promise(r => server.close(r)) }
})

test('the deck treats Elite under Wine as the game being in front', () => {
  const {GAME_PATTERN} = require('../src/service/flight-deck')
  for (const name of ['wine', 'Elite Dangerous', 'EliteDangerous64']) assert.ok(GAME_PATTERN.test(name), name)
  for (const name of ['Claude', 'Steam', 'Safari', 'Highball', 'Wineskin Winery']) assert.ok(!GAME_PATTERN.test(name), name)
})

test('the front window is read as app and title, with the app name alone as the fallback', async () => {
  const {createFrontmost} = require('../src/service/flight-service')
  const titled = createFrontmost({probe: async () => 'wine | Steam\n'})
  assert.equal(await titled(), 'wine | Steam')
  const bare = createFrontmost({probe: async () => '', run: async (cmd, args) => args[0] === 'front' ? 'ASN:0x0-0x1' : '"LSDisplayName"="wine"'})
  assert.equal(await bare(), 'wine')
})

test('the live view is also pushed as a stream of pictures, one part per frame', async () => {
  let push = null, left = 0
  const view = {frame: () => ({status: 'starting'}), stop() {}, subscribe(fn) { push = fn; return () => { left++ } }}
  const svc = createFlightService({deck: fakeDeck([]), view})
  const server = http.createServer((req, res) => svc.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/cockpit/flight/view.mjpeg`
  try {
    assert.equal((await fetch(url, {headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403)
    const ac = new AbortController(), r = await fetch(url, {signal: ac.signal})
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^multipart\/x-mixed-replace; ?boundary=frame/)
    push(Buffer.from('JPEGONE')); push(Buffer.from('JPEGTWO'))
    const reader = r.body.getReader(); let text = ''
    while (!text.includes('JPEGTWO')) { const {value, done} = await reader.read(); if (done) break; text += Buffer.from(value).toString('latin1') }
    assert.match(text, /--frame\r\nContent-Type: image\/jpeg\r\nContent-Length: 7\r\n\r\nJPEGONE\r\n--frame\r\n/)
    ac.abort(); await new Promise(r => setTimeout(r, 50))
    assert.equal(left, 1, 'the stream unsubscribes when the viewer goes away')
  } finally { server.close(); svc.stop() }
})
