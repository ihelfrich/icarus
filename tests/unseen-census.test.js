const test = require('node:test'), assert = require('node:assert/strict')
const {decodeAddress} = require('../src/service/boxel-survey')
const {createCensus, createCensusHandler, cubeSpan} = require('../src/service/unseen-census')

// Builds a system address from its parts, the reverse of decodeAddress.
function address(mc, [sx, sy, sz], [cx, cy, cz], index) {
  const w = BigInt(7 - mc); let v = BigInt(index)
  for (const [bits, value] of [[7n, sx], [w, cx], [6n, sy], [w, cy], [7n, sz], [w, cz], [3n, mc]]) v = (v << bits) | BigInt(value)
  return String(v)
}
const SECTOR = [39, 32, 18]
const sys = (name, mc, cube, index) => { const id64 = address(mc, SECTOR, cube, index), {min, size} = decodeAddress(id64); return {name, id64, x: min[0] + size / 2, y: min[1] + size / 2, z: min[2] + size / 2} }

test('cubeSpan is the farthest two cubes can be from each other', () => {
  assert.equal(cubeSpan([0, 0, 0], 10, [20, 0, 0], 10), Math.hypot(30, 10, 10))
})

test('the census lists every gap in cubes the search covers whole, as an ordered run', async () => {
  const near = [5, 5, 5], next = [7, 5, 5], edge = [9, 5, 5]
  const home = decodeAddress(address(1, SECTOR, near, 0)), position = home.min.map(v => v + 10)
  const spanshRows = [sys('Near AA-A b1-0', 1, near, 0), sys('Near AA-A b1-1', 1, near, 1), sys('HD 1', 1, near, 3), sys('Next BB-B b2-0', 1, next, 0), sys('Next BB-B b2-2', 1, next, 2), sys('Edge CC-C b3-0', 1, edge, 0), sys('Edge CC-C b3-2', 1, edge, 2)]
  const edsmRows = [sys('Near AA-A b1-4', 1, near, 4), sys('Other DD-D b9-4', 1, near, 5)]
  const calls = []
  const fetchImpl = async (url, init) => {
    const u = String(url); calls.push(u)
    if (u.includes('edsm.net')) { assert.match(u, /sphere-systems/); assert.match(u, /radius=70/); assert.ok(!u.includes('systemName'), 'searched by position, so it works from a system no database knows'); assert.equal(Number(new URL(u).searchParams.get('x')), position[0]); return {ok: true, text: async () => JSON.stringify(edsmRows.map(s => ({name: s.name, id64: s.id64, coords: {x: s.x, y: s.y, z: s.z}}))).replace(/"id64":"(\d+)"/g, '"id64":$1')} }
    const body = JSON.parse(init.body); assert.equal(body.filters.distance.max, '70'); assert.deepEqual(body.reference_coords, {x: position[0], y: position[1], z: position[2]}); assert.equal(body.reference_system, undefined)
    return {ok: true, text: async () => JSON.stringify({count: spanshRows.length, results: body.page ? [] : spanshRows}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  }
  const census = createCensus({fetchImpl, sleep: async () => {}})
  const out = await census({system: 'Home', position, jumpRange: 55, radiusLy: 70})
  assert.equal(out.known, 9); assert.equal(out.cubes, 2, 'the cube that pokes out of the search is left out'); assert.equal(out.skippedCubes, 1)
  assert.deepEqual(out.run.map(s => [s.step, s.names, s.reach]), [[1, ['Near AA-A b1-2', 'Other DD-D b9-2'], 'certain'], [2, ['Next BB-B b2-1'], 'certain']])
  assert.equal(out.run[0].hopLy, 0); assert.equal(out.run[1].hopLy, 40); assert.equal(out.run[1].hopCertain, false, 'the two cubes can be 63 ly apart, more than one jump')
  assert.equal(out.unseen, 2); assert.deepEqual(out.byMass, [{mass: 'b', stars: out.run[0].stars, unseen: 2}])
  assert.deepEqual(out.longShots.map(l => l.names), [['Near AA-A b1-6', 'Other DD-D b9-6'], ['Next BB-B b2-3']], 'the next number after the highest known one')
  const before = calls.length; await census({system: 'Home', position, jumpRange: 55, radiusLy: 70}); assert.equal(calls.length, before, 'cached')
})

test('the census refuses to guess when a source fails or the ship has no position', async () => {
  const down = async url => String(url).includes('edsm.net') ? {ok: false, status: 429} : {ok: true, text: async () => '{"count":0,"results":[]}'}
  await assert.rejects(() => createCensus({fetchImpl: down, sleep: async () => {}})({system: 'Home', position: [0, 0, 0]}), e => e.status === 502 && /EDSM/.test(e.message))
  await assert.rejects(() => createCensus({fetchImpl: down})({system: 'Home', position: null}), e => e.status === 409)
})

test('the handler answers for the ship', async () => {
  const handler = createCensusHandler({journeyReader: () => ({system: 'Home', position: [1, 2, 3], routeProfile: {maxJumpRange: 55}}), census: async q => ({q})})
  const call = url => new Promise(resolve => { const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  assert.deepEqual(JSON.parse((await call('/cockpit/unseen-census')).body).q, {system: 'Home', position: [1, 2, 3], jumpRange: 55}); assert.equal((await call('/cockpit/x')).status, 'next')
})

test('odds fall as more of a cube is already known, and the report rate is learned from results', () => {
  const {untouchedOdds, estimateReportRate} = require('../src/service/unseen-census')
  assert.equal(untouchedOdds(0.5, 0.5), 0.5); assert.ok(untouchedOdds(0.9, 0.5) < untouchedOdds(0.3, 0.5)); assert.ok(untouchedOdds(0.8, 0.8) > untouchedOdds(0.8, 0.4))
  assert.equal(estimateReportRate([{known: 0.8, untouched: false}]), 0.5, 'too few results to learn from')
  const lucky = Array.from({length: 12}, () => ({known: 0.8, untouched: true})), unlucky = Array.from({length: 12}, () => ({known: 0.8, untouched: false}))
  assert.ok(estimateReportRate(lucky) > 0.7); assert.ok(estimateReportRate(unlucky) < 0.4)
})

test('each stop carries its odds and the census hands its predictions on', async () => {
  const near = [5, 5, 5], home = decodeAddress(address(1, SECTOR, near, 0)), position = home.min.map(v => v + 10)
  const rows = [0, 1, 2, 4].map(i => sys('Near AA-A b1-' + i, 1, near, i))
  const fetchImpl = async url => String(url).includes('edsm.net') ? {ok: true, text: async () => '[]'} : {ok: true, text: async () => JSON.stringify({count: 4, results: rows}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  let handed
  const out = await createCensus({fetchImpl, sleep: async () => {}, reportRate: () => 0.5, onPredictions: p => { handed = p }})({system: 'Home', position, jumpRange: 55, radiusLy: 70})
  assert.equal(out.run[0].knownShare, 0.8); assert.equal(out.run[0].odds, 20); assert.equal(out.expectedUntouched, 0.2); assert.equal(out.reportRate, 0.5)
  assert.deepEqual(handed, [{name: 'Near AA-A b1-3', known: 0.8}])
})

test('systems you have already entered leave the run', async () => {
  const near = [5, 5, 5], home = decodeAddress(address(1, SECTOR, near, 0)), position = home.min.map(v => v + 10)
  const rows = [0, 3].map(i => sys('Near AA-A b1-' + i, 1, near, i))
  const fetchImpl = async url => String(url).includes('edsm.net') ? {ok: true, text: async () => '[]'} : {ok: true, text: async () => JSON.stringify({count: 2, results: rows}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  const out = await createCensus({fetchImpl, sleep: async () => {}, visited: () => ['near aa-a B1-2']})({system: 'Home', position, jumpRange: 55, radiusLy: 70})
  assert.deepEqual(out.run.map(s => s.names[0]), ['Near AA-A b1-1']); assert.equal(out.unseen, 1); assert.equal(out.alreadyVisited, 1)
})
