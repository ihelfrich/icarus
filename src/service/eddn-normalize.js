'use strict'
// Turn one decoded EDDN envelope into plain records for the galaxy store and live feed.
// Never reads header.uploaderID: nothing that identifies a commander leaves this function.

const validPosition = p => Array.isArray(p) && p.length === 3 && p.every(v => typeof v === 'number' && Number.isFinite(v))
const num = v => typeof v === 'number' && Number.isFinite(v) ? v : 0
const economyName = v => typeof v === 'string' && v ? v.replace(/^\$economy_/i, '').replace(/;$/, '') : null

const JUMP = new Set(['FSDJump', 'CarrierJump'])
const SCAN = new Set(['Scan', 'FSSDiscoveryScan', 'SAASignalsFound', 'FSSBodySignals'])
const SCHEMA_EVENT = {'fssdiscoveryscan/1': 'scan', 'fssbodysignals/1': 'scan', 'scanorganic/1': 'organic', 'codexentry/1': 'codex'}

function normalize(envelope) {
  try { return records(envelope) } catch { return [] }
}

function records(envelope) {
  if (!envelope || typeof envelope !== 'object' || !envelope.message || typeof envelope.message !== 'object') return []
  const schema = String(envelope.$schemaRef || '').split('/schemas/')[1] || ''
  const m = envelope.message
  const at = Date.parse(m.timestamp || '') || Date.parse((envelope.header && envelope.header.gatewayTimestamp) || '') || Date.now()
  const out = []

  if (schema === 'commodity/3') {
    if (!Number.isFinite(m.marketId) || !Array.isArray(m.commodities)) return []
    const rows = m.commodities
      .filter(c => c && typeof c.name === 'string' && (num(c.stock) > 0 || num(c.demand) > 0))
      .map(c => ({commodity: c.name.toLowerCase(), buyPrice: num(c.buyPrice), sellPrice: num(c.sellPrice), stock: num(c.stock), demand: num(c.demand)}))
    return [{kind: 'market', marketId: m.marketId, systemName: m.systemName || null, stationName: m.stationName || null, stationType: m.stationType || null,
      updatedAt: new Date(at).toISOString(), rows}]
  }

  if (schema === 'navroute/1') {
    const hops = Array.isArray(m.Route) ? m.Route.filter(h => h && validPosition(h.StarPos)) : []
    for (const h of hops) out.push({kind: 'system', systemAddress: Number.isFinite(h.SystemAddress) ? h.SystemAddress : null, name: h.StarSystem || null, position: h.StarPos})
    for (let i = 1; i < hops.length; i++) out.push({kind: 'lane', from: hops[i - 1].StarPos, to: hops[i].StarPos, neutron: hops[i - 1].StarClass === 'N', at})
    return out
  }

  const position = validPosition(m.StarPos) ? m.StarPos : null
  const systemName = m.StarSystem || m.System || m.systemName || null
  if (position) out.push({kind: 'system', systemAddress: Number.isFinite(m.SystemAddress) ? m.SystemAddress : null, name: systemName, position})

  let type = SCHEMA_EVENT[schema] || null
  if (schema === 'journal/1') {
    if (JUMP.has(m.event)) type = 'jump'
    else if (SCAN.has(m.event)) type = 'scan'
    else if (m.event === 'Docked') {
      type = 'dock'
      if (Number.isFinite(m.MarketID)) out.push({kind: 'station', marketId: m.MarketID, systemAddress: Number.isFinite(m.SystemAddress) ? m.SystemAddress : null,
        systemName, stationName: m.StationName || null, stationType: m.StationType || null, pads: m.LandingPads && typeof m.LandingPads === 'object' ? m.LandingPads : null,
        arrivalLs: Number.isFinite(m.DistFromStarLS) ? m.DistFromStarLS : null, economy: economyName(m.StationEconomy)})
    }
  }
  if (type && position) out.push({kind: 'event', type, position, at})
  return out
}

module.exports = {normalize}
