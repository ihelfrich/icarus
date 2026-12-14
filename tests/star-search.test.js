const test = require('node:test'), assert = require('node:assert/strict')
const {GROUPS, createStarSearch, createStarSearchHandler} = require('../src/service/star-search')

test('every group names real Spansh star types', () => {
  assert.ok(GROUPS.blackholes.types.includes('Black Hole')); assert.ok(GROUPS.neutron.types.includes('Neutron Star')); assert.ok(GROUPS.wolfrayet.types.length >= 5)
  for (const g of Object.values(GROUPS)) { assert.equal(typeof g.label, 'string'); assert.ok(g.types.length) }
})

test('the search finds the nearest rare stars, one row per system, with how much of each system is unscanned', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push([String(url), body])
    if (String(url).includes('/bodies/')) return {ok: true, json: async () => ({count: 4, results: [
      {name: 'Alpha B', subtype: 'Black Hole', distance: 64.2, system_name: 'Alpha', distance_to_arrival: 2000.4, is_main_star: false},
      {name: 'Alpha C', subtype: 'Neutron Star', distance: 64.2, system_name: 'Alpha', distance_to_arrival: 9000, is_main_star: false},
      {name: 'Beta', subtype: 'Black Hole', distance: 120, system_name: 'Beta', distance_to_arrival: 0, is_main_star: true},
      {name: 'Gamma A', subtype: 'Black Hole', distance: 300, system_name: 'Gamma', distance_to_arrival: 0, is_main_star: true}]})}
    return {ok: true, json: async () => ({count: 2, results: [{name: 'Alpha', body_count: 41, bodies: new Array(41).fill({})}, {name: 'Beta', body_count: 12, bodies: [{}, {}]}, {name: 'Gamma', bodies: [{}]}]})}
  }
  const search = createStarSearch({fetchImpl})
  const out = await search({system: 'Home', type: 'blackholes', jumpRange: 50})
  assert.deepEqual(calls[0][1].filters.subtype.value, GROUPS.blackholes.types); assert.equal(calls[0][1].reference_system, 'Home')
  assert.deepEqual(calls[1][1].filters.name.value, ['Alpha', 'Beta', 'Gamma'])
  assert.deepEqual(out.stars.map(s => [s.system, s.star, s.distanceLy, s.jumps, s.state, s.unscanned]), [['Alpha', 'Alpha B', 64.2, 2, 'complete', 0], ['Beta', 'Beta', 120, 3, 'partial', 10], ['Gamma', 'Gamma A', 300, 6, 'unsurveyed', null]])
  assert.deepEqual(out.stars[0].also, ['Neutron Star']); assert.equal(out.stars[0].arrivalLs, 2000); assert.equal(out.stars[1].mainStar, true)
  assert.deepEqual(out.counts, {complete: 1, partial: 1, unsurveyed: 1}); assert.equal(out.label, GROUPS.blackholes.label)
  const before = calls.length; await search({system: 'Home', type: 'blackholes', jumpRange: 50}); assert.equal(calls.length, before, 'cached')
  await assert.rejects(() => search({system: 'Home', type: 'unicorns'}), e => e.status === 400)
  await assert.rejects(() => search({system: null, type: 'neutron'}), e => e.status === 409)
  await assert.rejects(() => createStarSearch({fetchImpl: async () => ({ok: false, status: 503})})({system: 'Home', type: 'neutron'}), e => e.status === 502)
})

test('locked systems come back nearest first with what is known about each lock', async () => {
  const {createLockedSearch} = require('../src/service/star-search')
  let sent
  const fetchImpl = async (url, init) => { sent = JSON.parse(init.body); return {ok: true, json: async () => ({count: 2702, results: [{name: 'Quiet Place', distance: 881.4, known_permit: false, population: 0, x: 1, y: 2, z: 3}, {name: 'Busy Place', distance: 941, known_permit: true, population: 35314}]})} }
  const out = await createLockedSearch({fetchImpl})({system: 'Home', jumpRange: 50})
  assert.deepEqual(sent.filters, {needs_permit: {value: true}}); assert.equal(out.total, 2702)
  assert.deepEqual(out.systems, [{name: 'Quiet Place', distanceLy: 881, jumps: 18, population: 0, permitKnown: false, unexplained: true}, {name: 'Busy Place', distanceLy: 941, jumps: 19, population: 35314, permitKnown: true, unexplained: false}])
})

test('the handlers answer for the ship', async () => {
  const handler = createStarSearchHandler({journeyReader: () => ({system: 'Home', routeProfile: {maxJumpRange: 55}}), search: async q => ({q}), locked: async q => ({locked: q})})
  const call = url => new Promise(resolve => { const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  assert.deepEqual(JSON.parse((await call('/cockpit/star-search?type=neutron')).body).q, {system: 'Home', type: 'neutron', jumpRange: 55})
  assert.deepEqual(JSON.parse((await call('/cockpit/locked-systems')).body).locked, {system: 'Home', jumpRange: 55}); assert.equal((await call('/cockpit/x')).status, 'next')
})

test('searches go by position when the ship has one, so they work from a system no database knows', async () => {
  const {createLockedSearch} = require('../src/service/star-search'), sent = []
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return {ok: true, json: async () => ({count: 0, results: []})} }
  await createStarSearch({fetchImpl})({system: 'Nowhere', position: [1, 2, 3], type: 'neutron'}); await createLockedSearch({fetchImpl})({system: 'Nowhere', position: [1, 2, 3]})
  for (const body of sent) { assert.deepEqual(body.reference_coords, {x: 1, y: 2, z: 3}); assert.equal(body.reference_system, undefined) }
})
