const test = require('node:test'), assert = require('node:assert/strict')
const {createPlanner, normalize} = require('../src/service/spansh-routes')

// Shapes recorded from spansh.co.uk on 2026-12-13.
const NEUTRON = {status: 'ok', state: 'completed', result: {source_system: 'Sol', destination_system: 'Colonia', distance: 22000.47, total_jumps: 238, system_jumps: [
  {distance_jumped: 0, distance_left: 22000.47, jumps: 0, neutron_star: false, system: 'Sol', x: 0, y: 0, z: 0},
  {distance_jumped: 696.68, distance_left: 21357.38, jumps: 18, neutron_star: true, system: "Joseph's Lighthouse", x: -457.15625, y: 152.4375, z: 503.125},
  {distance_jumped: 196.33, distance_left: 0, jumps: 2, neutron_star: false, system: 'Colonia', x: -9530.5, y: -910.28125, z: 19808.125}]}}
const RICHES = {status: 'ok', state: 'completed', result: [
  {bodies: [], jumps: 0, name: 'Start', x: 0, y: 0, z: 0},
  {jumps: 1, name: 'M7 Sector WJ-R d4-20', x: 160.25, y: -188.125, z: 1138.6875, bodies: [
    {distance_to_arrival: 3321.5, estimated_mapping_value: 648127, estimated_scan_value: 149567, is_terraformable: true, name: 'M7 Sector WJ-R d4-20 B 8', subtype: 'High metal content world', type: 'Planet'},
    {distance_to_arrival: 3322.1, estimated_mapping_value: 644225, estimated_scan_value: 148667, is_terraformable: true, name: 'M7 Sector WJ-R d4-20 B 9', subtype: 'High metal content world', type: 'Planet'}]}]}

function fakeSpansh(result, {queuedPolls = 1, submitStatus = 200, submitBody = {job: 'J1', status: 'queued'}} = {}) {
  const calls = []
  let polls = 0
  const fetchImpl = async (url, opts = {}) => {
    calls.push({url: String(url), method: opts.method || 'GET', body: opts.body ? String(opts.body) : null})
    const json = body => ({ok: true, status: 200, json: async () => body})
    if (opts.method === 'POST') return {ok: submitStatus === 200, status: submitStatus, json: async () => submitBody}
    return json(polls++ < queuedPolls ? {status: 'queued'} : result)
  }
  return {fetchImpl, calls}
}
const planner = spansh => createPlanner({fetchImpl: spansh.fetchImpl, sleep: async () => {}, now: () => 1000})

test('a neutron route is normalized to stops with positions, jumps and totals', () => {
  const r = normalize('neutron', NEUTRON.result)
  assert.deepEqual([r.from, r.to, r.totalJumps, r.distanceLy, r.stops.length], ['Sol', 'Colonia', 238, 22000.5, 3])
  assert.deepEqual(r.stops[1], {system: "Joseph's Lighthouse", position: [-457.15625, 152.4375, 503.125], jumps: 18, distanceLy: 696.7, neutron: true, bodies: [], value: 0})
})

test('Spansh sometimes names the endpoints as objects; the route still carries plain names', () => {
  const r = normalize('neutron', {...NEUTRON.result, source_system: {name: 'Sol', x: 0, y: 0, z: 0}, destination_system: {name: 'Colonia'}})
  assert.deepEqual([r.from, r.to], ['Sol', 'Colonia'])
})

test('a riches route carries each body with its mapping value, and the totals add up', () => {
  const r = normalize('riches', RICHES.result)
  assert.equal(r.totalValue, 648127 + 644225)
  assert.equal(r.totalJumps, 1)
  assert.deepEqual(r.stops[1].bodies[0], {name: 'M7 Sector WJ-R d4-20 B 8', short: 'B 8', class: 'High metal content world', terraformable: true, distanceLs: 3322, value: 648127})
  assert.equal(r.stops[1].value, 648127 + 644225)
})

test('planning submits the job, waits while it is queued, and caches the answer', async () => {
  const spansh = fakeSpansh(NEUTRON)
  const plan = planner(spansh)
  const r = await plan({type: 'neutron', from: 'Sol', to: 'Colonia', range: 44.4})
  assert.equal(r.totalJumps, 238)
  assert.equal(spansh.calls[0].method, 'POST')
  assert.ok(spansh.calls[0].url.endsWith('/api/route'))
  assert.match(spansh.calls[0].body, /from=Sol&to=Colonia/)
  assert.match(spansh.calls[0].body, /range=44.4/)
  assert.equal(spansh.calls.filter(c => c.method === 'GET').length, 2)
  await plan({type: 'neutron', from: 'sol', to: 'colonia', range: 44.4})
  assert.equal(spansh.calls.filter(c => c.method === 'POST').length, 1)
})

test('riches planning posts to the riches service with radius and minimum value', async () => {
  const spansh = fakeSpansh(RICHES)
  const r = await planner(spansh)({type: 'riches', from: 'Sol', range: 30, radius: 80, minValue: 500000})
  assert.equal(r.type, 'riches')
  assert.ok(spansh.calls[0].url.endsWith('/api/riches/route'))
  assert.match(spansh.calls[0].body, /radius=80/)
  assert.match(spansh.calls[0].body, /min_value=500000/)
})

test("Spansh's own refusal reaches the commander as a 400 with its message", async () => {
  const spansh = fakeSpansh(null, {submitStatus: 400, submitBody: {error: 'Could not find starting system'}})
  await assert.rejects(planner(spansh)({type: 'neutron', from: 'Nowhere', to: 'Colonia', range: 40}), e => e.status === 400 && /starting system/.test(e.message))
})

test('bad requests never reach Spansh', async () => {
  const spansh = fakeSpansh(NEUTRON)
  const plan = planner(spansh)
  for (const bad of [{type: 'neutron', from: 'Sol', range: 40}, {type: 'neutron', from: '', to: 'X', range: 40}, {type: 'neutron', from: 'Sol', to: 'X', range: 0}, {type: 'warp', from: 'Sol', to: 'X', range: 40}, {type: 'riches', from: 'Sol', range: 40, radius: 5000}])
    await assert.rejects(plan(bad), e => e.status === 400)
  assert.equal(spansh.calls.length, 0)
})

test('a job that never finishes gives up with a 504', async () => {
  const spansh = fakeSpansh(NEUTRON, {queuedPolls: 1000})
  await assert.rejects(planner(spansh)({type: 'neutron', from: 'Sol', to: 'Colonia', range: 40}), e => e.status === 504)
})
