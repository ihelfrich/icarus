const test = require('node:test'), assert = require('node:assert/strict')
const {SPECIES, candidates, appraise, plan, createPlanner, createExobioHandler, ASSUMPTIONS} = require('../src/service/exobio')

const kinds = [
  {name: 'Alpha One', genus: 'Alpha', value: 10e6, count: 900, bodies: ['Icy body'], atmos: ['Thin Neon'], stars: ['M (Red dwarf) Star'], gravity: [0.1, 0.6], temperature: [20, 60]},
  {name: 'Alpha Two', genus: 'Alpha', value: 2e6, count: 100, bodies: ['Icy body'], atmos: ['Thin Neon'], stars: ['M (Red dwarf) Star'], gravity: [0.1, 0.6], temperature: [20, 60]},
  {name: 'Beta One', genus: 'Beta', value: 1e6, count: 5000, bodies: ['Icy body', 'Rocky body'], atmos: ['Thin Neon', 'No atmosphere'], stars: [], gravity: [0.02, 1], temperature: [20, 500]},
  {name: 'Gamma Hot', genus: 'Gamma', value: 19e6, count: 50, bodies: ['High metal content world'], atmos: ['Thin Ammonia'], stars: [], gravity: [0.04, 0.6], temperature: [150, 450]}
]
const body = (extra = {}) => ({name: 'Sys 1', system_name: 'Sys', subtype: 'Icy body', atmosphere: 'Thin Neon', gravity: 0.46, surface_temperature: 34, distance: 12, distance_to_arrival: 1800, x: 12, y: 0, z: 0,
  parents: [{type: 'Null'}, {type: 'Star', subtype: 'M (Red dwarf) Star'}], signals: [{name: 'Biological', count: 1}], ...extra})

test('candidates are the species whose habitat fits the body', () => {
  assert.deepEqual(candidates(body(), kinds).map(s => s.name), ['Alpha One', 'Alpha Two', 'Beta One'])
  assert.deepEqual(candidates(body({surface_temperature: 300}), kinds).map(s => s.name), ['Beta One'])
  assert.deepEqual(candidates(body({atmosphere: null, subtype: 'Rocky body'}), kinds).map(s => s.name), ['Beta One'])
  assert.deepEqual(candidates(body({parents: [{type: 'Star', subtype: 'F (White) Star'}]}), kinds).map(s => s.name), ['Beta One'], 'a listed parent star must match')
})

test('a body holds one species per genus, so two signals mean two genera', () => {
  const a = appraise(body({signals: [{name: 'Biological', count: 2}]}), kinds)
  assert.equal(a.signals, 2)
  assert.equal(a.best, 11e6, 'best case is the richest species of each of two genera')
  assert.equal(a.floor, 3e6)
  assert.equal(a.typical, Math.round(0.9 * 10e6 + 0.1 * 2e6) + 1e6, 'typical weights each genus by how often its species are seen')
  assert.deepEqual(a.likely.map(g => g.genus), ['Alpha', 'Beta'])
})

test('one signal takes the genus seen most often as typical', () => {
  const a = appraise(body(), kinds)
  assert.equal(a.typical, 1e6); assert.equal(a.best, 10e6); assert.equal(a.floor, 1e6)
})

test('species already reported on the body count at face value', () => {
  const a = appraise(body({signals: [{name: 'Biological', count: 2}], landmarks: [{type: 'Alpha', subtype: 'Alpha Two', value: 2e6}, {type: 'Alpha', subtype: 'Alpha Two', value: 2e6}]}), kinds)
  assert.deepEqual(a.known, [{name: 'Alpha Two', genus: 'Alpha', value: 2e6}])
  assert.deepEqual(appraise(body({landmarks: [{type: 'Alpha', subtype: 'Alpha Two', value: 2e6}]}), kinds).likely, [], 'nothing is left to predict once every signal is explained')
  assert.equal(a.typical, 3e6, 'the second signal is predicted from the other genera only'); assert.equal(a.best, 3e6)
})

test('geological features reported on a body are not species, and common habitats outweigh rare ones', () => {
  const a = appraise(body({landmarks: [{type: 'Fumarole', subtype: 'Silicate Vapour Fumarole', value: 0}, {type: 'Gas Vent', subtype: 'Sulphur Dioxide Gas Vent', value: 5000}]}), kinds)
  assert.deepEqual(a.known, [])
  const counted = [{...kinds[0], atmos: {'Thin Neon': 10}, bodies: {'Icy body': 10}}, {...kinds[2], atmos: {'Thin Neon': 2, 'No atmosphere': 4998}, bodies: {'Icy body': 5000}}]
  assert.equal(appraise(body(), counted).typical, 10e6, 'Beta is common overall but rare under thin neon')
})

test('a body with no biological signal is not worth a landing', () => {
  assert.equal(appraise(body({signals: [{name: 'Geological', count: 3}]}), kinds), null)
})

test('the plan groups bodies by system and ranks systems by credits per minute', () => {
  const near = body({name: 'Near 1', system_name: 'Near', distance: 10})
  const rich = body({name: 'Rich 2', system_name: 'Rich', distance: 40, signals: [{name: 'Biological', count: 2}]}), rich2 = body({name: 'Rich 3', system_name: 'Rich', distance: 40, signals: [{name: 'Biological', count: 2}]})
  const far = body({name: 'Far B 9', system_name: 'Far', distance: 10, distance_to_arrival: 250000})
  const out = plan({bodies: [far, near, rich, rich2], jumpRange: 50, species: kinds})
  assert.deepEqual(out.systems.map(s => s.system), ['Rich', 'Near', 'Far'])
  const [first] = out.systems
  assert.equal(first.bodies.length, 2); assert.equal(first.typical, 2 * 10.2e6); assert.equal(first.jumps, 1)
  assert.ok(first.minutes > 0 && first.perHour === Math.round(first.typical / first.minutes * 60))
  assert.ok(out.systems[2].minutes > out.systems[1].minutes, 'a long supercruise costs time')
  assert.equal(out.assumptions, ASSUMPTIONS)
})

test('a short jump range means more jumps', () => {
  const out = plan({bodies: [body({distance: 40})], jumpRange: 15, species: kinds})
  assert.equal(out.systems[0].jumps, 3)
})

test('the planner asks Spansh for landable bodies with biology around the ship and reuses the answer', async () => {
  const calls = []
  const fetchImpl = async (url, options) => { calls.push({url, body: JSON.parse(options.body)}); return {ok: true, json: async () => ({count: 1, results: [body()]})} }
  let clock = 1000
  const planner = createPlanner({fetchImpl, now: () => clock, species: kinds})
  const out = await planner.find({position: [1, 2, 3], radiusLy: 60, jumpRange: 50})
  assert.equal(calls.length, 1); assert.match(calls[0].url, /^https:\/\/spansh\.co\.uk\/api\/bodies\/search$/)
  assert.deepEqual(calls[0].body.reference_coords, {x: 1, y: 2, z: 3})
  assert.deepEqual(calls[0].body.filters.distance, {min: '0', max: '60'}); assert.deepEqual(calls[0].body.filters.is_landable, {value: true})
  assert.equal(out.known, 1); assert.equal(out.systems.length, 1); assert.equal(out.radiusLy, 60)
  await planner.find({position: [1, 2, 3], radiusLy: 60, jumpRange: 50}); assert.equal(calls.length, 1, 'cached for ten minutes')
  clock += 11 * 60e3; await planner.find({position: [1, 2, 3], radiusLy: 60, jumpRange: 50}); assert.equal(calls.length, 2)
})

test('the planner reads further pages up to its limit and says when the list is cut', async () => {
  let page = 0
  const fetchImpl = async () => ({ok: true, json: async () => ({count: 900, results: Array.from({length: 100}, (_, i) => body({name: `B ${page}-${i}`, system_name: `S${page++ && page}-${i}`}))})})
  const out = await createPlanner({fetchImpl, species: kinds, maxPages: 2}).find({position: [0, 0, 0], radiusLy: 100, jumpRange: 50})
  assert.equal(out.fetched, 200); assert.equal(out.known, 900); assert.equal(out.truncated, true)
})

test('a failed lookup is reported, not shown as an empty sky', async () => {
  const planner = createPlanner({fetchImpl: async () => ({ok: false, status: 503}), species: kinds})
  await assert.rejects(planner.find({position: [0, 0, 0], radiusLy: 60, jumpRange: 50}), e => e.statusCode === 502 && /Spansh/.test(e.message))
  await assert.rejects(planner.find({position: null, radiusLy: 60, jumpRange: 50}), e => e.statusCode === 409)
})

test('the shipped species table knows the high-value species and where they live', () => {
  const tectonicas = SPECIES.find(s => s.name === 'Stratum Tectonicas')
  assert.equal(tectonicas.value, 19010800); assert.deepEqual(Object.keys(tectonicas.bodies), ['High metal content world']); assert.ok(tectonicas.atmos['Thin Oxygen'] > 0)
  assert.ok(SPECIES.length > 100 && SPECIES.every(s => s.genus && s.value > 0 && s.gravity[0] <= s.gravity[1]))
})

const call = (handler, url, method = 'GET') => new Promise(resolve => {
  const res = {headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v }, writeHead(code) { this.statusCode = code }, end(text) { resolve({status: this.statusCode, body: text ? JSON.parse(text) : null}) }}
  handler({url, method}, res, () => resolve({passed: true}))
})

test('the endpoint plans around the recorded ship position with the ship\'s jump range', async () => {
  const asked = []
  const planner = {find: async q => { asked.push(q); return {systems: [], radiusLy: q.radiusLy} }}
  const handler = createExobioHandler({journeyReader: () => ({system: 'Here', position: [1, 2, 3], routeProfile: {maxJumpRange: 54.99}}), planner})
  const ok = await call(handler, '/cockpit/exobio?radius=100')
  assert.equal(ok.status, 200); assert.equal(ok.body.system, 'Here'); assert.deepEqual(asked[0], {position: [1, 2, 3], radiusLy: 100, jumpRange: 54.99})
  assert.equal((await call(handler, '/cockpit/exobio?radius=5000')).status, 400)
  assert.equal((await call(handler, '/cockpit/exobio', 'POST')).status, 405)
  assert.equal((await call(handler, '/cockpit/other')).passed, true)
  const down = createExobioHandler({journeyReader: () => ({position: [1, 2, 3]}), planner: {find: async () => { throw Object.assign(new Error('Spansh did not answer'), {statusCode: 502}) }}})
  const bad = await call(down, '/cockpit/exobio'); assert.equal(bad.status, 502); assert.match(bad.body.error, /Spansh/)
})
