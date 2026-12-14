'use strict'

const coordinates = value => Array.isArray(value) && value.length === 3 && value.every(x => typeof x === 'number' && Number.isFinite(x))
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0

function rankTradeCorridors(imports, exports, cargo, requiredPad = 1, rank = 'gross', minFillPct = 0) {
  if (!Number.isInteger(cargo) || cargo < 1 || cargo > 1000) throw Object.assign(new Error('Choose 1 to 1,000 tonnes of planning cargo'), {status: 400})
  if (![1, 2, 3].includes(requiredPad)) throw Object.assign(new Error('Choose a valid required landing pad'), {status: 400})
  if (!['gross', 'return', 'distance', 'freshness'].includes(rank)) throw Object.assign(new Error('Choose a valid trade ranking'), {status: 400})
  if (![0, 50, 100].includes(minFillPct)) throw Object.assign(new Error('Choose a valid cargo coverage filter'), {status: 400})
  const pairs = []
  for (const seller of exports.slice(0, 100)) {
    if (!coordinates(seller.coordinates) || !positive(seller.price) || !positive(seller.volume) || seller.pad < requiredPad) continue
    for (const buyer of imports.slice(0, 100)) {
      if (!coordinates(buyer.coordinates) || !positive(buyer.price) || !positive(buyer.volume) || buyer.pad < requiredPad) continue
      if (seller.system.toLowerCase() === buyer.system.toLowerCase() && seller.station.toLowerCase() === buyer.station.toLowerCase()) continue
      const spread = buyer.price - seller.price
      if (spread <= 0) continue
      const tonnes = Math.min(cargo, seller.volume, buyer.volume)
      if (tonnes * 100 < cargo * minFillPct) continue
      const fillPct = 100 * tonnes / cargo
      const limitingSide = tonnes === cargo ? 'planned cargo' : seller.volume <= buyer.volume ? 'seller stock' : 'buyer demand'
      const betweenLy = Math.hypot(...seller.coordinates.map((x, i) => x - buyer.coordinates[i]))
      const originToSellerLy = typeof seller.distanceLy === 'number' && Number.isFinite(seller.distanceLy) && seller.distanceLy >= 0 ? seller.distanceLy : null
      const directPathLy = originToSellerLy === null ? null : originToSellerLy + betweenLy
      const sellerTime = Date.parse(seller.updatedAt || ''), buyerTime = Date.parse(buyer.updatedAt || '')
      const olderQuoteAt = Number.isFinite(sellerTime) && Number.isFinite(buyerTime) ? new Date(Math.min(sellerTime, buyerTime)).toISOString() : null
      pairs.push({seller, buyer, spread, tonnes, fillPct, limitingSide, gross: spread * tonnes, capital: seller.price * tonnes, returnPct: 100 * spread / seller.price, betweenLy, originToSellerLy, directPathLy, olderQuoteAt})
    }
  }
  pairs.sort(pairOrder(rank))
  return {pairs: pairs.slice(0, 30), candidatePairs: pairs.length, truncated: pairs.length > 30, rank, minFillPct}
}

function pairOrder(rank) {
  const metric = rank === 'return' ? (a, b) => b.returnPct - a.returnPct
    : rank === 'distance' ? (a, b) => (a.directPathLy ?? Infinity) - (b.directPathLy ?? Infinity)
    : rank === 'freshness' ? (a, b) => (Date.parse(b.olderQuoteAt || '') || 0) - (Date.parse(a.olderQuoteAt || '') || 0)
    : (a, b) => b.gross - a.gross
  return (a, b) => metric(a, b) || b.gross - a.gross || a.betweenLy - b.betweenLy
}

module.exports = {rankTradeCorridors, pairOrder}
