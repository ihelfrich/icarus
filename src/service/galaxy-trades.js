'use strict'
// Best trades across every commodity in the local price book, ranked by the existing corridor ranking.
const {rankTradeCorridors, pairOrder} = require('./trade-corridors')

function bestTrades(store, {center, radiusLy, cargo, pad, maxAgeDays = 7, fill = 0, rank = 'gross', limit = 30, includeCarriers = false}) {
  rankTradeCorridors([], [], cargo, pad, rank, fill) // validates inputs, throws with status 400
  const offers = store.offersByCommodity({center, radiusLy, maxAgeDays, includeCarriers})
  const commodities = [...offers.keys()].sort()
  const pairs = []
  let candidatePairs = 0
  for (const commodity of commodities) {
    const {imports, exports} = offers.get(commodity)
    if (!exports.length || !imports.length) continue
    const ranked = rankTradeCorridors(imports, exports, cargo, pad, rank, fill)
    candidatePairs += ranked.candidatePairs
    for (const p of ranked.pairs) pairs.push({...p, commodity})
  }
  pairs.sort(pairOrder(rank))
  // Keep each buyer's best seller per commodity: otherwise one rich buyer fills every slot with near-identical sellers.
  const seen = new Set(), distinct = pairs.filter(p => {
    const key = [p.commodity, p.buyer.system, p.buyer.station].join('|').toLowerCase()
    return !seen.has(key) && seen.add(key)
  })
  return {pairs: distinct.slice(0, limit), commodities, candidatePairs, checkedAt: new Date().toISOString()}
}

module.exports = {bestTrades}
