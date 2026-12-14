const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {deriveTravel, createTravelReader} = require('../src/service/travel-history')

const jump = (t, name, pos, extra = {}) => ({timestamp: t, event: 'FSDJump', StarSystem: name, StarPos: pos, JumpDist: 10, ...extra})
const line = e => JSON.stringify(e) + '\r\n'

test('visits are counted per system and the path breaks where the ship was moved without jumping', () => {
  const t = deriveTravel([
    {timestamp: '2026-01-01T00:00:00Z', event: 'Location', StarSystem: 'Sol', StarPos: [0, 0, 0]},
    jump('2026-01-01T00:10:00Z', 'Alpha', [3, 4, 0], {JumpDist: 5}),
    jump('2026-01-01T00:20:00Z', 'Sol', [0, 0, 0], {JumpDist: 5}),
    {timestamp: '2026-01-02T00:00:00Z', event: 'Location', StarSystem: 'Colonia', StarPos: [-9530, -910, 19808]},
    {timestamp: '2026-01-02T00:30:00Z', event: 'CarrierJump', StarSystem: 'Far', StarPos: [-9500, -910, 19808]},
    {timestamp: '2026-01-02T00:40:00Z', event: 'Scan', BodyName: 'Far 1', WasDiscovered: false, PlanetClass: 'Water world', StarSystem: 'Far'},
    {timestamp: '2026-01-02T00:41:00Z', event: 'Scan', BodyName: 'Far 1', WasDiscovered: false, PlanetClass: 'Water world', StarSystem: 'Far'},
    {timestamp: '2026-01-02T00:42:00Z', event: 'Scan', BodyName: 'Far 2', WasDiscovered: true, StarSystem: 'Far'},
  ])
  assert.equal(t.systems.length, 4)
  const sol = t.systems.find(s => s.name === 'Sol')
  assert.deepEqual([sol.visits, sol.firstAt, sol.lastAt], [2, '2026-01-01T00:00:00Z', '2026-01-01T00:20:00Z'])
  assert.deepEqual(t.paths.map(p => p.length), [3, 2])
  assert.deepEqual(t.totals, {jumps: 2, carrierJumps: 1, systems: 4, distanceLy: 10, farthestFromSolLy: Math.round(Math.hypot(-9530, -910, 19808)), firstDiscoveries: 1, since: '2026-01-01T00:00:00Z'})
  assert.equal(t.systems.find(s => s.name === 'Far').firstDiscoveries, 1)
})

test('a different commander on the same machine starts a separate record', () => {
  const t = deriveTravel([
    {timestamp: '2026-01-01T00:00:00Z', event: 'LoadGame', FID: 'F1'},
    jump('2026-01-01T00:10:00Z', 'Alpha', [3, 4, 0]),
    {timestamp: '2026-02-01T00:00:00Z', event: 'LoadGame', FID: 'F2'},
    jump('2026-02-01T00:10:00Z', 'Beta', [9, 9, 9]),
  ])
  assert.deepEqual(t.systems.map(s => s.name), ['Beta'])
})

test('the reader scans every journal once, then only what was appended', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'travel-'))
  fs.writeFileSync(path.join(dir, 'Journal.2026-01-01T000000.01.log'), line(jump('2026-01-01T00:10:00Z', 'Alpha', [3, 4, 0])) + line({timestamp: 'x', event: 'Music'}))
  fs.writeFileSync(path.join(dir, 'Journal.2026-01-02T000000.01.log'), line(jump('2026-01-02T00:10:00Z', 'Beta', [6, 8, 0])) + '{"timestamp":"2026-01-02T00:20:00Z","event":"FSDJ')
  fs.writeFileSync(path.join(dir, 'Status.json'), '{}')
  const read = createTravelReader(dir)
  assert.equal(read().totals.jumps, 2)
  fs.appendFileSync(path.join(dir, 'Journal.2026-01-02T000000.01.log'), 'ump","StarSystem":"Gamma","StarPos":[9,12,0],"JumpDist":5}\r\n')
  const again = read()
  assert.equal(again.totals.jumps, 3)
  assert.deepEqual(again.paths[0].map(p => p.name), ['Alpha', 'Beta', 'Gamma'])
})
