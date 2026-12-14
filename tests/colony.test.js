const test = require('node:test'), assert = require('node:assert/strict')
const {RULES, rankCandidates, createCandidateFinder, readColony, haulPlan} = require('../src/service/colony')

const sys = (name, distance, bodies, extra = {}) => ({name, distance, x: distance, y: 0, z: 0, population: 0, needs_permit: false, body_count: bodies.length, bodies, ...extra})
const star = (subtype = 'M (Red dwarf) Star', main = true) => ({type: 'Star', subtype, is_main_star: main, distance_to_arrival: 0})
const planet = (subtype, extra = {}) => ({type: 'Planet', subtype, distance_to_arrival: 500, ...extra})

test('the rules come from Frontier and say where', () => {
  assert.equal(RULES.claimRangeLy, 15); assert.equal(RULES.beaconHours, 24); assert.equal(RULES.primaryPortWeeks, 4)
  assert.match(RULES.source, /elitedangerous\.com/)
})

test('candidates are empty, unlocked systems in range, richest in bodies first', () => {
  const stations = [{system: 'Hub', position: [20, 0, 0], pad: 3, carrier: false}, {system: 'Carrier', position: [5, 0, 0], pad: 3, carrier: true}, {system: 'Small', position: [6, 0, 0], pad: 1, carrier: false}]
  const ranked = rankCandidates([
    sys('Bare', 5, [star()]),
    sys('Rich', 10, [star('K (Yellow-Orange) Star'), planet('Earth-like world'), planet('High metal content world', {terraforming_state: 'Terraformable'}), planet('Class I gas giant'), planet('Icy body'), planet('Icy body')]),
    sys('Locked', 4, [star(), planet('Icy body')], {needs_permit: true}),
    sys('Lived in', 4, [star()], {population: 5000}),
    sys('Too far', 15.4, [star(), planet('Icy body'), planet('Icy body')]),
  ], {stationsNear: () => stations})
  assert.deepEqual(ranked.map(c => c.name), ['Rich', 'Bare'])
  const rich = ranked[0]
  assert.equal(rich.bodyCount, 6); assert.equal(rich.planets, 5); assert.equal(rich.distanceLy, 10)
  assert.deepEqual(rich.highlights, ['Earth-like world', 'Terraformable world', 'Gas giant']); assert.equal(rich.scoopable, true)
  assert.equal(rich.nearestSupplierLy, 10, 'the nearest large-pad station that is not a carrier'); assert.equal(rich.supplier, 'Hub')
  assert.equal(ranked[1].scoopable, true)
})

test('the finder asks Spansh for empty systems within range of the anchor and caches the answer', async () => {
  const calls = []
  const fetchImpl = async (url, init) => { calls.push({url, body: JSON.parse(init.body), agent: init.headers['User-Agent']}); return {ok: true, json: async () => ({count: 1, results: [sys('A', 3, [star()])]})} }
  const find = createCandidateFinder({fetchImpl})
  const first = await find('Sol')
  assert.equal(first.results.length, 1); assert.equal(calls.length, 1)
  assert.match(calls[0].url, /spansh\.co\.uk\/api\/systems\/search$/); assert.equal(calls[0].agent, 'EliteCockpit/1.0')
  assert.equal(calls[0].body.reference_system, 'Sol'); assert.equal(calls[0].body.filters.distance.max, '15'); assert.deepEqual(calls[0].body.filters.population.value, [0, 0])
  await find('sol'); assert.equal(calls.length, 1, 'cached')
  await assert.rejects(() => find('bad\nname'), e => e.status === 400)
  const down = createCandidateFinder({fetchImpl: async () => ({ok: false, status: 500, json: async () => ({})})})
  await assert.rejects(() => down('Sol'), e => e.status === 502)
})

const EVENTS = [
  {timestamp: '2026-12-01T10:00:00Z', event: 'FSDJump', StarSystem: 'New Home', StarPos: [10, 0, 0]},
  {timestamp: '2026-12-01T10:05:00Z', event: 'ColonisationSystemClaim', StarSystem: 'New Home', SystemAddress: 7},
  {timestamp: '2026-12-01T12:00:00Z', event: 'ColonisationBeaconDeployed'},
  {timestamp: '2026-12-02T09:00:00Z', event: 'Docked', StationName: 'System Colonisation Ship', StarSystem: 'New Home', MarketID: 99},
  {timestamp: '2026-12-02T09:01:00Z', event: 'ColonisationConstructionDepot', MarketID: 99, ConstructionProgress: 0.1, ConstructionComplete: false, ConstructionFailed: false, ResourcesRequired: [
    {Name: '$steel_name;', Name_Localised: 'Steel', RequiredAmount: 1000, ProvidedAmount: 100, Payment: 5000}, {Name: '$cmmcomposite_name;', Name_Localised: 'CMM Composite', RequiredAmount: 600, ProvidedAmount: 600, Payment: 6000}]},
  {timestamp: '2026-12-03T09:01:00Z', event: 'ColonisationConstructionDepot', MarketID: 99, ConstructionProgress: 0.25, ConstructionComplete: false, ConstructionFailed: false, ResourcesRequired: [
    {Name: '$steel_name;', Name_Localised: 'Steel', RequiredAmount: 1000, ProvidedAmount: 400, Payment: 5000}, {Name: '$cmmcomposite_name;', Name_Localised: 'CMM Composite', RequiredAmount: 600, ProvidedAmount: 600, Payment: 6000}]},
]

test('the journal gives the claim, its deadline and what each depot still needs', () => {
  const c = readColony(EVENTS)
  assert.equal(c.claims.length, 1)
  assert.deepEqual({system: c.claims[0].system, beacon: c.claims[0].beaconDeployedAt, deadline: c.claims[0].portDeadline}, {system: 'New Home', beacon: '2026-12-01T12:00:00Z', deadline: '2026-12-29T10:05:00.000Z'})
  assert.equal(c.depots.length, 1)
  const d = c.depots[0]
  assert.equal(d.station, 'System Colonisation Ship'); assert.equal(d.system, 'New Home'); assert.deepEqual(d.position, [10, 0, 0])
  assert.equal(d.progressPct, 25); assert.equal(d.remainingTonnes, 600); assert.equal(d.requiredTonnes, 1600)
  assert.deepEqual(d.resources.map(r => [r.id, r.name, r.remaining]), [['steel', 'Steel', 600], ['cmmcomposite', 'CMM Composite', 0]], 'the latest reading wins')
  assert.deepEqual(readColony([]), {claims: [], depots: []})
  const released = readColony([...EVENTS, {timestamp: '2026-12-04T00:00:00Z', event: 'ColonisationSystemClaimRelease', StarSystem: 'New Home'}])
  assert.equal(released.claims.length, 0)
})

test('the haul plan finds the nearest stocked seller for each missing good and counts the trips', () => {
  const d = readColony(EVENTS).depots[0], asked = []
  const offersFor = q => { asked.push(q); return q.commodity === 'steel' ? [
    {system: 'Far', station: 'Cheap', price: 100, volume: 5000, distanceLy: 80, pad: 3}, {system: 'Near', station: 'Mill', price: 300, volume: 5000, distanceLy: 12, pad: 3},
    {system: 'Nearest', station: 'Empty', price: 200, volume: 40, distanceLy: 3, pad: 3}, {system: 'Pad', station: 'Tiny', price: 200, volume: 5000, distanceLy: 2, pad: 1}] : [] }
  const plan = haulPlan(d, {cargo: 790, pad: 3, offersFor})
  assert.equal(plan.trips, 1, '600 tonnes fit one 790-tonne hold'); assert.equal(haulPlan(d, {cargo: 100, pad: 3, offersFor}).trips, 6)
  assert.equal(plan.items.length, 1, 'finished goods are left out')
  assert.deepEqual({id: plan.items[0].id, station: plan.items[0].seller.station, cost: plan.items[0].cost}, {id: 'steel', station: 'Mill', cost: 180000}, 'needs enough stock and a pad the ship fits')
  assert.deepEqual(asked[0].center, [10, 0, 0]); assert.equal(asked[0].side, 'exports')
  assert.equal(plan.cost, 180000)
})

test('the journal reader finds colonisation events on disk and rereads a journal only when it grows', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {createColonyReader} = require('../src/service/colony')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colony-journal-'))
  const lines = evs => evs.map(e => JSON.stringify(e).replace('"event":', '"event":').replace(/^\{/, '{ ')).join('\n') + '\n'
  fs.writeFileSync(path.join(dir, 'Journal.2026-12-01T100000.01.log'), EVENTS.slice(0, 3).map(e => JSON.stringify(e)).join('\n') + '\n')
  const read = createColonyReader(dir)
  assert.equal(read().claims.length, 1); assert.equal(read().depots.length, 0)
  const same = read(); assert.equal(read(), same, 'nothing changed, nothing reread')
  fs.writeFileSync(path.join(dir, 'Journal.2026-12-02T090000.01.log'), EVENTS.slice(3).map(e => JSON.stringify(e)).join('\n') + '\n')
  const d = read().depots[0]
  assert.equal(d.remainingTonnes, 600); assert.deepEqual(d.position, [10, 0, 0], 'the position comes from an earlier journal')
  assert.deepEqual(createColonyReader(path.join(dir, 'missing'))(), {claims: [], depots: []})
})
