'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {rankTradeCorridors} = require('../src/service/trade-corridors')

const offer = (system, station, price, volume, coordinates, pad = 3, extra = {}) => ({system, station, price, volume, coordinates, pad, ...extra})

test('ranks positive reported spreads at the binding cargo, stock and demand', () => {
  const exports = [offer('Source', 'Dock', 100, 4, [0, 0, 0]), offer('Other', 'Market', 125, 20, [3, 4, 0])]
  const imports = [offer('Buyer', 'Port', 150, 6, [6, 8, 0])]
  const ranked = rankTradeCorridors(imports, exports, 10)
  assert.equal(ranked.candidatePairs, 2)
  assert.deepEqual(ranked.pairs.map(p => [p.spread, p.tonnes, p.gross, p.capital, p.returnPct, p.betweenLy]), [[50, 4, 200, 400, 50, 10], [25, 6, 150, 750, 20, 5]])
})

test('excludes invalid coordinates, nonpositive spreads and the same station', () => {
  const exports = [offer('A', 'Dock', 100, 10, [0, 0, 0]), offer('B', 'Dock', 200, 10, [1, 0, 0]), offer('C', 'Dock', 10, 10, null)]
  const imports = [offer('A', 'Dock', 150, 10, [0, 0, 0]), offer('D', 'Dock', 110, 10, [2, 0, 0])]
  const ranked = rankTradeCorridors(imports, exports, 12)
  assert.equal(ranked.candidatePairs, 1)
  assert.equal(ranked.pairs[0].buyer.system, 'D')
  assert.equal(ranked.pairs[0].gross, 100)
  assert.throws(() => rankTradeCorridors(imports, exports, 0), /planning cargo/)
})

test('requires both stations to support the chosen landing pad', () => {
  const exports = [offer('Source', 'Dock', 100, 10, [0, 0, 0], 3)]
  const imports = [offer('Small', 'Dock', 200, 10, [2, 0, 0], 1), offer('Medium', 'Dock', 150, 10, [3, 0, 0], 2)]
  assert.equal(rankTradeCorridors(imports, exports, 10, 2).candidatePairs, 1)
  assert.equal(rankTradeCorridors(imports, exports, 10, 3).candidatePairs, 0)
  assert.throws(() => rankTradeCorridors(imports, exports, 10, 0), /landing pad/)
})

test('decision lenses rank by return, direct path and oldest quote rather than gross', () => {
  const buyer = offer('Buyer', 'Port', 150, 100, [10, 0, 0], 3, {updatedAt: '2026-12-12T11:00:00Z'})
  const exports = [
    offer('Cheap', 'Far Dock', 10, 1, [0, 0, 0], 3, {distanceLy: 20, updatedAt: '2026-12-10T11:00:00Z'}),
    offer('Bulk', 'Near Dock', 100, 100, [9, 0, 0], 3, {distanceLy: 1, updatedAt: '2026-12-12T10:00:00Z'})
  ]
  const first = rank => rankTradeCorridors([buyer], exports, 10, 3, rank).pairs[0]
  assert.equal(first('gross').seller.system, 'Bulk')
  assert.equal(first('return').seller.system, 'Cheap')
  assert.equal(first('distance').seller.system, 'Bulk')
  assert.equal(first('freshness').seller.system, 'Bulk')
  assert.deepEqual([first('distance').originToSellerLy, first('distance').directPathLy, first('distance').olderQuoteAt], [1, 2, '2026-12-12T10:00:00.000Z'])
  assert.throws(() => rankTradeCorridors([buyer], exports, 10, 3, 'promise'), /valid trade ranking/)
})

test('return lens searches all candidate pairs before the display cap', () => {
  const buyer = offer('Buyer', 'Port', 150, 100, [10, 0, 0])
  const exports = Array.from({length: 30}, (_, i) => offer(`Bulk ${i}`, 'Port', 100, 100, [i, 0, 0]))
  exports.push(offer('Cheap', 'Dock', 10, 1, [0, 0, 0]))
  const ranked = rankTradeCorridors([buyer], exports, 10, 3, 'return')
  assert.equal(ranked.candidatePairs, 31)
  assert.equal(ranked.truncated, true)
  assert.equal(ranked.pairs[0].seller.system, 'Cheap')
  assert.equal(ranked.pairs.length, 30)
})

test('cargo coverage filter removes thin high-return quotes before ranking', () => {
  const buyer = offer('Buyer', 'Port', 150, 100, [10, 0, 0])
  const sellers = [offer('Cheap', 'One-ton dock', 10, 1, [0, 0, 0]), offer('Bulk', 'Stocked dock', 100, 10, [1, 0, 0])]
  const all = rankTradeCorridors([buyer], sellers, 10, 2, 'return')
  const full = rankTradeCorridors([buyer], sellers, 10, 2, 'return', 100)
  assert.equal(all.pairs[0].seller.system, 'Cheap')
  assert.equal(full.pairs[0].seller.system, 'Bulk')
  assert.equal(full.candidatePairs, 1)
  assert.equal(full.pairs[0].fillPct, 100)
  assert.equal(full.pairs[0].limitingSide, 'planned cargo')
})

test('partial cargo coverage shows whether stock or demand binds', () => {
  const seller = offer('Source', 'Dock', 100, 6, [0, 0, 0])
  const buyer = offer('Buyer', 'Port', 150, 8, [2, 0, 0])
  const half = rankTradeCorridors([buyer], [seller], 10, 2, 'gross', 50)
  assert.equal(half.candidatePairs, 1)
  assert.deepEqual([half.pairs[0].tonnes, half.pairs[0].fillPct, half.pairs[0].limitingSide], [6, 60, 'seller stock'])
  assert.equal(rankTradeCorridors([buyer], [seller], 10, 2, 'gross', 100).candidatePairs, 0)
  assert.throws(() => rankTradeCorridors([buyer], [seller], 10, 2, 'gross', 75), /cargo coverage/)
})
