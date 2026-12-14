const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {openStore, resolveCacheDir} = require('../src/service/galaxy-store')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'galaxy-store-'))
const day = 86400000, T = Date.parse('2026-12-13T00:00:00Z')

test('cache dir honors GALAXY_CACHE_DIR, else Application Support', () => {
  assert.equal(resolveCacheDir({GALAXY_CACHE_DIR: '/x/y'}, '/home'), '/x/y')
  assert.equal(resolveCacheDir({}, '/home'), path.join('/home', 'Library', 'Application Support', 'Elite Cockpit', 'cache', 'galaxy'))
})

test('newest market wins and offers carry coordinates, pad and price in ardent shape', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertStation({marketId: 10, systemAddress: 1, stationName: 'A Port', stationType: 'Coriolis', arrivalLs: 300})
  assert.equal(s.upsertMarket({marketId: 10, systemName: 'Alpha', stationName: 'A Port', stationType: 'Coriolis', updatedAt: new Date(T - day).toISOString(), rows: [{commodity: 'gold', buyPrice: 9000, sellPrice: 8900, stock: 50, demand: 0}]}), true)
  assert.equal(s.upsertMarket({marketId: 10, systemName: 'Alpha', stationName: 'A Port', stationType: 'Coriolis', updatedAt: new Date(T - 2 * day).toISOString(), rows: [{commodity: 'gold', buyPrice: 1, sellPrice: 1, stock: 1, demand: 0}]}), false)
  const [o] = s.offersFor({commodity: 'gold', side: 'exports', center: [3, 4, 0], radiusLy: 50, maxAgeDays: 7})
  assert.deepEqual({system: o.system, station: o.station, coordinates: o.coordinates, distanceLy: o.distanceLy, pad: o.pad, price: o.price, volume: o.volume, arrivalLs: o.arrivalLs}, {system: 'Alpha', station: 'A Port', coordinates: [0, 0, 0], distanceLy: 5, pad: 3, price: 9000, volume: 50, arrivalLs: 300})
})

test('offers exclude stale markets, unknown coordinates and fleet carriers by default', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  const row = [{commodity: 'gold', buyPrice: 0, sellPrice: 9500, stock: 0, demand: 100}]
  s.upsertMarket({marketId: 11, systemName: 'Alpha', stationName: 'Old', stationType: 'Outpost', updatedAt: new Date(T - 10 * day).toISOString(), rows: row})
  s.upsertMarket({marketId: 12, systemName: 'Nowhere', stationName: 'Lost', stationType: 'Outpost', updatedAt: new Date(T).toISOString(), rows: row})
  s.upsertMarket({marketId: 3700000001, systemName: 'Alpha', stationName: 'X1Y-2ZZ', stationType: 'FleetCarrier', updatedAt: new Date(T).toISOString(), rows: row})
  assert.deepEqual(s.offersFor({commodity: 'gold', side: 'imports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7}), [])
  assert.equal(s.offersFor({commodity: 'gold', side: 'imports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7, includeCarriers: true}).length, 1)
  assert.deepEqual(s.unresolvedSystemNames(10), ['Nowhere'])
})

test('lanes decay with a 14-day half-life; prune drops 90-day-old markets', () => {
  let now = T
  const s = openStore({dir: tmp(), now: () => now})
  s.addLane({from: [0, 0, 0], to: [10, 0, 0], neutron: true, at: T})
  now = T + 14 * day
  const [lane] = s.lanesNear({center: [0, 0, 0], radiusLy: 100, limit: 10})
  assert.ok(Math.abs(lane.weight - 0.5) < 0.01)
  assert.equal(lane.neutron, true)
  s.upsertMarket({marketId: 13, systemName: 'Alpha', stationName: 'P', stationType: 'Outpost', updatedAt: new Date(T - 91 * day).toISOString(), rows: [{commodity: 'gold', buyPrice: 1, sellPrice: 1, stock: 1, demand: 1}]})
  assert.equal(s.prune().deletedMarkets, 1)
  assert.ok(s.status().bytes > 0)
})

test('heat counts scans in cells and station listing carries pad and economy', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.addHeat({position: [1, 1, 1], kind: 'scan', at: T})
  s.addHeat({position: [2, 2, 2], kind: 'scan', at: T})
  s.addHeat({position: [500, 0, 0], kind: 'scan', at: T})
  const cells = s.heatNear({center: [0, 0, 0], radiusLy: 50, cellLy: 10})
  assert.equal(cells.length, 1)
  assert.equal(cells[0].count, 2)
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertStation({marketId: 20, systemAddress: 1, stationName: 'Hub', stationType: 'Outpost', pads: {Small: 2, Medium: 1, Large: 0}, economy: 'Industrial'})
  s.upsertMarket({marketId: 20, systemName: 'Alpha', stationName: 'Hub', stationType: 'Outpost', updatedAt: new Date(T).toISOString(), rows: [{commodity: 'gold', buyPrice: 1, sellPrice: 1, stock: 1, demand: 0}]})
  const [st] = s.stationsNear({center: [0, 0, 0], radiusLy: 10, limit: 10})
  assert.deepEqual({name: st.name, pad: st.pad, economy: st.economy, carrier: st.carrier}, {name: 'Hub', pad: 2, economy: 'Industrial', carrier: false})
  s.setMeta('feed.paused', true)
  assert.equal(s.getMeta('feed.paused'), true)
  s.close()
})

test('a heat cell sits at the count-weighted center of its activity, not on a lattice point', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.addHeat({position: [1, 1, 1], kind: 'scan', at: T})
  s.addHeat({position: [2, 2, 2], kind: 'scan', at: T})
  s.addHeat({position: [25, 5, 5], kind: 'jump', at: T})
  const [cell] = s.heatNear({center: [0, 0, 0], radiusLy: 60, cellLy: 40})
  assert.equal(cell.count, 3)
  assert.deepEqual(cell.position.map(v => Math.round(v * 100) / 100), [11.67, 5, 5])
})

test('a market seen before its system gains coordinates once the system arrives', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertMarket({marketId: 30, systemName: 'Late', stationName: 'L', stationType: 'Outpost', updatedAt: new Date(T).toISOString(), rows: [{commodity: 'gold', buyPrice: 5, sellPrice: 0, stock: 9, demand: 0}]})
  assert.equal(s.offersFor({commodity: 'gold', side: 'exports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7}).length, 0)
  s.upsertSystem({systemAddress: 77, name: 'Late', position: [1, 0, 0]})
  assert.deepEqual(s.offersFor({commodity: 'gold', side: 'exports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7}).map(o => o.coordinates), [[1, 0, 0]])
  assert.deepEqual(s.unresolvedSystemNames(10), [])
})

test('unresolved system addresses come from stations whose markets lack coordinates', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertStation({marketId: 40, systemAddress: 555, stationType: 'Outpost'})
  s.upsertMarket({marketId: 40, systemName: 'Far', stationName: 'F', stationType: 'Outpost', updatedAt: new Date(T).toISOString(), rows: []})
  assert.deepEqual([...s.unresolvedSystemAddresses()], ['555'])
  s.upsertSystem({systemAddress: 555, name: 'Far', position: [1, 2, 3]})
  assert.deepEqual([...s.unresolvedSystemAddresses()], [])
})

test('a market dated in the future is rejected so it cannot pin itself forever', () => {
  const s = openStore({dir: tmp(), now: () => T})
  const row = [{commodity: 'gold', buyPrice: 5, sellPrice: 0, stock: 9, demand: 0}]
  assert.equal(s.upsertMarket({marketId: 50, systemName: 'A', stationName: 'S', stationType: 'Outpost', updatedAt: '2564-06-21T09:12:42Z', rows: row}), false)
  assert.equal(s.status().markets, 0)
  assert.equal(s.upsertMarket({marketId: 50, systemName: 'A', stationName: 'S', stationType: 'Outpost', updatedAt: new Date(T + 3600000).toISOString(), rows: row}), true)
})

test('checkpoint truncates the write-ahead log so bulk writes cannot grow it without bound', () => {
  const s = openStore({dir: tmp(), now: () => T})
  for (let b = 0; b < 20; b++) s.transaction(() => {
    for (let i = 0; i < 200; i++) s.upsertMarket({marketId: b * 1000 + i, systemName: 'Alpha', stationName: 'P' + i, stationType: 'Coriolis', updatedAt: new Date(T - day).toISOString(),
      rows: Array.from({length: 20}, (_, k) => ({commodity: 'c' + k, buyPrice: 100 + k, sellPrice: 90 + k, stock: 10, demand: 10}))})
  })
  assert.ok(fs.statSync(s.file + '-wal').size > 1e6, 'test should produce a large WAL first')
  s.checkpoint()
  assert.ok(fs.statSync(s.file + '-wal').size < 64 * 1024, `wal ${fs.statSync(s.file + '-wal').size} bytes after checkpoint`)
  s.close()
})

test('resolving coordinates by system address uses an index, not a scan of every station', () => {
  const s = openStore({dir: tmp(), now: () => T})
  const {DatabaseSync} = require('node:sqlite'), db = new DatabaseSync(s.file)
  const plan = db.prepare('EXPLAIN QUERY PLAN SELECT market_id FROM stations WHERE system_address = ?').all('1').map(r => r.detail).join(' | ')
  assert.match(plan, /USING (COVERING )?INDEX/, plan)
  db.close(); s.close()
})

test('offersByCommodity gathers an area in one pass and matches offersFor side by side', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertSystem({systemAddress: 2, name: 'Beta', position: [30, 0, 0]})
  s.upsertSystem({systemAddress: 3, name: 'Far', position: [500, 0, 0]})
  const rows = k => [{commodity: 'gold', buyPrice: 9000 + k, sellPrice: 9500 + k, stock: 10, demand: 20}, {commodity: 'tea', buyPrice: 0, sellPrice: 300 + k, stock: 0, demand: 5}]
  s.upsertMarket({marketId: 1, systemName: 'Alpha', stationName: 'A', stationType: 'Coriolis', updatedAt: new Date(T - day).toISOString(), rows: rows(1)})
  s.upsertMarket({marketId: 2, systemName: 'Beta', stationName: 'B', stationType: 'Outpost', updatedAt: new Date(T - day).toISOString(), rows: rows(2)})
  s.upsertMarket({marketId: 3, systemName: 'Far', stationName: 'F', stationType: 'Coriolis', updatedAt: new Date(T - day).toISOString(), rows: rows(3)})
  s.upsertMarket({marketId: 3700000001, systemName: 'Alpha', stationName: 'K7Q-B2X', stationType: 'FleetCarrier', updatedAt: new Date(T - day).toISOString(), rows: rows(4)})
  for (const includeCarriers of [false, true]) {
    const q = {center: [1, 0, 0], radiusLy: 50, maxAgeDays: 7, includeCarriers}
    const byCommodity = s.offersByCommodity(q)
    assert.deepEqual([...byCommodity.keys()].sort(), ['gold', 'tea'])
    for (const commodity of ['gold', 'tea']) for (const side of ['imports', 'exports'])
      assert.deepEqual(byCommodity.get(commodity)[side], s.offersFor({...q, commodity, side}), `${commodity} ${side} carriers=${includeCarriers}`)
  }
  assert.equal('rows' in s.status(), false, 'status must not count every price row')
  s.close()
})

test('the area offers query starts from nearby markets, never from every price row', () => {
  const s = openStore({dir: tmp(), now: () => T})
  const {DatabaseSync} = require('node:sqlite'), db = new DatabaseSync(s.file)
  const {AREA_OFFERS_SQL} = require('../src/service/galaxy-store')
  const steps = db.prepare('EXPLAIN QUERY PLAN ' + AREA_OFFERS_SQL).all(0, -1, 1, -1, 1, -1, 1, 0).map(r => r.detail)
  assert.match(steps[0], /^(SCAN|SEARCH) m\b/, steps.join(' | '))
  db.close(); s.close()
})

test('a fleet carrier that moved takes its new system coordinates, or none, never the old system', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertSystem({systemAddress: 2, name: 'Beta', position: [5000, 0, 5000]})
  const carrier = 3700000123, row = [{commodity: 'gold', buyPrice: 9000, sellPrice: 0, stock: 50, demand: 0}]
  s.upsertStation({marketId: carrier, systemAddress: 1, systemName: 'Alpha', stationName: 'K7Q-B2X', stationType: 'FleetCarrier'})
  s.upsertMarket({marketId: carrier, systemName: 'Alpha', stationName: 'K7Q-B2X', stationType: 'FleetCarrier', updatedAt: new Date(T - 3 * day).toISOString(), rows: row})
  s.upsertMarket({marketId: carrier, systemName: 'Beta', stationName: 'K7Q-B2X', stationType: 'FleetCarrier', updatedAt: new Date(T - 2 * day).toISOString(), rows: row})
  const at = () => s.offersFor({commodity: 'gold', side: 'exports', center: [0, 0, 0], radiusLy: 20000, maxAgeDays: 7, includeCarriers: true}).map(o => [o.system, o.coordinates])
  assert.deepEqual(at(), [['Beta', [5000, 0, 5000]]])
  s.upsertMarket({marketId: carrier, systemName: 'Nowhere Known', stationName: 'K7Q-B2X', stationType: 'FleetCarrier', updatedAt: new Date(T - day).toISOString(), rows: row})
  assert.deepEqual(at(), [], 'unknown new system must wait for coordinates, not keep Beta')
  s.close()
})

test('lanes stay bounded and are read through indexes, never a full scan per request', () => {
  const s = openStore({dir: tmp(), now: () => T, laneMaxRows: 50})
  for (let i = 0; i < 80; i++) for (let k = 0; k <= i % 3; k++) s.addLane({from: [i * 20, 0, 0], to: [i * 20 + 15, 0, 0], at: T})
  s.prune()
  const kept = s.lanesNear({center: [800, 0, 0], radiusLy: 25000, limit: 1000})
  assert.equal(kept.length, 50)
  assert.ok(kept.every(l => l.weight > 1.5), 'the heaviest lanes survive the cap')
  const {DatabaseSync} = require('node:sqlite'), db = new DatabaseSync(s.file)
  const {LANES_AREA_SQL, LANES_TOP_SQL} = require('../src/service/galaxy-store')
  const plan = (sql, args) => db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(r => r.detail).join(' | ')
  const area = plan(LANES_AREA_SQL, Array(12).fill(0)), top = plan(LANES_TOP_SQL, [])
  assert.doesNotMatch(area, /SCAN lanes(?! USING)/, area)
  assert.doesNotMatch(top, /SCAN lanes(?! USING)|TEMP B-TREE/, top)
  db.close(); s.close()
})

test('a station built by colonisation has a high market id but is not a fleet carrier', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  const row = [{commodity: 'gold', buyPrice: 0, sellPrice: 9500, stock: 0, demand: 100}]
  s.upsertMarket({marketId: 4384357379, systemName: 'Alpha', stationName: 'Barnard Survey', stationType: 'AsteroidBase', updatedAt: new Date(T).toISOString(), rows: row})
  s.upsertMarket({marketId: 3789600000, systemName: 'Alpha', stationName: 'Surface Port', stationType: 'Planetary Outpost', updatedAt: new Date(T).toISOString(), rows: row})
  s.upsertMarket({marketId: 3716532992, systemName: 'Alpha', stationName: 'K7Q-B2X', stationType: 'FleetCarrier', updatedAt: new Date(T).toISOString(), rows: row})
  const q = {center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7}
  assert.deepEqual(s.offersFor({...q, commodity: 'gold', side: 'imports'}).map(o => o.station).sort(), ['Barnard Survey', 'Surface Port'])
  assert.equal(s.offersByCommodity(q).get('gold').imports.length, 2)
  assert.deepEqual(s.stationsNear(q).map(x => [x.name, x.carrier]).sort(), [['Barnard Survey', false], ['K7Q-B2X', true], ['Surface Port', false]])
  s.close()
})
