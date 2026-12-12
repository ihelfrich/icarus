'use strict'

const coordinates = value => Array.isArray(value) && value.length === 3 && value.every(x => typeof x === 'number' && Number.isFinite(x))
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0

function rankTradeCorridors(imports, exports, cargo, requiredPad = 1) {
  if (!Number.isInteger(cargo) || cargo < 1 || cargo > 1000) throw Object.assign(new Error('Choose 1 to 1,000 tonnes of planning cargo'), {status: 400})
  if (![1, 2, 3].includes(requiredPad)) throw Object.assign(new Error('Choose a valid required landing pad'), {status: 400})
  const pairs = []
  for (const seller of exports.slice(0, 100)) {
    if (!coordinates(seller.coordinates) || !positive(seller.price) || !positive(seller.volume) || seller.pad < requiredPad) continue
    for (const buyer of imports.slice(0, 100)) {
      if (!coordinates(buyer.coordinates) || !positive(buyer.price) || !positive(buyer.volume) || buyer.pad < requiredPad) continue
      if (seller.system.toLowerCase() === buyer.system.toLowerCase() && seller.station.toLowerCase() === buyer.station.toLowerCase()) continue
      const spread = buyer.price - seller.price
      if (spread <= 0) continue
      const tonnes = Math.min(cargo, seller.volume, buyer.volume)
      const betweenLy = Math.hypot(...seller.coordinates.map((x, i) => x - buyer.coordinates[i]))
      pairs.push({seller, buyer, spread, tonnes, gross: spread * tonnes, capital: seller.price * tonnes, returnPct: 100 * spread / seller.price, betweenLy})
    }
  }
  pairs.sort((a, b) => b.gross - a.gross || b.spread - a.spread || a.betweenLy - b.betweenLy)
  return {pairs: pairs.slice(0, 30), candidatePairs: pairs.length, truncated: pairs.length > 30}
}

module.exports = {rankTradeCorridors}
