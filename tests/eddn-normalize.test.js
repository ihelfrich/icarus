const test = require('node:test'), assert = require('node:assert/strict')
const {normalize} = require('../src/service/eddn-normalize')
const load = n => require(`./fixtures/eddn/${n}.json`)

test('commodity/3 becomes a market with normalized rows', () => {
  const [m] = normalize(load('commodity'))
  assert.equal(m.kind, 'market')
  assert.equal(typeof m.marketId, 'number')
  assert.ok(m.rows.length > 0)
  assert.ok(m.rows.every(r => typeof r.commodity === 'string' && (r.stock > 0 || r.demand > 0)))
})

test('Docked yields station, system and dock event, and never the uploader', () => {
  const out = normalize(load('docked'))
  assert.deepEqual(out.map(r => r.kind).sort(), ['event', 'station', 'system'])
  assert.ok(!JSON.stringify(out).includes('uploaderID'))
  const st = out.find(r => r.kind === 'station')
  assert.ok(st.pads && 'Large' in st.pads)
  assert.equal(st.economy, 'Refinery')
})

test('navroute yields one lane per hop pair and a system per hop', () => {
  const msg = load('navroute'), hops = msg.message.Route.length
  const out = normalize(msg)
  assert.equal(out.filter(r => r.kind === 'lane').length, hops - 1)
  assert.equal(out.filter(r => r.kind === 'system').length, hops)
})

test('jump, scan, organic and codex become positioned events; garbage returns []', () => {
  assert.equal(normalize(load('fsdjump')).find(r => r.kind === 'event').type, 'jump')
  assert.equal(normalize(load('scan')).find(r => r.kind === 'event').type, 'scan')
  assert.equal(normalize(load('scanorganic')).find(r => r.kind === 'event').type, 'organic')
  assert.equal(normalize(load('codexentry')).find(r => r.kind === 'event').type, 'codex')
  assert.deepEqual(normalize({}), [])
  assert.deepEqual(normalize(null), [])
  assert.deepEqual(normalize({$schemaRef: 'https://eddn.edcd.io/schemas/commodity/3', message: {commodities: 'x'}}), [])
})

test('a neutron start hop marks the lane neutron; an ordinary one does not', () => {
  const msg = structuredClone(load('navroute'))
  msg.message.Route[0].StarClass = 'N'
  assert.equal(normalize(msg).find(r => r.kind === 'lane').neutron, true)
  msg.message.Route[0].StarClass = 'K'
  assert.equal(normalize(msg).find(r => r.kind === 'lane').neutron, false)
})
