'use strict'
// Best trades across every commodity in the local price book, ranked by the existing corridor ranking.
const {rankTradeCorridors, pairOrder} = require('./trade-corridors')

function bestTrades(store, {center, radiusLy, cargo, pad, maxAgeDays = 7, fill = 0, rank = 'gross', limit = 30, includeCarriers = false}) {
  rankTradeCorridors([], [], cargo, pad, rank, fill) // validates inputs, throws with status 400
  const commodities = store.commoditiesNear({center, radiusLy, maxAgeDays})
  const pairs = []
  let candidatePairs = 0
  for (const commodity of commodities) {
    const q = {commodity, center, radiusLy, maxAgeDays, includeCarriers}
    const exports = store.offersFor({...q, side: 'exports'})
    if (!exports.length) continue
    const imports = store.offersFor({...q, side: 'imports'})
    if (!imports.length) continue
    const ranked = rankTradeCorridors(imports, exports, cargo, pad, rank, fill)
    candidatePairs += ranked.candidatePairs
    for (const p of ranked.pairs) pairs.push({...p, commodity})
  }
  pairs.sort(pairOrder(rank))
  return {pairs: pairs.slice(0, limit), commodities, candidatePairs, checkedAt: new Date().toISOString()}
}

module.exports = {bestTrades}
