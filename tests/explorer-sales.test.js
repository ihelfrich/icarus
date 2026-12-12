'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {deriveExplorer} = require('../src/service/explorer')

test('separates sold system data from explicitly named first-discovered bodies', () => {
  const events = [
    {event: 'LoadGame', FID: 'one'},
    {event: 'Location', StarSystem: 'A', SystemAddress: 1, StarPos: [0, 0, 0]},
    {event: 'Scan', BodyName: 'A 1', SystemAddress: 1, PlanetClass: 'Water world', WasDiscovered: false, WasMapped: false},
    {event: 'Scan', BodyName: 'A 2', SystemAddress: 1, PlanetClass: 'Earthlike body', WasDiscovered: true, WasMapped: true},
    {event: 'SAAScanComplete', BodyName: 'A 1', SystemAddress: 1},
    {event: 'Location', StarSystem: 'B', SystemAddress: 2, StarPos: [1, 0, 0]},
    {event: 'MultiSellExplorationData', Discovered: [{SystemName: 'B', NumBodies: 10}], Bonus: 100, TotalEarnings: 1000},
    {event: 'SellExplorationData', Systems: ['A'], Discovered: ['A 1'], Bonus: 200, TotalEarnings: 2000},
    {event: 'Location', StarSystem: 'A', SystemAddress: 1, StarPos: [0, 0, 0]}
  ]
  const data = deriveExplorer(events)
  const a = data.systems.find(row => row.name === 'A')
  const b = data.systems.find(row => row.name === 'B')
  assert.deepEqual(data.sales, {events: 2, systems: 2, receipts: 3000, unpricedEvents: 0, firstDiscoveryBonus: 300})
  assert.equal(data.totals.confirmed, 1)
  assert.equal(a.confirmed, 1)
  assert.equal(b.confirmed, 0)
  assert.equal(a.soldData, true)
  assert.equal(b.soldData, true)
  assert.equal(a.mapped, 1)
  assert.equal(a.priority.find(body => body.name === 'A 2').mappedPrior, true)
  assert.equal(data.currentSurvey.bodies.find(body => body.name === 'A 2').mappedByCommander, false)
})

test('does not treat a MultiSell system listing as body-first credit', () => {
  const data = deriveExplorer([
    {event: 'Location', StarSystem: 'B', SystemAddress: 2},
    {event: 'Scan', BodyName: 'B 1', SystemAddress: 2, WasDiscovered: false},
    {event: 'MultiSellExplorationData', Discovered: [{SystemName: 'B', NumBodies: 1}], Bonus: 0, TotalEarnings: 50}
  ])
  assert.equal(data.systems[0].soldData, true)
  assert.equal(data.systems[0].candidates, 1)
  assert.equal(data.systems[0].confirmed, 0)
  assert.equal(data.totals.confirmed, 0)
})
