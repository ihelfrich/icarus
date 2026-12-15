'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {assessSafety, FLAGS, createSafety} = require('../src/service/safety')

const fuel = (o = {}) => ({main: 30, capacity: 32, usable: true, hasScoop: true, scoopEnabled: true, reserve: 6.4, costToScoop: 2, ...o})
const journey = (o = {}) => ({loaded: true, aligned: true, route: [{system: 'B'}], nextScoop: {system: 'B', scoopable: true}, fuel: fuel(o.fuel), operations: {hull: 1, shields: true, lastAttack: null, ...o.operations}, station: null, ...o.journey})
const base = (o = {}) => ({journey: journey(o), status: {Flags: 0, Balance: 50e6, ...o.status}, live: true, rebuy: 5e6, carrying: {value: 0, firsts: 0, systems: 0}, ...o.top})
const keys = r => r.alerts.map(a => a.key)

test('a healthy ship in flight is clear', () => {
  const r = assessSafety(base())
  assert.strictEqual(r.level, 'clear')
  assert.deepStrictEqual(r.alerts, [])
})

test('interdiction and overheating are critical and spoken, interdiction first', () => {
  const r = assessSafety(base({status: {Flags: FLAGS.overheat | FLAGS.interdicted}}))
  assert.strictEqual(r.level, 'critical')
  assert.deepStrictEqual(keys(r).slice(0, 2), ['interdiction', 'heat'])
  assert.ok(r.alerts.every(a => a.say))
})

test('hull below half warns, below a quarter is critical', () => {
  assert.strictEqual(assessSafety(base({operations: {hull: 0.4}})).alerts[0].level, 'warn')
  const r = assessSafety(base({operations: {hull: 0.2}}))
  assert.strictEqual(r.alerts[0].level, 'critical')
  assert.match(r.alerts[0].title, /20%/)
})

test('shields down under fire is critical, shields down alone warns', () => {
  assert.strictEqual(assessSafety(base({operations: {shields: false, lastAttack: '2026-12-14T00:00:00Z'}})).alerts[0].level, 'critical')
  assert.strictEqual(assessSafety(base({operations: {shields: false}})).alerts[0].level, 'warn')
})

test('fuel at reserve with a scoop star ahead warns and names it', () => {
  const r = assessSafety(base({fuel: {main: 6}}))
  const a = r.alerts.find(a => a.key === 'fuel')
  assert.strictEqual(a.level, 'warn')
  assert.match(a.text, /B/)
})

test('fuel at reserve with no scoop fitted is critical', () => {
  const a = assessSafety(base({fuel: {main: 6, hasScoop: false}})).alerts.find(a => a.key === 'fuel')
  assert.strictEqual(a.level, 'critical')
})

test('fuel that cannot reach the next scoopable star is critical', () => {
  const a = assessSafety(base({fuel: {main: 8, costToScoop: 9}})).alerts.find(a => a.key === 'fuel')
  assert.strictEqual(a.level, 'critical')
})

test('fuel that reaches the scoop star but breaks the reserve warns', () => {
  const a = assessSafety(base({fuel: {main: 10, costToScoop: 5}})).alerts.find(a => a.key === 'fuel')
  assert.strictEqual(a.level, 'warn')
})

test('docked ships get no fuel alert', () => {
  assert.ok(!keys(assessSafety(base({fuel: {main: 1}, status: {Flags: FLAGS.docked}}))).includes('fuel'))
})

test('a balance below the rebuy is critical and says how short', () => {
  const a = assessSafety(base({status: {Balance: 3e6}})).alerts.find(a => a.key === 'rebuy')
  assert.strictEqual(a.level, 'critical')
  assert.match(a.text, /2,000,000/)
})

test('unsold data is a note in calm flight and critical when the ship is in trouble', () => {
  const carrying = {value: 1244899, firsts: 3, systems: 6}
  const calm = assessSafety(base({top: {carrying}})).alerts.find(a => a.key === 'data')
  assert.strictEqual(calm.level, 'note')
  assert.ok(!calm.say)
  const hot = assessSafety(base({top: {carrying}, operations: {hull: 0.4}})).alerts.find(a => a.key === 'data')
  assert.strictEqual(hot.level, 'critical')
  assert.match(hot.text, /1,244,899/)
})

test('docked with unsold data says to sell it here', () => {
  const a = assessSafety(base({top: {carrying: {value: 2e6, firsts: 0, systems: 2}}, status: {Flags: FLAGS.docked}})).alerts.find(a => a.key === 'data')
  assert.match(a.title, /Sell/)
})

test('a stale session reports not live and only keeps the data note', () => {
  const r = assessSafety(base({top: {live: false, carrying: {value: 2e6, firsts: 0, systems: 1}}, status: {Flags: FLAGS.overheat}, operations: {hull: 0.1}}))
  assert.strictEqual(r.live, false)
  assert.deepStrictEqual(keys(r), ['data'])
})

test('the handler reads Status.json, the last Loadout and serves /cockpit/safety', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safety-'))
  const now = Date.parse('2026-12-14T12:00:30Z')
  fs.writeFileSync(path.join(dir, 'Status.json'), JSON.stringify({timestamp: '2026-12-14T12:00:00Z', Flags: FLAGS.overheat, Balance: 1e6}))
  fs.writeFileSync(path.join(dir, 'Journal.2026-12-14T120000.01.log'), [
    {timestamp: '2026-12-14T11:59:00Z', event: 'LoadGame'},
    {timestamp: '2026-12-14T11:59:01Z', event: 'Loadout', Rebuy: 4e6},
  ].map(e => JSON.stringify(e)).join('\n') + '\n')
  const {handler} = createSafety({dir, journeyReader: () => journey(), read: () => ({carrying: {value: 0, firsts: 0, systems: 0}}), now: () => now})
  const out = await new Promise((resolve, reject) => {
    const res = {setHeader() {}, end: body => resolve(JSON.parse(body)), statusCode: 0}
    handler({url: '/cockpit/safety', method: 'GET'}, res, () => reject(new Error('passed through')))
  })
  assert.strictEqual(out.live, true)
  assert.deepStrictEqual(out.alerts.map(a => a.key), ['heat', 'rebuy'])
})
