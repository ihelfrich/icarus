const test = require('node:test'), assert = require('node:assert/strict')
const {decodeAddress} = require('../src/service/boxel-survey')
const {shareOnRecord, probes, createFrontier, createFrontierHandler} = require('../src/service/frontier')

function address(mc, [sx, sy, sz], [cx, cy, cz], index) {
  const w = BigInt(7 - mc); let v = BigInt(index)
  for (const [bits, value] of [[7n, sx], [w, cx], [6n, sy], [w, cy], [7n, sz], [w, cz], [3n, mc]]) v = (v << bits) | BigInt(value)
  return String(v)
}
const SECTOR = [39, 32, 18], at = (cube, index) => ({id64: address(1, SECTOR, cube, index)})

test('the share on record counts empty cubes and allows for systems numbered above the highest one known', () => {
  const home = decodeAddress(address(1, SECTOR, [10, 10, 10], 0)), center = home.min.map(v => v + 10)
  // Radius 35 holds the middle cube and its six face neighbors whole. One holds 4 known of at least 5, one holds 1 known at number 3, five hold nothing.
  const systems = [0, 1, 3, 4].map(i => at([10, 10, 10], i)).concat(at([11, 10, 10], 3), at([30, 10, 10], 0))
  const s = shareOnRecord(systems, center, 35)
  assert.equal(s.cubes, 7); assert.equal(s.emptyCubes, 5); assert.equal(s.known, 5)
  assert.ok(Math.abs(s.total - 42.875) < 1e-9, 'estimated 5.25 and 7 in the two seen cubes, and their average in each empty one')
  assert.ok(Math.abs(s.share - 5 / 42.875) < 1e-9)
  assert.equal(shareOnRecord([], center, 35).share, null, 'nothing on record says nothing about how many stars are there')
})

test('probes fan out around the ship in the plane and above and below it', () => {
  const p = probes([0, 0, 0], [500])
  assert.equal(p.length, 10); assert.deepEqual(p[0].position, [0, 0, 500]); assert.ok(p.some(x => x.position[1] === 500) && p.some(x => x.position[1] === -500))
  assert.ok(p.every(x => typeof x.heading === 'string' && x.distanceLy === 500))
})

test('the frontier ranks directions by the odds a missing system is untouched', async () => {
  const home = decodeAddress(address(1, SECTOR, [10, 10, 10], 0)), ship = home.min.map(v => v + 10)
  const crowded = Array.from({length: 8}, (_, i) => ({name: 'Busy ' + i, ...at([10, 10, 10], i)}))
  const asked = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); asked.push(body)
    const here = body.reference_coords.x === ship[0] && body.reference_coords.z === ship[2] && body.reference_coords.y === ship[1]
    const far = body.reference_coords.z > ship[2] + 400
    const c = decodeAddress(address(1, SECTOR, [10, 10, 35], 0)), sparse = [{name: 'Lonely One', id64: address(1, SECTOR, [10, 10, 35], 9), distance: 3}]
    void c
    const results = here ? crowded : far ? sparse : []
    return {ok: true, text: async () => JSON.stringify({count: results.length, results}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  }
  const frontier = createFrontier({fetchImpl, sleep: async () => {}, reportRate: () => 0.5, distances: [500]})
  const out = await frontier({system: 'Home', position: ship, jumpRange: 50})
  assert.ok(Math.abs(out.here.share - 1 / 19) < 0.01, 'one full cube among nineteen'); assert.ok(out.here.share > out.regions[0].share && out.here.odds < out.regions[0].odds)
  assert.equal(asked.every(b => b.filters.distance.max === '50' && b.reference_coords), true)
  const best = out.regions[0]
  assert.equal(best.heading, 'toward the core'); assert.equal(best.target, 'Lonely One'); assert.equal(best.distanceLy, 500); assert.equal(best.jumps, 10)
  assert.ok(best.odds > 80 && best.share < 0.2); assert.equal(out.reportRate, 0.5)
  assert.ok(out.regions.slice(1).every(r => r.share === null && r.odds === null), 'directions with nothing on record are listed last, without a number')
  const before = asked.length; await frontier({system: 'Home', position: ship, jumpRange: 50}); assert.equal(asked.length, before, 'cached')
  await assert.rejects(() => frontier({system: 'Home', position: null}), e => e.status === 409)
})

test('the handler answers for the ship', async () => {
  const handler = createFrontierHandler({journeyReader: () => ({system: 'Home', position: [1, 2, 3], routeProfile: {maxJumpRange: 55}}), frontier: async q => ({q})})
  const call = url => new Promise(resolve => { const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  assert.deepEqual(JSON.parse((await call('/cockpit/frontier')).body).q, {system: 'Home', position: [1, 2, 3], jumpRange: 55}); assert.equal((await call('/cockpit/x')).status, 'next')
})

test('a direction that ends in permit-locked space is flagged and listed last, and thin space is marked', async () => {
  const home = decodeAddress(address(1, SECTOR, [10, 10, 10], 0)), ship = home.min.map(v => v + 10)
  const fetchImpl = async (url, init) => {
    const c = JSON.parse(init.body).reference_coords, locked = c.z > ship[2] + 400, open = c.x > ship[0] + 400 && c.z === ship[2]
    const results = locked ? [{name: 'Sealed', id64: address(1, SECTOR, [10, 10, 35], 2), needs_permit: true}] : open ? [{name: 'Open', id64: address(1, SECTOR, [35, 10, 10], 2), needs_permit: false}] : []
    return {ok: true, text: async () => JSON.stringify({count: results.length, results}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  }
  const out = await createFrontier({fetchImpl, sleep: async () => {}, distances: [500]})({system: 'Home', position: ship, jumpRange: 50})
  assert.equal(out.regions[0].target, 'Open'); assert.equal(out.regions[0].locked, false); assert.equal(out.regions[0].thin, true, 'eighteen of nineteen cubes hold nothing on record')
  const sealed = out.regions.find(r => r.target === 'Sealed'); assert.equal(sealed.locked, true); assert.equal(out.regions.indexOf(sealed), out.regions.length - 1)
})
