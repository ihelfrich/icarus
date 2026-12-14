const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http')
const {createGalaxyService} = require('../src/service/galaxy-service')
const L = require('../src/service/galaxy-seed-lib')

function fakeListener() {
  const state = {paused: false}
  return Object.assign(state, {start: opts => { state.paused = !!opts.paused; return {pause: () => { state.paused = true }, resume: () => { state.paused = false }, stop() {}, status: () => ({connected: true, paused: state.paused, received: 5, perMinute: 5})} }})
}

async function serve(service) {
  const server = http.createServer((req, res) => service.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  return {base, close: () => new Promise(r => server.close(r))}
}

test('status, trades, layers, live, density and feed toggle', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'))
  fs.mkdirSync(path.join(dir, 'density'))
  fs.writeFileSync(path.join(dir, 'density', 'meta.json'), JSON.stringify({grids: {galaxy: {width: 4, height: 4, tile: 4, bounds: {}, flipZ: true}}}))
  fs.writeFileSync(path.join(dir, 'density', 'galaxy-0-0.png'), L.encodePngGray8(4, 4, new Uint8Array(16)))
  const listener = fakeListener()
  const svc = createGalaxyService({dir, journeyReader: () => ({position: [0, 0, 0], system: 'Sol'}), startListener: listener.start, backfillLookup: null})
  const s = await serve(svc)
  try {
    const status = await (await fetch(s.base + '/cockpit/galaxy-status')).json()
    assert.equal(status.feed.connected, true)
    assert.equal(typeof status.store.markets, 'number')

    const trades = await fetch(s.base + '/cockpit/galaxy-trades?cargo=100&pad=2')
    assert.equal(trades.status, 200)
    assert.deepEqual((await trades.json()).pairs, [])
    assert.equal((await fetch(s.base + '/cockpit/galaxy-trades?cargo=0&pad=2')).status, 400)
    assert.equal((await fetch(s.base + '/cockpit/galaxy-trades?cargo=100&pad=2&days=12')).status, 400)

    const layers = await (await fetch(s.base + '/cockpit/galaxy-layers?x=0&y=0&z=0&radius=999999')).json()
    assert.equal(layers.radius, 25000)
    assert.deepEqual(Object.keys(layers).sort(), ['center', 'heat', 'lanes', 'radius', 'stations'])

    svc.live.push({type: 'jump', position: [1, 2, 3], at: Date.now()})
    const live = await (await fetch(s.base + '/cockpit/galaxy-live?since=0')).json()
    assert.equal(live.events.length, 1)

    const meta = await (await fetch(s.base + '/cockpit/galaxy-density')).json()
    assert.ok(meta.grids.galaxy)
    const tile = await (await fetch(s.base + '/cockpit/galaxy-density?grid=galaxy&tile=0,0')).json()
    assert.match(tile.png, /^data:image\/png;base64,/)
    assert.equal((await fetch(s.base + '/cockpit/galaxy-density?grid=galaxy&tile=../x')).status, 400)
    assert.equal((await fetch(s.base + '/cockpit/galaxy-density?grid=nope&tile=0,0')).status, 404)

    const post = await fetch(s.base + '/cockpit/galaxy-feed', {method: 'POST', body: JSON.stringify({paused: true})})
    assert.equal((await post.json()).feed.paused, true)
    assert.equal(svc.store.getMeta('feed.paused'), true)
    assert.equal((await fetch(s.base + '/cockpit/galaxy-feed')).status, 405)
    assert.equal((await fetch(s.base + '/cockpit/galaxy-feed', {method: 'POST', body: JSON.stringify({paused: false}), headers: {Origin: 'https://evil.example'}})).status, 403)
  } finally { await s.close(); svc.stop() }
})

test('a paused feed stays paused across a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'))
  const first = createGalaxyService({dir, journeyReader: () => ({}), startListener: fakeListener().start, backfillLookup: null})
  first.store.setMeta('feed.paused', true)
  first.stop()
  const listener = fakeListener()
  const second = createGalaxyService({dir, journeyReader: () => ({}), startListener: listener.start, backfillLookup: null})
  assert.equal(listener.paused, true)
  second.stop()
})

test('arrival brief is served for the journal system from injected body reports', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'))
  const svc = createGalaxyService({dir, journeyReader: () => ({position: [0, 0, 0], system: 'Sol', fuel: {main: 8, capacity: 16}}), startListener: fakeListener().start, backfillLookup: null,
    bodiesLookup: async name => ({known: true, reportedBodyCount: 2, bodies: [{name, isStar: true, class: 'G (White-Yellow) Star', distanceLs: 0}, {name: name + ' 3', isStar: false, class: 'Earth-like world', distanceLs: 500}]})})
  const s = await serve(svc)
  try {
    const r = await fetch(s.base + '/cockpit/arrival-brief')
    assert.equal(r.status, 200)
    const brief = await r.json()
    assert.equal(brief.system, 'Sol')
    assert.equal(brief.star.scoopable, true)
    assert.deepEqual(brief.bodies.worth.map(b => b.short), ['3'])
  } finally { await s.close(); svc.stop && svc.stop() }
})

test('travel history is served as totals, systems and bare coordinate paths', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'))
  const travel = {totals: {jumps: 1, systems: 2}, systems: [{name: 'A', position: [0, 0, 0]}, {name: 'B', position: [1, 2, 3]}], paths: [[{name: 'A', p: [0, 0, 0]}, {name: 'B', p: [1, 2, 3]}]]}
  const svc = createGalaxyService({dir, journeyReader: () => ({}), travelReader: () => travel, startListener: fakeListener().start, backfillLookup: null})
  const s = await serve(svc)
  try {
    const body = await (await fetch(s.base + '/cockpit/travel-history')).json()
    assert.deepEqual(body.paths, [[[0, 0, 0], [1, 2, 3]]])
    assert.equal(body.totals.jumps, 1)
    assert.equal(body.systems.length, 2)
  } finally { await s.close(); svc.stop && svc.stop() }
})

test('a Spansh route starts from the journal system and ship range unless told otherwise', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'))
  const asked = []
  const svc = createGalaxyService({dir, journeyReader: () => ({system: 'Sol', routeProfile: {maxJumpRange: 44.4}}), startListener: fakeListener().start, backfillLookup: null,
    routePlanner: async opts => { asked.push(opts); return {type: opts.type, stops: []} }})
  const s = await serve(svc)
  try {
    assert.equal((await fetch(s.base + '/cockpit/spansh-route?type=neutron&to=Colonia')).status, 200)
    assert.deepEqual([asked[0].from, asked[0].to, asked[0].range], ['Sol', 'Colonia', 44.4])
    await fetch(s.base + '/cockpit/spansh-route?type=riches&from=Achenar&range=30&radius=80')
    assert.deepEqual([asked[1].type, asked[1].from, asked[1].range, asked[1].radius], ['riches', 'Achenar', '30', '80'])
  } finally { await s.close(); svc.stop && svc.stop() }
})

test('the hauler plan names an affordable cargo ship and sizes loops to it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'galaxy-hauler-'))
  const svc = createGalaxyService({dir, journeyReader: () => ({position: [0, 0, 0], system: 'Sol'}), walletReader: () => ({credits: 128589564}), startListener: fakeListener().start, backfillLookup: null})
  const s = await serve(svc)
  try {
    const plan = await (await fetch(s.base + '/cockpit/hauler')).json()
    assert.equal(plan.recommendation.pick.id, 'type9'); assert.equal(plan.ship.id, 'type9'); assert.equal(plan.ship.cargo, 790)
    assert.equal(plan.cash, 128589564 - plan.ship.cost, 'trading cash is what is left after buying the ship')
    assert.deepEqual(plan.loops, []); assert.equal(plan.where, 'here')
    const t8 = await (await fetch(s.base + '/cockpit/hauler?ship=type8&where=bubble&owned=1')).json()
    assert.equal(t8.ship.id, 'type8'); assert.equal(t8.where, 'bubble'); assert.equal(t8.cash, 128589564, 'a ship already owned costs nothing more')
    assert.equal((await fetch(s.base + '/cockpit/hauler?ship=deathstar')).status, 400)
  } finally { await s.close(); svc.stop() }
})

test('the colony plan lists claimable systems near the anchor and what a depot still needs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'galaxy-colony-'))
  const asked = []
  const colony = {claims: [{system: 'New Home', claimedAt: '2026-12-01T10:05:00Z', beaconDeployedAt: null, portDeadline: '2026-12-29T10:05:00.000Z'}],
    depots: [{marketId: 99, station: 'Ship', system: 'New Home', position: [1, 0, 0], progressPct: 25, complete: false, failed: false, requiredTonnes: 1000, remainingTonnes: 600, updatedAt: '2026-12-03T09:01:00Z',
      resources: [{id: 'steel', name: 'Steel', required: 1000, provided: 400, remaining: 600, payment: 5000}]}]}
  const svc = createGalaxyService({dir, journeyReader: () => ({position: [0, 0, 0], system: 'Sol'}), walletReader: () => ({credits: 128589564}), colonyReader: () => colony,
    candidateFinder: async anchor => { asked.push(anchor); return {anchor, count: 2, results: [
      {name: 'Empty One', distance: 4, x: 4, y: 0, z: 0, population: 0, needs_permit: false, body_count: 3, bodies: [{type: 'Star', subtype: 'G (White-Yellow) Star', is_main_star: true}, {type: 'Planet', subtype: 'Water world'}, {type: 'Planet', subtype: 'Icy body'}]},
      {name: 'Empty Two', distance: 9, x: 9, y: 0, z: 0, population: 0, needs_permit: false, body_count: 1, bodies: [{type: 'Star', subtype: 'L (Brown dwarf) Star', is_main_star: true}]}]} },
    startListener: fakeListener().start, backfillLookup: null})
  const s = await serve(svc)
  try {
    const plan = await (await fetch(s.base + '/cockpit/colony')).json()
    assert.equal(plan.anchor, 'Sol'); assert.deepEqual(asked, ['Sol']); assert.equal(plan.rules.claimRangeLy, 15)
    assert.deepEqual(plan.candidates.map(c => c.name), ['Empty One', 'Empty Two']); assert.deepEqual(plan.candidates[0].highlights, ['Water world'])
    assert.equal(plan.ship.id, 'type9'); assert.equal(plan.claims[0].system, 'New Home')
    assert.equal(plan.depots[0].plan.trips, 1); assert.equal(plan.depots[0].plan.items[0].id, 'steel'); assert.equal(plan.depots[0].plan.items[0].seller, null, 'no market data in this store')
    await fetch(s.base + '/cockpit/colony?anchor=Achenar&ship=type8'); assert.equal(asked[1], 'Achenar')
    assert.equal((await fetch(s.base + '/cockpit/colony?ship=deathstar')).status, 400)
  } finally { await s.close(); svc.stop() }
})
