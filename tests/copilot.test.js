const test = require('node:test'), assert = require('node:assert/strict')
const {bodyValue, starValue, readCopilot} = require('../src/service/copilot')

test('values follow the published scan formula', () => {
  assert.equal(bodyValue({PlanetClass: 'Icy body', MassEM: 0.01}), 500, 'the floor')
  const elw = {PlanetClass: 'Earthlike body', MassEM: 1, TerraformState: ''}
  assert.ok(Math.abs(bodyValue(elw) - 283582) < 5000, 'an Earth-like world scans for roughly 280,000')
  assert.ok(bodyValue(elw, {first: true}) > 2.5 * bodyValue(elw)); assert.ok(bodyValue(elw, {first: true, mapped: true}) > 3 * bodyValue(elw, {first: true}))
  assert.ok(bodyValue({PlanetClass: 'High metal content body', MassEM: 0.5, TerraformState: 'Terraformable'}) > 10 * bodyValue({PlanetClass: 'High metal content body', MassEM: 0.5, TerraformState: ''}))
  assert.ok(starValue({StarType: 'N', StellarMass: 1.4}) > 15 * starValue({StarType: 'K', StellarMass: 0.7}))
})

const T = n => `2026-12-14T09:${String(n).padStart(2, '0')}:00Z`
const flight = [
  {timestamp: T(0), event: 'FSDJump', StarSystem: 'Old Place', SystemAddress: 1},
  {timestamp: T(1), event: 'Scan', ScanType: 'AutoScan', BodyName: 'Old Place', BodyID: 0, StarSystem: 'Old Place', SystemAddress: 1, DistanceFromArrivalLS: 0, StarType: 'M', StellarMass: 0.4, WasDiscovered: true, WasMapped: false},
  {timestamp: T(2), event: 'FSDJump', StarSystem: 'New Place', SystemAddress: 2},
  {timestamp: T(3), event: 'Scan', ScanType: 'AutoScan', BodyName: 'New Place A', BodyID: 1, StarSystem: 'New Place', SystemAddress: 2, DistanceFromArrivalLS: 0, StarType: 'G', StellarMass: 1, WasDiscovered: false, WasMapped: false},
  {timestamp: T(4), event: 'FSSDiscoveryScan', Progress: 0.3, BodyCount: 4, NonBodyCount: 2, SystemAddress: 2},
  {timestamp: T(5), event: 'Scan', ScanType: 'Detailed', BodyName: 'New Place A 1', BodyID: 2, Parents: [{Star: 1}], StarSystem: 'New Place', SystemAddress: 2, DistanceFromArrivalLS: 800, PlanetClass: 'Water world', TerraformState: 'Terraformable', MassEM: 1.2, Landable: false, Atmosphere: 'thick nitrogen atmosphere', SurfaceGravity: 11, SurfaceTemperature: 290, WasDiscovered: false, WasMapped: false},
  {timestamp: T(6), event: 'Scan', ScanType: 'Detailed', BodyName: 'New Place A 2', BodyID: 3, Parents: [{Star: 1}], StarSystem: 'New Place', SystemAddress: 2, DistanceFromArrivalLS: 1500, PlanetClass: 'Rocky body', TerraformState: '', MassEM: 0.05, Landable: true, Atmosphere: 'thin carbon dioxide atmosphere', SurfaceGravity: 1.96, SurfaceTemperature: 190, WasDiscovered: false, WasMapped: false, WasFootfalled: false},
  {timestamp: T(7), event: 'FSSBodySignals', BodyName: 'New Place A 2', BodyID: 3, SystemAddress: 2, Signals: [{Type: '$SAA_SignalType_Biological;', Type_Localised: 'Biological', Count: 2}, {Type: '$SAA_SignalType_Geological;', Count: 1}]},
  {timestamp: T(8), event: 'Scan', ScanType: 'Detailed', BodyName: 'New Place A Belt Cluster 1', BodyID: 9, StarSystem: 'New Place', SystemAddress: 2, WasDiscovered: false},
  {timestamp: T(9), event: 'FSDTarget', Name: 'Next Place', StarClass: 'F', RemainingJumpsInRoute: 3},
]

test('the copilot reads the system you are in from the journal', () => {
  const s = readCopilot(flight, {predicted: name => name === 'New Place' ? {known: 0.6} : null})
  assert.equal(s.system, 'New Place'); assert.equal(s.verdict, 'untouched'); assert.equal(s.predicted, true)
  assert.deepEqual([s.bodyCount, s.scanned, s.remaining], [4, 3, 1]); assert.equal(s.allFound, false)
  assert.deepEqual(s.bodies.map(b => b.name), ['A 1', 'A 2', 'A'], 'most valuable first, stars last')
  const [water, rock] = s.bodies
  assert.equal(water.kind, 'Water world'); assert.equal(water.terraformable, true); assert.equal(water.first, true); assert.equal(water.worthMapping, true); assert.ok(water.mapValue > water.value)
  assert.equal(rock.landable, true); assert.equal(rock.bio, 2); assert.equal(rock.geo, 1); assert.equal(rock.footfallOpen, true); assert.ok(rock.species.length > 0, 'species predicted from atmosphere, gravity and temperature')
  assert.ok(rock.species.every(g => g.value > 0 && typeof g.genus === 'string')); assert.ok(rock.bioValue > 0)
  assert.deepEqual(s.next, {name: 'Next Place', starClass: 'F', jumpsLeft: 3})
  assert.equal(s.carrying.bodies, 4); assert.equal(s.carrying.systems, 2); assert.equal(s.carrying.firsts, 3); assert.ok(s.carrying.value > water.value)
  assert.deepEqual(s.record, {tested: 1, untouched: 1, results: [{name: 'New Place', known: 0.6, untouched: true}]})
})

test('mapping, selling and dying change what the copilot reports', () => {
  const mapped = readCopilot([...flight, {timestamp: T(10), event: 'SAAScanComplete', BodyName: 'New Place A 1', BodyID: 2, SystemAddress: 2}, {timestamp: T(11), event: 'FSSAllBodiesFound', SystemAddress: 2, Count: 4}])
  assert.equal(mapped.bodies.find(b => b.name === 'A 1').mapped, true); assert.equal(mapped.bodies.find(b => b.name === 'A 1').worthMapping, false); assert.equal(mapped.allFound, true)
  assert.ok(mapped.carrying.value > readCopilot(flight).carrying.value)
  assert.equal(readCopilot([...flight, {timestamp: T(12), event: 'MultiSellExplorationData', Discovered: [{SystemName: 'New Place'}, {SystemName: 'Old Place'}]}]).carrying.value, 0)
  const dead = readCopilot([...flight, {timestamp: T(12), event: 'Died'}]); assert.equal(dead.carrying.value, 0); assert.equal(dead.carrying.lost > 0, true)
  const old = readCopilot(flight.slice(0, 2)); assert.equal(old.verdict, 'visited'); assert.equal(old.predicted, false); assert.deepEqual(old.record, {tested: 0, untouched: 0, results: []})
  assert.equal(readCopilot([]).system, null)
})
