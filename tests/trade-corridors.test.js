'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {rankTradeCorridors} = require('../src/service/trade-corridors')

const offer = (system, station, price, volume, coordinates, pad = 3) => ({system, station, price, volume, coordinates, pad})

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
