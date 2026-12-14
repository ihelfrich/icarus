const test = require('node:test'), assert = require('node:assert/strict')
const {decodeAddress, parseName, missingIndices, boxDistance, createSurvey, createBoxelSurveyHandler} = require('../src/service/boxel-survey')

test('a system address decodes to its naming cell: mass code, index and the cube it sits in', () => {
  // Real systems: M7 Sector BW-T b17-5 at [183.97, -174.5, 1128.28] and b17-4 at [193.94, -182.44, 1127.84].
  const five = decodeAddress('11668486104937'), four = decodeAddress('9469462849385')
  assert.deepEqual([five.mass, five.index, five.size], ['b', 5, 20]); assert.equal(four.index, 4)
  assert.deepEqual(five.min, four.min, 'both sit in the same cube')
  for (const [v, i] of [[183.97, 0], [-174.5, 1], [1128.28, 2]]) assert.ok(v >= five.min[i] && v <= five.min[i] + 20)
  assert.equal(decodeAddress('not a number'), null)
})

test('a generated name splits into its cell and its index', () => {
  assert.deepEqual(parseName('M7 Sector BW-T b17-5'), {cell: 'M7 Sector BW-T b17-', mass: 'b', index: 5})
  assert.deepEqual(parseName('Swoilz WM-H d11-98'), {cell: 'Swoilz WM-H d11-', mass: 'd', index: 98})
  assert.deepEqual(parseName('Bleia Eohn DE-H b2'), {cell: 'Bleia Eohn DE-H b', mass: 'b', index: 2}, 'no dash: the number is the index')
  assert.equal(parseName('Sol'), null); assert.equal(parseName('HD 158128'), null)
})

test('the missing indices are every number below the highest known one that no source holds', () => {
  assert.deepEqual(missingIndices([0, 1, 4, 6]), [2, 3, 5]); assert.deepEqual(missingIndices([3]), [0, 1, 2]); assert.deepEqual(missingIndices([]), [])
})

test('distance to a cube is zero inside it and measured to its nearest face outside', () => {
  assert.equal(boxDistance([5, 5, 5], [0, 0, 0], 10), 0); assert.equal(boxDistance([13, 5, 5], [0, 0, 0], 10), 3); assert.equal(boxDistance([13, 14, 5], [0, 0, 0], 10), 5)
})

test('the survey lists indices that must exist and that neither database holds, heaviest cubes first', async () => {
  const id = (mc, index, cube = 1n) => String((BigInt(index) << BigInt(44 - 3 * mc)) | cube << 20n | BigInt(mc))   // a made-up address with the right mass code, cube and index
  const near = [
    {name: 'Test AB-C d1-0', id64: id(3, 0), x: 1, y: 1, z: 1}, {name: 'Test AB-C d1-5', id64: id(3, 5), x: 2, y: 2, z: 2},
    {name: 'Test XY-Z b2-0', id64: id(1, 0), x: 3, y: 3, z: 3}, {name: 'Test XY-Z b2-1', id64: id(1, 1), x: 3, y: 3, z: 3}, {name: 'Sol', id64: '10477373803', x: 0, y: 0, z: 0},
  ]
  const calls = [], edsm = {'Test AB-C d1-': [0, 2, 7], 'Alias QQ-Q d9-': [3, 4], 'Test XY-Z b2-': [0, 1]}
  const fetchImpl = async (url, init) => {
    calls.push(String(url))
    if (String(url).includes('edsm.net')) { const prefix = new URL(url).searchParams.get('systemName'); return {ok: true, json: async () => (edsm[prefix] || []).map(i => ({name: prefix + i}))} }
    const body = JSON.parse(init.body), raw = o => JSON.stringify(o).replace(/"id64":"(\d+)"/g, '"id64":$1')
    if ((body.filters.distance.max === '60' && !body.reference_system)) return {ok: true, text: async () => raw({count: near.length, results: near})}
    // The region around a cube also returns a second name for the same cube and a system from the cube next door.
    return {ok: true, text: async () => raw({count: 2, results: [{name: 'Alias QQ-Q d9-3', id64: id(3, 3), x: 0, y: 0, z: 0}, {name: 'Other ZZ-Z d1-9', id64: id(3, 9, 2n), x: 0, y: 0, z: 0}]})}
  }
  const survey = createSurvey({fetchImpl, sleep: async () => {}})
  const out = await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, jumpRange: 50})
  assert.deepEqual(out.cells.map(c => c.aliases), [['Test AB-C d1-', 'Alias QQ-Q d9-'], ['Test XY-Z b2-']])
  const d = out.cells[0]
  assert.deepEqual({mass: d.mass, size: d.size, known: d.known, highest: d.highest, missing: d.missing}, {mass: 'd', size: 80, known: 6, highest: 7, missing: [1, 6]},
    'two names for one cube share a single numbering, so an index held under either name is not missing')
  assert.deepEqual(d.names, [{index: 1, names: ['Test AB-C d1-1', 'Alias QQ-Q d9-1']}, {index: 6, names: ['Test AB-C d1-6', 'Alias QQ-Q d9-6']}])
  assert.deepEqual(out.cells[1].missing, []); assert.equal(out.totalMissing, 2); assert.equal(out.cubesSeen, 2)
  assert.ok(Number.isFinite(d.distanceLy)); assert.equal(typeof d.stars, 'string')
  const before = calls.length; await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, jumpRange: 50}); assert.equal(calls.length, before, 'cached')
  await assert.rejects(() => survey({system: null, position: null}), e => e.status === 409)
})

test('a cell is left out when either database fails, so a failure never looks like an empty database', async () => {
  const near = [{name: 'Test AB-C d1-5', id64: '3', x: 1, y: 1, z: 1}]
  const fetchImpl = async (url, init) => String(url).includes('edsm.net') ? {ok: false, status: 429, json: async () => ({})} : {ok: true, text: async () => JSON.stringify({count: 1, results: (JSON.parse(init.body).filters.distance.max === '60' && !JSON.parse(init.body).reference_system) ? near : []})}
  const out = await createSurvey({fetchImpl, sleep: async () => {}})({system: 'Home', position: [0, 0, 0], radiusLy: 60})
  assert.deepEqual(out.cells, []); assert.equal(out.failed, 1)
})

test('the handler answers for the ship', async () => {
  const handler = createBoxelSurveyHandler({journeyReader: () => ({system: 'Home', position: [1, 2, 3], routeProfile: {maxJumpRange: 55}}), survey: async q => ({q, cells: []})})
  const call = url => new Promise(resolve => { const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  const ok = await call('/cockpit/boxel-survey?radius=100'); assert.equal(ok.status, 200); assert.deepEqual(JSON.parse(ok.body).q, {system: 'Home', position: [1, 2, 3], radiusLy: 100, jumpRange: 55})
  assert.equal((await call('/cockpit/boxel-survey?radius=7')).status, 400); assert.equal((await call('/cockpit/x')).status, 'next')
})

test('EDSM is asked one cube at a time, a refusal is retried once, and answers are kept for the next run', async () => {
  const near = [{name: 'Test AB-C d1-5', id64: '3', x: 1, y: 1, z: 1}]
  let edsmCalls = 0, live = 0, peak = 0; const waits = []
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('edsm.net')) return {ok: true, text: async () => JSON.stringify({count: 1, results: (JSON.parse(init.body).filters.distance.max === '60' && !JSON.parse(init.body).reference_system) ? near : []})}
    edsmCalls++; live++; peak = Math.max(peak, live); await new Promise(r => setImmediate(r)); live--
    return edsmCalls === 1 ? {ok: false, status: 429, json: async () => ({})} : {ok: true, json: async () => [{name: 'Test AB-C d1-2'}]}
  }
  const survey = createSurvey({fetchImpl, sleep: async ms => { waits.push(ms) }})
  const out = await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60})
  assert.equal(out.failed, 0); assert.deepEqual(out.cells[0].missing, [0, 1, 3, 4]); assert.equal(edsmCalls, 2); assert.equal(peak, 1)
  assert.ok(waits.some(ms => ms >= 10000), 'waits before retrying a refusal')
  await survey({system: 'Elsewhere', position: [0, 0, 0], radiusLy: 60}); assert.equal(edsmCalls, 2, 'the cube answer is reused')
})

test('reach says whether a cube is certainly, possibly or not within one jump', () => {
  const {reach} = require('../src/service/boxel-survey')
  assert.deepEqual(reach([5, 5, 5], [0, 0, 0], 10, 20), {nearestLy: 0, farthestLy: 9, reach: 'certain', shareInRange: 100})
  const part = reach([0, 0, 0], [30, 0, 0], 40, 55); assert.equal(part.reach, 'possible'); assert.ok(part.shareInRange > 0 && part.shareInRange < 100)
  assert.equal(reach([0, 0, 0], [100, 0, 0], 10, 55).reach, 'beyond'); assert.equal(reach([0, 0, 0], [100, 0, 0], 10, null).reach, null)
})

test('scope picks the cube sizes: small cubes for certain reach, massive cubes checked name by name', async () => {
  const id = (mc, index, cube = 1n) => String((BigInt(index) << BigInt(44 - 3 * mc)) | cube << 20n | BigInt(mc))
  const near = [{name: 'Tiny AA-A a1-3', id64: id(0, 3), x: 0, y: 0, z: 0}, {name: 'Mid AA-A c1-2', id64: id(2, 2), x: 0, y: 0, z: 0}, {name: 'Sun AA-A d1-2', id64: id(3, 2), x: 0, y: 0, z: 0}, {name: 'Huge AA-A g1-4', id64: id(6, 4), x: 0, y: 0, z: 0}]
  const regions = [], lookups = []
  const fetchImpl = async (url, init) => {
    const u = String(url)
    if (u.includes('edsm.net')) return {ok: true, json: async () => []}
    if (u.includes('field_values/system_names')) { const q = new URL(u).searchParams.get('q'); lookups.push(q); return {ok: true, json: async () => ({min_max: q === 'Huge AA-A g1-1' ? [{name: 'Huge AA-A g1-1'}, {name: 'Huge AA-A g1-10'}] : [{name: q + '0'}]})} }
    const body = JSON.parse(init.body); if (!(body.filters.distance.max === '60' && !body.reference_system)) regions.push(body.filters.distance.max)
    return {ok: true, text: async () => JSON.stringify({count: 0, results: (body.filters.distance.max === '60' && !body.reference_system) ? near : []}).replace(/"id64":"(\d+)"/g, '"id64":$1')}
  }
  const survey = createSurvey({fetchImpl, sleep: async () => {}})
  const small = await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, jumpRange: 1e6, scope: 'reach'})
  assert.deepEqual(small.cells.map(c => c.mass), ['c', 'a']); assert.ok(small.cells.every(c => c.reach === 'certain'))
  assert.deepEqual((await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, jumpRange: 1, scope: 'reach'})).cells, [], 'cubes mostly out of range are left out of the one-jump list')
  assert.deepEqual((await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, scope: 'sunlike'})).cells.map(c => c.mass), ['d'])
  regions.length = 0
  const big = await survey({system: 'Home', position: [0, 0, 0], radiusLy: 60, scope: 'massive'})
  assert.deepEqual(big.cells.map(c => c.mass), ['g']); assert.deepEqual(regions, [], 'a sector-sized cube is not swept')
  assert.deepEqual(lookups, ['Huge AA-A g1-0', 'Huge AA-A g1-1', 'Huge AA-A g1-2', 'Huge AA-A g1-3'])
  assert.deepEqual(big.cells[0].missing, [0, 2, 3], 'a name Spansh holds exactly is not missing; a longer name that starts the same does not count')
  await assert.rejects(() => survey({system: 'Home', position: [0, 0, 0], scope: 'nonsense'}), e => e.status === 400)
})
