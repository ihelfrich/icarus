const test = require('node:test'), assert = require('node:assert/strict')
const {buildBrief, createBrief, worth} = require('../src/service/arrival-brief')

const journey = {system: 'Alpha', position: [10, 0, 0], positionObservedAt: '2026-12-13T00:00:00Z', loaded: true,
  fuel: {main: 20, capacity: 32, hasScoop: true}, route: [{system: 'Beta', star: 'K', scoopable: true, distance: 14.2, jump: 1}], destination: 'Omega', remainingJumps: 6}
const bodies = {known: true, reportedBodyCount: 5, bodies: [
  {name: 'Alpha', isStar: true, class: 'K (Yellow-Orange) Star', distanceLs: 0},
  {name: 'Alpha 1', isStar: false, class: 'Earth-like world', distanceLs: 800, terraformable: false},
  {name: 'Alpha 2', isStar: false, class: 'High metal content world', distanceLs: 1200, terraformable: true},
  {name: 'Alpha 3', isStar: false, class: 'Icy body', distanceLs: 3000, terraformable: false},
  {name: 'Alpha 4', isStar: false, class: 'Water world', distanceLs: 250000, terraformable: false}]}
const stations = [
  {name: 'Hub', system: 'Alpha', pad: 3, type: 'Coriolis', updatedAt: '2026-12-12T20:00:00Z', carrier: false, position: [10, 0, 0]},
  {name: 'K7Q-BQZ', system: 'Alpha', pad: 3, type: 'FleetCarrier', updatedAt: '2026-12-12T23:00:00Z', carrier: true, position: [10, 0, 0]},
  {name: 'Elsewhere', system: 'Gamma', pad: 2, type: 'Outpost', updatedAt: '2026-12-12T23:00:00Z', carrier: false, position: [14, 0, 0]}]
const lanes = [{from: [10, 0, 0], to: [40, 0, 0], weight: 3, neutron: false}, {from: [16, 0, 0], to: [300, 0, 0], weight: 9, neutron: true}]

test('worth ranks the valuable body classes and ignores the rest', () => {
  assert.ok(worth({class: 'Earth-like world'}).value > worth({class: 'Water world'}).value)
  assert.ok(worth({class: 'Water world', terraformable: true}).value > worth({class: 'Water world'}).value)
  assert.ok(worth({class: 'High metal content world', terraformable: true}).value > 0)
  assert.equal(worth({class: 'Icy body'}), null)
  assert.equal(worth({class: 'High metal content world'}), null)
})

test('the brief names the star, fuel, bodies worth scanning, ports here and nearby lanes', () => {
  const b = buildBrief({journey, bodies, stations, lanes})
  assert.equal(b.system, 'Alpha')
  assert.deepEqual(b.star, {class: 'K (Yellow-Orange) Star', scoopable: true})
  assert.deepEqual(b.fuel, {main: 20, capacity: 32, hasScoop: true})
  assert.equal(b.bodies.known, true)
  assert.equal(b.bodies.reported, 5)
  assert.deepEqual(b.bodies.worth.map(x => x.name), ['Alpha 1', 'Alpha 2', 'Alpha 4'])
  assert.equal(b.bodies.worth[0].short, '1')
  assert.equal(b.bodies.worth[2].far, true)
  assert.ok(b.bodies.estimatedValue > 1500000)
  assert.deepEqual(b.ports.map(p => p.name), ['Hub'])
  assert.equal(b.carriers, 1)
  assert.equal(b.docked, null)
  assert.equal(buildBrief({journey: {...journey, station: 'Hub'}, bodies, stations, lanes}).docked, 'Hub')
  assert.equal(b.lanes.count, 2)
  assert.equal(b.lanes.neutron.distanceLy, 6)
  assert.deepEqual(b.next, {system: 'Beta', star: 'K', scoopable: true, distance: 14.2, remainingJumps: 6, destination: 'Omega'})
})

test('an uncharted or unreachable body report is said plainly, never guessed', () => {
  const unknown = buildBrief({journey, bodies: {known: false, bodies: []}, stations: [], lanes: []})
  assert.deepEqual(unknown.bodies, {known: false, reported: null, worth: [], estimatedValue: 0})
  assert.equal(unknown.star, null)
  const offline = buildBrief({journey, bodies: null, stations: [], lanes: []})
  assert.equal(offline.bodies, null)
  assert.equal(offline.lanes.neutron, null)
})

test('the brief is fetched once per system and survives a body lookup failure', async () => {
  let calls = 0, fail = true
  const brief = createBrief({journeyReader: () => journey, store: {stationsNear: () => stations, lanesNear: () => lanes},
    bodiesLookup: async () => { calls++; if (fail) throw new Error('cooldown'); return bodies }})
  const first = await brief()
  assert.equal(first.bodies, null)
  assert.equal(first.ports.length, 1)
  fail = false
  const second = await brief()
  assert.equal(second.bodies.reported, 5)
  await brief()
  assert.equal(calls, 2)
})

test('no recorded position gives a 409, not an empty brief', async () => {
  const brief = createBrief({journeyReader: () => ({system: null, position: null}), store: {stationsNear: () => [], lanesNear: () => []}, bodiesLookup: async () => bodies})
  await assert.rejects(brief(), e => e.status === 409)
})
