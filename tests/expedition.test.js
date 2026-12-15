'use strict'
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { readCopilot } = require('../src/service/copilot')
const { tradeStep } = require('../src/service/trade-guide')
const {
  planStore,
  readiness,
  decide,
  opportunities,
} = require('../src/service/expedition')
const { createPredictionStore, evaluate } = require('../src/service/forecast')
const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'expedition-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const body = { BodyID: 3, SystemAddress: 1, BodyName: 'Sol A 1' }
const flight = [
  { event: 'LoadGame', FID: 'test', timestamp: '2026-01-01T00:00:00Z' },
  {
    event: 'Location',
    StarSystem: 'Sol',
    SystemAddress: 1,
    StarPos: [0, 0, 0],
    timestamp: '2026-01-01T00:01:00Z',
  },
  {
    event: 'Scan',
    ...body,
    PlanetClass: 'High metal content body',
    Landable: true,
    Atmosphere: 'thin carbon dioxide atmosphere',
    SurfaceGravity: 2,
    SurfaceTemperature: 190,
    MassEM: 1,
    TerraformState: 'Terraformable',
  },
]
const signal = (n) => ({
  ...body,
  event: 'FSSBodySignals',
  Signals: [{ Type: 'Biological', Count: n }],
})
const genus = {
  event: 'SAASignalsFound',
  ...body,
  Genuses: [{ Genus: '$b;', Genus_Localised: 'Bacterium' }],
}
const row = (...events) => readCopilot([...flight, ...events]).bodies[0]
test('mapped genus replaces model, duplicate and partial signals retain identity', () => {
  assert.ok(row(signal(1)).bioValue)
  const b = row(signal(1), genus, genus, signal(1))
  assert.deepEqual(b.genera, ['Bacterium'])
  assert.equal(b.bioValue, 0)
  assert.equal(row(signal(3), genus).unresolved, 2)
  assert.equal(row(signal(1), { ...genus, BodyID: 9 }).genera.length, 0)
  assert.equal(row(signal(1), genus, signal(2)).conflict, true)
  const o = {
    event: 'ScanOrganic',
    Body: 3,
    SystemAddress: 1,
    Species: 'x',
    ScanType: 'Analyse',
  }
  assert.equal(
    row(signal(1), genus, o, { ...o, ScanType: 'Log' }).organic[0].stage,
    'Analyse',
  )
  assert.equal(
    readCopilot([...flight, { event: 'LoadGame', FID: 'another' }]).system,
    null,
  )
})
test('probe estimates use the actual target and keep missing outcomes unknown', () => {
  const map = (n) =>
    row({
      ...body,
      event: 'SAAScanComplete',
      ProbesUsed: 7,
      EfficiencyTarget: n,
    })
  assert.equal(map(7).mapValue, map(7).high)
  assert.equal(map(6).mapValue, map(6).low)
  assert.equal(map(null).probes.efficient, null)
})
test('a journal return is a marginal mapping opportunity and route guidance yields to docking', () => {
  const s = readCopilot([
    ...flight,
    {
      event: 'FSDJump',
      StarSystem: 'Next',
      SystemAddress: 2,
      StarPos: [3, 4, 0],
    },
  ])
  const [t] = opportunities(s, { minutes: 5 }, {})
  assert.equal(t.distance, 5)
  assert.equal(t.rate, (t.high - t.value) / 5)
  const guide = (health, trade) =>
    decide(
      s,
      { objective: 'Route' },
      [t],
      { next: 'A', destination: 'B', remaining: 2 },
      health,
      trade,
    )
  assert.equal(guide({ live: true }).copy, 'A')
  assert.equal(guide({ live: true }, { kind: 'denied' }).kind, 'denied')
  assert.equal(guide({ live: false }, { kind: 'land' }).kind, 'wait')
})
test('pins persist across restarts, reject stale revisions and isolate commanders', (t) => {
  const file = path.join(temp(t), 'plan'),
    a = planStore(file),
    input = { revision: a.get('a').revision, action: 'pin', value: 'x' }
  assert.equal(a.save('a', input, [{ id: 'x', system: 'Sol', name: 'A' }]), 200)
  const b = planStore(file)
  assert.equal(b.get('a').pin.body, 'A')
  assert.equal(b.save('a', input, []), 409)
  assert.equal(b.save('b', input, []), 409)
  assert.equal(b.get('b').pin, null)
})
test('a running service alone cannot make old telemetry live', (t) => {
  const dir = temp(t),
    f = readCopilot(flight).flight
  const now = Date.parse(f.location)
  fs.writeFileSync(
    path.join(dir, 'Status.json'),
    JSON.stringify({ timestamp: f.location, Flags: 0 }),
  )
  assert.ok(readiness(f, dir, now).live)
  assert.ok(!readiness(f, dir, now + 100000).live)
  assert.ok(!readiness({ ...f, logged: false }, dir, now).live)
})
test('forecast evaluation excludes retroactive arrivals and freezes original odds', (t) => {
  const file = path.join(temp(t), 'scores'),
    a = createPredictionStore(file)
  for (const score of [0.8, 0.1])
    a.add([{ name: 'A', known: 0.2 }], {
      at: '2026-01-02',
      owner: 'c',
      baseline: 0.5,
      scores: { A: score },
    })
  assert.equal(a.get('A', '2026-01-01', 'c'), null)
  const p = createPredictionStore(file).get('A', '2026-01-03', 'c')
  const result = evaluate([{ ...p, untouched: true, arrival: '2026-01-03' }])
  assert.ok(Math.abs(result.brier - 0.04) < 1e-8)
  assert.equal(result.regional, 0.25)
})
test('volume, pad, mixed cargo and stale prices affect loaded receipts', () => {
  const state = {
    ship: 'mandalay',
    shipPad: 2,
    cargoCapacity: 12,
    cargo: [{ name: 'gold', label: 'Gold', count: 12 }],
  }
  const offer = (marketId, price, volume, extra = {}) => ({
    marketId,
    price,
    volume,
    pad: 2,
    station: marketId,
    system: marketId,
    distanceLy: 10,
    ...extra,
  })
  const imports = [
    offer('A', 60000, 1),
    offer('B', 57000, 12),
    offer('C', 99999, 12, { pad: 1 }),
    offer('D', 99999, 12, { updatedAt: '2001-01-01' }),
  ]
  const offers = new Map([['gold', { imports }]])
  const guide = () => tradeStep({ state, offers })
  assert.equal(guide().copy, 'B')
  assert.match(guide().text, /684,000/)
  imports[1].volume = 0
  assert.match(guide().text, /11 t still unpriced/)
  state.cargo[0].count = 6
  state.cargo.push({ name: 'tea', count: 6, label: 'Tea' })
  offers.set('tea', { imports: [offer('A', 10000, 6)] })
  assert.match(guide().text, /120,000/)
})
