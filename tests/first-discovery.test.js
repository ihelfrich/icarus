const test = require('node:test'), assert = require('node:assert/strict')
const {classify, odds, pickCandidates, probePoints, createFinder} = require('../src/service/first-discovery')

const star = subtype => ({type: 'Star', subtype})
const sys = (name, distance, bodies, extra = {}) => ({name, distance, x: distance, y: 0, z: 0, bodies, ...(bodies ? {body_count: bodies.length} : {}), ...extra})

test('a system is a target only when planets may be waiting: a lone star and a finished survey are not', () => {
  const planet = {type: 'Planet', subtype: 'Icy body'}
  assert.equal(classify(sys('A', 1, undefined)), 'unsurveyed'); assert.equal(classify(sys('A', 1, [])), 'unsurveyed')
  assert.equal(classify(sys('B', 1, [star('K (Yellow-Orange) Star')], {body_count: undefined})), 'unsurveyed', 'the star is known and nobody recorded a full count')
  assert.equal(classify(sys('L', 1, [star('K (Yellow-Orange) Star')], {body_count: 1})), null, 'a full count of one is a lone star')
  assert.equal(classify(sys('P', 1, [star('M')], {body_count: 9})), 'partial', 'the count says nine bodies and only the star is scanned')
  assert.equal(classify(sys('Q', 1, [star('M'), planet, planet], {body_count: 15})), 'partial')
  assert.equal(classify(sys('C', 1, [star('G'), planet], {body_count: 2})), null, 'every body is on record')
  assert.equal(classify(sys('D', 1, [star('M'), planet], {body_count: undefined})), null, 'someone scanned planets here already')
  assert.equal(classify(sys('F', 1, undefined, {population: 1000})), null)
})

test('the odds follow the star, as a rule of thumb', () => {
  assert.equal(odds('F (White) Star').level, 'good'); assert.equal(odds('G (White-Yellow) Star').level, 'good'); assert.equal(odds('K (Yellow-Orange) Star').level, 'good'); assert.equal(odds('A (Blue-White) Star').level, 'good')
  assert.equal(odds('M (Red dwarf) Star').level, 'fair'); assert.equal(odds('L (Brown dwarf) Star').level, 'low'); assert.equal(odds('T Tauri Star').level, 'low')
  assert.equal(odds('Neutron Star').level, 'notable'); assert.equal(odds(null).level, 'unknown')
})

test('candidates lead with systems known to hold unscanned bodies, then the unsurveyed, nearest first', () => {
  const list = pickCandidates([
    sys('Done', 2, [star('G (White-Yellow) Star'), {type: 'Planet', subtype: 'Icy body'}]),
    sys('Lone', 3, [star('G (White-Yellow) Star')]),
    sys('Dwarf', 5, [star('L (Brown dwarf) Star')], {body_count: undefined}), sys('Sun', 120, [star('G (White-Yellow) Star')], {body_count: undefined}), sys('Blank', 60, undefined),
    sys('Nine', 70, [star('M (Red dwarf) Star')], {body_count: 9}), sys('Big', 90, [star('G (White-Yellow) Star'), {type: 'Planet', subtype: 'Icy body'}], {body_count: 21}),
  ], {jumpRange: 55})
  assert.deepEqual(list.map(c => c.name), ['Nine', 'Big', 'Sun', 'Blank', 'Dwarf'])
  assert.deepEqual(list.map(c => c.kind), ['partial', 'partial', 'unsurveyed', 'unsurveyed', 'unsurveyed'])
  assert.deepEqual(list.map(c => c.jumps), [2, 2, 3, 2, 1])
  assert.deepEqual([list[0].bodyCount, list[0].unscanned, list[1].bodyCount, list[1].unscanned, list[2].unscanned], [9, 8, 21, 19, null])
  assert.equal(list[3].star, null); assert.equal(list[2].odds.level, 'good')
})

test('probes ring the ship in the galactic plane at two distances', () => {
  const pts = probePoints([100, -50, 1000], [300, 600])
  assert.equal(pts.length, 16)
  for (const p of pts) { assert.equal(p.position[1], -50); assert.ok([300, 600].includes(Math.round(Math.hypot(p.position[0] - 100, p.position[2] - 1000)))) }
  assert.deepEqual(pts[0].position, [100, -50, 1300]); assert.equal(pts[0].distanceLy, 300)
})

test('the finder pages the nearby systems, samples the ring and ranks regions by how little is scanned', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body)
    if (body.size === 500) {
      const page = body.page === 0 ? [sys('Near Blank', 4, undefined), sys('Near Scanned', 6, [star('G'), star('M')])] : []
      return {ok: true, json: async () => ({count: 2, results: page})}
    }
    const far = body.reference_coords.z > 1500   // one probe: mostly untouched
    const results = far ? [sys('Far Target', 3, undefined), sys('Far Two', 5, [star('K (Yellow-Orange) Star')], {body_count: 6}), sys('Far Three', 7, [star('G'), star('M')])] : [sys('Busy', 3, [star('G'), star('M')]), sys('Busy Two', 4, [star('G'), star('M')])]
    return {ok: true, json: async () => ({count: far ? 3 : 40, results})}
  }
  const find = createFinder({fetchImpl, sleep: async () => {}})
  const out = await find({system: 'Home', position: [0, 0, 1000], radiusLy: 60, jumpRange: 50})
  assert.deepEqual(out.candidates.map(c => c.name), ['Near Blank']); assert.equal(out.checked, 2)
  assert.deepEqual(out.counts, {partial: 0, unsurveyed: 1, loneStars: 0, surveyed: 1})
  assert.deepEqual(calls[0].reference_coords, {x: 0, y: 0, z: 1000}, 'searched by position, so it works from a system no database knows'); assert.equal(calls[0].reference_system, undefined); assert.equal(calls[0].filters.distance.max, '60'); assert.equal(calls[0].size, 500)
  assert.equal(out.regions.length, 16)
  const best = out.regions[0]
  assert.deepEqual({target: best.target, untouched: best.untouchedPct, known: best.known, distance: best.distanceLy, jumps: best.jumps}, {target: 'Far Target', untouched: 67, known: 3, distance: 600, jumps: 12})
  assert.equal(out.regions.at(-1).untouchedPct, 0)
  const before = calls.length; await find({system: 'Home', position: [0, 0, 1000], radiusLy: 60, jumpRange: 50}); assert.equal(calls.length, before, 'cached for an hour')
  await assert.rejects(() => find({system: null, position: null, radiusLy: 60}), e => e.status === 409)
  const down = createFinder({fetchImpl: async () => ({ok: false, status: 503, json: async () => ({})}), sleep: async () => {}})
  await assert.rejects(() => down({system: 'Home', position: [0, 0, 0], radiusLy: 60}), e => e.status === 502)
})

test('the handler answers for the ship and refuses odd radii', async () => {
  const {createFirstDiscoveryHandler} = require('../src/service/first-discovery')
  const asked = []
  const handler = createFirstDiscoveryHandler({journeyReader: () => ({system: 'Home', position: [1, 2, 3], routeProfile: {maxJumpRange: 55}}), finder: async q => { asked.push(q); return {candidates: [], regions: []} }})
  const call = url => new Promise(resolve => { const res = {headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v }, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  assert.equal((await call('/cockpit/first-discovery?radius=100')).status, 200)
  assert.deepEqual(asked[0], {system: 'Home', position: [1, 2, 3], radiusLy: 100, jumpRange: 55})
  assert.equal((await call('/cockpit/first-discovery?radius=5000')).status, 400); assert.equal((await call('/cockpit/other')).status, 'next')
})
