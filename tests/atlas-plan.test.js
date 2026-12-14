const test = require('node:test'), assert = require('node:assert/strict')
const {progress, restore} = require('../src/client/public/atlas-plan')

const stops = [{system: 'Sol', jumps: 0}, {system: 'Alpha', jumps: 3}, {system: 'Beta', jumps: 2}, {system: 'Colonia', jumps: 4}]

test('progress finds the ship on the route and what remains', () => {
  assert.deepEqual(progress(stops, 'alpha'), {at: 1, next: 2, jumpsLeft: 6, done: false})
  assert.deepEqual(progress(stops, 'Sol'), {at: 0, next: 1, jumpsLeft: 9, done: false})
})

test('arriving at the last stop finishes the route', () => {
  assert.deepEqual(progress(stops, 'Colonia'), {at: 3, next: null, jumpsLeft: 0, done: true})
})

test('between stops the last stop reached is remembered', () => {
  assert.deepEqual(progress(stops, 'Somewhere Else', 1), {at: 1, next: 2, jumpsLeft: 6, done: false})
  assert.deepEqual(progress(stops, 'Somewhere Else'), {at: -1, next: 0, jumpsLeft: 9, done: false})
})

test('a revisited system counts as the furthest stop reached, never a step back', () => {
  const loop = [{system: 'A', jumps: 0}, {system: 'B', jumps: 1}, {system: 'A', jumps: 1}]
  assert.equal(progress(loop, 'A', 1).at, 2)
  assert.equal(progress(loop, 'A').at, 0)
})

test('a saved route is restored only when it is well formed and recent', () => {
  const plan = {type: 'neutron', stops: [{system: 'Sol', position: [0, 0, 0], jumps: 0, bodies: []}], plannedAt: '2026-12-13T00:00:00Z'}
  const now = Date.parse('2026-12-14T00:00:00Z')
  assert.equal(restore(JSON.stringify({plan, reached: 0}), now).plan.stops.length, 1)
  assert.equal(restore('{not json', now), null)
  assert.equal(restore(JSON.stringify({plan: {type: 'neutron', stops: [{system: 'Sol', position: [0, 'x', 0]}]}}), now), null)
  assert.equal(restore(JSON.stringify({plan, reached: 0}), Date.parse('2027-02-01T00:00:00Z')), null)
  assert.equal(restore(null, now), null)
})

test('trade alerts fire once per trade that clears the threshold', () => {
  const {tradeAlerts} = require('../src/client/public/atlas-plan')
  const pair = (commodity, gross, s, b) => ({commodity, gross, seller: {marketId: s}, buyer: {marketId: b}})
  const pairs = [pair('gold', 1500000, 1, 2), pair('tea', 400000, 1, 2), pair('silver', 2000000, 3, 4)]
  const seen = new Set()
  assert.deepEqual(tradeAlerts(pairs, 1000000, seen).map(p => p.commodity), ['silver', 'gold'])
  assert.deepEqual(tradeAlerts(pairs, 1000000, seen), [])
  assert.deepEqual(tradeAlerts([...pairs, pair('gold', 1200000, 5, 2)], 1000000, seen).map(p => p.seller.marketId), [5])
})
