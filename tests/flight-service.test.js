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
