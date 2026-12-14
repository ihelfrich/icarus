'use strict'
// Best trades across every commodity in the local price book, ranked by the existing corridor ranking.
const {rankTradeCorridors, pairOrder} = require('./trade-corridors')

function bestTrades(store, {center, radiusLy, cargo, pad, maxAgeDays = 7, fill = 0, rank = 'gross', limit = 30, includeCarriers = false, loopLimit = 10}) {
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
  return {pairs: distinct.slice(0, limit), loops: bestLoops(pairs, loopLimit), commodities, candidatePairs, checkedAt: new Date().toISOString()}
}

// Round trips: for each pair of stations, the best cargo out and the best cargo back, so the hold is never
// empty. A loop is listed once, with the richer leg as the way out.
function bestLoops(pairs, limit = 10) {
  const id = o => o.marketId ?? `${o.system}|${o.station}`.toLowerCase()
  const best = new Map()
  for (const p of pairs) {
    const key = id(p.seller) + '>' + id(p.buyer), held = best.get(key)
    if (!held || p.gross > held.gross) best.set(key, p)
  }
  const loops = []
  for (const [key, out] of best) {
    const [a, b] = key.split('>'), back = best.get(b + '>' + a)
    if (!back || out.gross < back.gross || (out.gross === back.gross && a > b)) continue
    loops.push({out, back, gross: out.gross + back.gross, capital: Math.max(out.capital, back.capital), betweenLy: Math.round(out.betweenLy * 100) / 100,
      olderQuoteAt: [out.olderQuoteAt, back.olderQuoteAt].filter(Boolean).sort()[0] || null})
  }
  return loops.sort((x, y) => y.gross - x.gross || x.betweenLy - y.betweenLy).slice(0, limit)
}

module.exports = {bestTrades, bestLoops}
