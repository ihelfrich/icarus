(function (root) {
  'use strict'
  function finiteNonnegative(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
  }
  function evaluate(local, report, requestedTons, minimumPad) {
    const buy = finiteNonnegative(local && local.buy)
    const stock = finiteNonnegative(local && local.stock)
    const sell = finiteNonnegative(report && report.price)
    const demand = finiteNonnegative(report && report.volume)
    const pad = finiteNonnegative(report && report.pad)
    const tons = Number(requestedTons)
    if (!buy || !sell || !Number.isInteger(tons) || tons < 1 || tons > 100000) return null
    if (minimumPad && (pad === null || pad < minimumPad)) return null
    if (stock === 0 || demand === 0) return null
    const executableTons = Math.min(tons, stock === null ? tons : stock, demand === null ? tons : demand)
    const spread = sell - buy
    return {
      station: report.station,
      system: report.system,
      distanceLy: report.distanceLy,
      arrivalLs: report.arrivalLs,
      updatedAt: report.updatedAt,
      pad,
      buy,
      sell,
      stock,
      demand,
      requestedTons: tons,
      executableTons,
      spread,
      purchaseCost: buy * executableTons,
      grossSpread: spread * executableTons,
      volumeUncertain: stock === null || demand === null,
      quantityLimited: executableTons < tons
    }
  }
  function rank(local, reports, requestedTons, minimumPad, order = 'gross') {
    if (!Array.isArray(reports)) return []
    const rows = reports.map(report => evaluate(local, report, requestedTons, minimumPad)).filter(Boolean)
    const ascending = field => (a, b) => (a[field] ?? Infinity) - (b[field] ?? Infinity)
    const primary = order === 'distance' ? ascending('distanceLy')
      : order === 'arrival' ? ascending('arrivalLs')
      : order === 'freshness' ? (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
      : (a, b) => b.grossSpread - a.grossSpread
    return rows.sort((a, b) => primary(a, b) || b.grossSpread - a.grossSpread || ascending('distanceLy')(a, b))
  }
  const api = { evaluate, rank }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.EliteTradeRun = api
})(typeof window !== 'undefined' ? window : globalThis)
