// Where the ship is along a planned route, and safe restoring of a route saved in the browser.
// Loaded as a plain script in the page and as a CommonJS module in node.
(function (root) {
  const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

  // reached: index of the furthest stop already visited (-1 for none). A system that appears twice on a
  // loop counts as the furthest matching stop not behind the ship.
  function progress (stops, system, reached = -1) {
    let at = reached
    if (system) for (let i = Math.max(0, reached); i < stops.length; i++) if (same(stops[i].system, system)) { at = i; break }
    const jumpsLeft = stops.slice(at + 1).reduce((n, s) => n + (s.jumps || 0), 0)
    const done = at >= stops.length - 1
    return {at, next: done ? null : at + 1, jumpsLeft, done}
  }

  const MAX_AGE = 30 * 24 * 3600 * 1000
  function restore (text, now = Date.now()) {
    try {
      const saved = JSON.parse(text), plan = saved && saved.plan
      if (!plan || !['neutron', 'riches'].includes(plan.type) || !Array.isArray(plan.stops) || !plan.stops.length || plan.stops.length > 2000) return null
      for (const s of plan.stops) {
        if (typeof s.system !== 'string' || !Array.isArray(s.position) || s.position.length !== 3 || !s.position.every(Number.isFinite)) return null
        if (!Array.isArray(s.bodies)) s.bodies = []
      }
      const age = now - Date.parse(plan.plannedAt)
      if (!(age >= 0 && age < MAX_AGE)) return null
      return {plan, reached: Number.isInteger(saved.reached) ? Math.max(-1, Math.min(plan.stops.length - 1, saved.reached)) : -1}
    } catch { return null }
  }

  // Trades at or above the threshold that have not been announced yet, richest first. `seen` is updated.
  function tradeAlerts (pairs, minGross, seen) {
    const out = []
    for (const p of pairs) {
      if (!(p.gross >= minGross)) continue
      const key = [p.commodity, p.seller.marketId ?? p.seller.station, p.buyer.marketId ?? p.buyer.station].join('|')
      if (seen.has(key)) continue
      seen.add(key); out.push(p)
    }
    return out.sort((a, b) => b.gross - a.gross)
  }

  const api = {progress, restore, tradeAlerts}
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.AtlasPlan = api
})(typeof self !== 'undefined' ? self : this)
