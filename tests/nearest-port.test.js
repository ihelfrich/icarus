'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {createLookup} = require('../src/service/nearest-port')

const port = (overrides = {}) => ({
  stationType: 'Coriolis',
  systemName: 'Deciat',
  stationName: 'Farrer Dock',
  maxLandingPadSize: 3,
  distance: 5,
  distanceToArrival: 100,
  updatedAt: '2026-12-01T00:00:00Z',
  systemX: 1, systemY: 2, systemZ: 3,
  ...overrides
})

function fakeFetch(body, {ok = true, status = 200} = {}) {
  const calls = []
  const impl = async (url, opts) => {
    calls.push({url: String(url), opts})
    return {
      ok,
      status,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
    }
  }
  impl.calls = calls
  return impl
}

test('rejects an invalid system name, service or landing pad size before any fetch', async () => {
  const fetchImpl = fakeFetch([])
  const lookup = createLookup(fetchImpl)
  for (const bad of [
    {system: '', service: 'refuel', pad: 2},
    {system: '  ', service: 'refuel', pad: 2},
    {system: 'x'.repeat(101), service: 'refuel', pad: 2},
    {system: 'Deciat\x00', service: 'refuel', pad: 2},
    {system: 'Deciat', service: 'not-a-service', pad: 2},
    {system: 'Deciat', service: 'refuel', pad: 4}
  ]) {
    await assert.rejects(() => lookup(bad), /Invalid port search/)
  }
  assert.equal(fetchImpl.calls.length, 0)
})

test('filters out non-dockable types, undersized pads and malformed entries', async () => {
  const body = [
    port({stationType: 'FleetCarrier'}),
    port({maxLandingPadSize: 1}),
    port({maxLandingPadSize: null}),
    port({systemName: 42}),
    port({stationName: null}),
    port()
  ]
  const lookup = createLookup(fakeFetch(body))
  const result = await lookup({system: 'Deciat', pad: 2})
  assert.equal(result.ports.length, 1)
  assert.equal(result.ports[0].station, 'Farrer Dock')
  assert.equal(result.cache, 'miss')
})

test('sorts surviving ports by distance then arrival distance, capped at 20', async () => {
  const body = [
    port({stationName: 'Far', distance: 50, distanceToArrival: 1}),
    port({stationName: 'CloseFar', distance: 5, distanceToArrival: 500}),
    port({stationName: 'CloseNear', distance: 5, distanceToArrival: 10})
  ]
  const lookup = createLookup(fakeFetch(body))
  const result = await lookup({system: 'Deciat'})
  assert.deepEqual(result.ports.map(p => p.station), ['CloseNear', 'CloseFar', 'Far'])
})

test('caches a response for repeated identical lookups and skips refetching', async () => {
  const fetchImpl = fakeFetch([port()])
  const lookup = createLookup(fetchImpl)
  const first = await lookup({system: 'Deciat', pad: 2})
  const second = await lookup({system: 'deciat', pad: 2})
  assert.equal(first.cache, 'miss')
  assert.equal(second.cache, 'hit')
  assert.equal(fetchImpl.calls.length, 1)
})

test('enforces a cooldown between distinct uncached lookups', async () => {
  const fetchImpl = fakeFetch([port()])
  let clock = 0
  const lookup = createLookup(fetchImpl, () => clock)
  await lookup({system: 'Deciat'})
  clock += 1000
  await assert.rejects(() => lookup({system: 'Sol'}), /cooldown/)
  clock += 3000
  await assert.doesNotReject(() => lookup({system: 'Sol'}))
})

test('de-duplicates concurrent identical in-flight lookups into one fetch', async () => {
  const fetchImpl = fakeFetch([port()])
  const lookup = createLookup(fetchImpl)
  const [a, b] = await Promise.all([lookup({system: 'Deciat'}), lookup({system: 'Deciat'})])
  assert.equal(fetchImpl.calls.length, 1)
  assert.equal(a.ports.length, b.ports.length)
})

test('reports an upstream error for a non-OK response, an oversized body, or non-array JSON', async () => {
  await assert.rejects(() => createLookup(fakeFetch([], {ok: false, status: 503}))({system: 'Deciat'}), /returned 503/)
  await assert.rejects(() => createLookup(fakeFetch('x'.repeat(1_000_001)))({system: 'Deciat'}), /too large/)
  await assert.rejects(() => createLookup(fakeFetch({notAnArray: true}))({system: 'Deciat'}), /Unexpected port response/)
})

test('drops coordinates when any axis is missing or non-finite', async () => {
  const lookup = createLookup(fakeFetch([port({systemZ: 'bad'})]))
  const result = await lookup({system: 'Deciat'})
  assert.equal(result.ports[0].coordinates, null)
})
