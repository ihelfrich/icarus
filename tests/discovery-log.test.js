const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {readLog, createDiscoveryLog, createDiscoveryLogHandler} = require('../src/service/discovery-log')

const scan = (t, system, body, extra = {}) => ({timestamp: t, event: 'Scan', StarSystem: system, BodyName: `${system} ${body}`, PlanetClass: 'Rocky body', Landable: true, DistanceFromArrivalLS: 100, WasDiscovered: true, WasMapped: true, WasFootfalled: true, ...extra})
const fresh = {WasDiscovered: false, WasMapped: false, WasFootfalled: false}

test('a body nobody had scanned is your first discovery, pending until the data is sold', () => {
  const log = readLog([
    scan('2026-12-10T10:00:00Z', 'Alpha', '1', fresh),
    scan('2026-12-10T10:01:00Z', 'Alpha', 'A', {...fresh, PlanetClass: undefined, StarType: 'K', Landable: undefined}),
    scan('2026-12-10T10:02:00Z', 'Alpha', 'A Belt Cluster 1', {...fresh, PlanetClass: undefined, Landable: undefined}),
    scan('2026-12-10T10:03:00Z', 'Beta', '2'),
  ])
  assert.deepEqual(log.tally.discovered, {claimed: 0, pending: 2, lost: 0}, 'belt clusters carry no tag')
  assert.equal(log.scanned, 3)
  assert.deepEqual(log.mine.map(b => [b.body, b.discovered]), [['Alpha A', 'pending'], ['Alpha 1', 'pending']])
  assert.equal(log.unsoldSystems, 1)
})

test('selling claims the tags and dying first loses them', () => {
  const log = readLog([
    scan('2026-12-10T10:00:00Z', 'Alpha', '1', fresh), scan('2026-12-10T10:05:00Z', 'Gamma', '1', fresh),
    {timestamp: '2026-12-10T11:00:00Z', event: 'MultiSellExplorationData', Discovered: [{SystemName: 'Alpha', NumBodies: 1}]},
    {timestamp: '2026-12-10T12:00:00Z', event: 'Died'},
    scan('2026-12-10T13:00:00Z', 'Delta', '1', fresh),
    {timestamp: '2026-12-10T14:00:00Z', event: 'SellExplorationData', Systems: ['Delta']},
    scan('2026-12-10T15:00:00Z', 'Epsilon', '1', fresh),
  ])
  assert.deepEqual(log.tally.discovered, {claimed: 2, pending: 1, lost: 1})
  assert.deepEqual(Object.fromEntries(log.mine.map(b => [b.system, b.discovered])), {Alpha: 'claimed', Gamma: 'lost', Delta: 'claimed', Epsilon: 'pending'})
})

test('mapping and walking on a body nobody had mapped or walked on count as yours', () => {
  const log = readLog([
    scan('2026-12-10T10:00:00Z', 'Alpha', '1', {WasDiscovered: true, WasMapped: false, WasFootfalled: false}),
    {timestamp: '2026-12-10T10:10:00Z', event: 'SAAScanComplete', BodyName: 'Alpha 1'},
    {timestamp: '2026-12-10T10:20:00Z', event: 'Disembark', OnPlanet: true, OnStation: false, StarSystem: 'Alpha', Body: 'Alpha 1'},
    scan('2026-12-10T10:30:00Z', 'Alpha', '2'),
    {timestamp: '2026-12-10T10:40:00Z', event: 'SAAScanComplete', BodyName: 'Alpha 2'},
    {timestamp: '2026-12-10T10:50:00Z', event: 'Disembark', OnPlanet: true, StarSystem: 'Alpha', Body: 'Alpha 2'},
    {timestamp: '2026-12-10T10:55:00Z', event: 'Disembark', OnPlanet: false, OnStation: true, StarSystem: 'Alpha', Body: 'Some Port'},
  ])
  assert.deepEqual(log.tally.mapped, {claimed: 0, pending: 1, lost: 0}); assert.equal(log.tally.footfall, 1)
  assert.deepEqual(log.mine.map(b => [b.body, b.discovered, b.mapped, b.footfall]), [['Alpha 1', null, 'pending', true]])
  assert.deepEqual(log.openings, [], 'nothing is left open on a body you finished')
})

test('openings are worlds you scanned that nobody has mapped or walked on yet', () => {
  const log = readLog([
    scan('2026-12-10T10:00:00Z', 'Alpha', '1', {WasMapped: false, WasFootfalled: false}),
    scan('2026-12-10T10:01:00Z', 'Alpha', '2', {WasMapped: true, WasFootfalled: false}),
    scan('2026-12-10T10:02:00Z', 'Alpha', '3', {WasMapped: false, WasFootfalled: false, Landable: false, PlanetClass: 'Sudarsky class I gas giant'}),
    scan('2026-12-10T10:03:00Z', 'Alpha', '4'),
    scan('2026-12-10T10:04:00Z', 'Alpha', 'A', {StarType: 'M', PlanetClass: undefined, WasMapped: false, WasFootfalled: false}),
    scan('2026-12-10T10:05:00Z', 'Alpha', '5', {WasMapped: false, WasFootfalled: undefined}),
  ])
  assert.deepEqual(log.openings.map(o => [o.body, o.open]), [['Alpha 5', ['map']], ['Alpha 3', ['map']], ['Alpha 2', ['footfall']], ['Alpha 1', ['map', 'footfall']]])
  assert.equal(log.openings[3].type, 'Rocky body'); assert.equal(log.openings[3].arrivalLs, 100)
})

test('the reader follows the journal folder and the handler serves it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlog-'))
  const write = (name, events) => fs.writeFileSync(path.join(dir, name), events.map(e => JSON.stringify(e)).join('\n') + '\nnot json\n')
  write('Journal.2026-12-10T100000.01.log', [scan('2026-12-10T10:00:00Z', 'Alpha', '1', fresh)])
  const read = createDiscoveryLog(dir)
  assert.equal(read().tally.discovered.pending, 1); assert.equal(read(), read(), 'unchanged files are not reread')
  write('Journal.2026-12-11T100000.01.log', [{timestamp: '2026-12-11T10:00:00Z', event: 'MultiSellExplorationData', Discovered: [{SystemName: 'Alpha'}]}])
  assert.deepEqual(read().tally.discovered, {claimed: 1, pending: 0, lost: 0})
  assert.equal(createDiscoveryLog(path.join(dir, 'missing'))().scanned, 0)
  const handler = createDiscoveryLogHandler({read})
  const call = url => new Promise(resolve => { const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b}) }}; handler({url, method: 'GET'}, res, () => resolve({status: 'next'})) })
  const ok = await call('/cockpit/discovery-log'); assert.equal(ok.status, 200); assert.equal(JSON.parse(ok.body).tally.discovered.claimed, 1)
  assert.equal((await call('/cockpit/other')).status, 'next')
  fs.rmSync(dir, {recursive: true})
})
