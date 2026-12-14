const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {openStore} = require('../src/service/galaxy-store')
const {bestTrades} = require('../src/service/galaxy-trades')
const T = Date.parse('2026-12-13T00:00:00Z'), iso = new Date(T).toISOString()

function seeded() {
  const s = openStore({dir: fs.mkdtempSync(path.join(os.tmpdir(), 'gt-')), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertSystem({systemAddress: 2, name: 'Beta', position: [10, 0, 0]})
  s.upsertStation({marketId: 1, systemAddress: 1, stationType: 'Coriolis'})
  s.upsertStation({marketId: 2, systemAddress: 2, stationType: 'Coriolis'})
  s.upsertMarket({marketId: 1, systemName: 'Alpha', stationName: 'A', stationType: 'Coriolis', updatedAt: iso, rows: [
    {commodity: 'gold', buyPrice: 9000, sellPrice: 0, stock: 500, demand: 0},
    {commodity: 'tea', buyPrice: 100, sellPrice: 0, stock: 500, demand: 0}]})
  s.upsertMarket({marketId: 2, systemName: 'Beta', stationName: 'B', stationType: 'Coriolis', updatedAt: iso, rows: [
    {commodity: 'gold', buyPrice: 0, sellPrice: 9600, stock: 0, demand: 500},
    {commodity: 'tea', buyPrice: 0, sellPrice: 300, stock: 0, demand: 500}]})
  return s
}

test('ranks trades across commodities and tags each pair with its commodity', () => {
  const r = bestTrades(seeded(), {center: [0, 0, 0], radiusLy: 50, cargo: 100, pad: 2})
  assert.deepEqual(r.pairs.map(p => [p.commodity, p.gross]), [['gold', 60000], ['tea', 20000]])
  assert.equal(r.pairs[0].seller.station, 'A')
  assert.equal(r.pairs[0].buyer.station, 'B')
  assert.deepEqual(r.commodities, ['gold', 'tea'])
})

test('return lens reorders, limit truncates, bad cargo is a 400', () => {
  const r = bestTrades(seeded(), {center: [0, 0, 0], radiusLy: 50, cargo: 100, pad: 2, rank: 'return', limit: 1})
  assert.deepEqual(r.pairs.map(p => p.commodity), ['tea'])
  assert.throws(() => bestTrades(seeded(), {center: [0, 0, 0], radiusLy: 50, cargo: 0, pad: 2}), e => e.status === 400)
})

test('one buyer of one commodity appears once, with its best seller, so near-duplicate sellers cannot fill the list', () => {
  const s = seeded()
  s.upsertSystem({systemAddress: 3, name: 'Gamma', position: [0, 5, 0]})
  s.upsertStation({marketId: 3, systemAddress: 3, stationType: 'Coriolis'})
  s.upsertMarket({marketId: 3, systemName: 'Gamma', stationName: 'C', stationType: 'Coriolis', updatedAt: iso, rows: [
    {commodity: 'gold', buyPrice: 9100, sellPrice: 0, stock: 500, demand: 0}]})
  const r = bestTrades(s, {center: [0, 0, 0], radiusLy: 50, cargo: 100, pad: 2})
  assert.deepEqual(r.pairs.map(p => [p.commodity, p.seller.station, p.buyer.station]), [['gold', 'A', 'B'], ['tea', 'A', 'B']])
})

test('a loop pairs the best outbound cargo with the best cargo for the way back', () => {
  const s = seeded(), later = new Date(T + 60000).toISOString()
  s.upsertSystem({systemAddress: 3, name: 'Gamma', position: [0, 10, 0]})
  s.upsertStation({marketId: 3, systemAddress: 3, stationType: 'Coriolis'})
  // B sells silver and wine that A buys: silver is the better return cargo. Gamma sells to A but buys nothing from it.
  s.upsertMarket({marketId: 2, systemName: 'Beta', stationName: 'B', stationType: 'Coriolis', updatedAt: later, rows: [
    {commodity: 'gold', buyPrice: 0, sellPrice: 9600, stock: 0, demand: 500},
    {commodity: 'silver', buyPrice: 4000, sellPrice: 0, stock: 500, demand: 0},
    {commodity: 'wine', buyPrice: 200, sellPrice: 0, stock: 500, demand: 0}]})
  s.upsertMarket({marketId: 1, systemName: 'Alpha', stationName: 'A', stationType: 'Coriolis', updatedAt: later, rows: [
    {commodity: 'gold', buyPrice: 9000, sellPrice: 0, stock: 500, demand: 0},
    {commodity: 'silver', buyPrice: 0, sellPrice: 4300, stock: 0, demand: 500},
    {commodity: 'wine', buyPrice: 0, sellPrice: 250, stock: 0, demand: 500},
    {commodity: 'beer', buyPrice: 0, sellPrice: 900, stock: 0, demand: 500}]})
  s.upsertMarket({marketId: 3, systemName: 'Gamma', stationName: 'G', stationType: 'Coriolis', updatedAt: later, rows: [
    {commodity: 'beer', buyPrice: 100, sellPrice: 0, stock: 500, demand: 0}]})
  const r = bestTrades(s, {center: [0, 0, 0], radiusLy: 50, cargo: 100, pad: 2})
  assert.equal(r.loops.length, 1)
  const loop = r.loops[0]
  assert.deepEqual([loop.out.commodity, loop.out.seller.station, loop.out.buyer.station], ['gold', 'A', 'B'])
  assert.deepEqual([loop.back.commodity, loop.back.seller.station, loop.back.buyer.station], ['silver', 'B', 'A'])
  assert.equal(loop.gross, 60000 + 30000)
  assert.equal(loop.betweenLy, 10)
})
