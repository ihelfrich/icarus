'use strict'
// Colony planner: which empty systems can be claimed from a populated one, and what a construction site still needs.
// Candidate systems come from Spansh's system search (only the anchor system's name is sent). Construction
// progress comes from the commander's own journal.
const fs = require('fs'), path = require('path')
const {commodityName} = require('./hauler')

// Checked on 14 Dec 2026. Range and claim window: Frontier's guide. Port deadline and retry wait: the community wiki.
const RULES = {claimRangeLy: 15, beaconHours: 24, primaryPortWeeks: 4, retryDays: 3, oneClaimAtATime: true,
  claimCost: 'The claim price depends on the type of port you choose. The colonisation contact shows the price before you pay.',
  source: 'https://www.elitedangerous.com/news/system-colonisation-guide'}
const AGENT = 'EliteCockpit/1.0', SEARCH = 'https://spansh.co.uk/api/systems/search'
const fail = (status, message) => Object.assign(new Error(message), {status})
const cleanName = v => typeof v === 'string' && v.trim() && v.length <= 100 && !/[\x00-\x1f]/.test(v) ? v.trim() : null
const round1 = v => Math.round(v * 10) / 10
const SCOOPABLE = /^[OBAFGKM] /

function highlights(bodies) {
  const has = re => bodies.some(b => b.type === 'Planet' && re.test(b.subtype || ''))
  const out = []
  if (has(/earth-like/i)) out.push('Earth-like world')
  if (has(/water world/i)) out.push('Water world')
  if (has(/ammonia world/i)) out.push('Ammonia world')
  if (bodies.some(b => /^terraformable$/i.test(b.terraforming_state || ''))) out.push('Terraformable world')
  if (has(/gas giant/i)) out.push('Gas giant')
  return out
}

// Empty, unlocked systems in claim range. More bodies means more places to build, so that leads the ranking;
// notable worlds and a short haul from a large-pad market break ties.
function rankCandidates(results, {stationsNear = () => [], supplierRadiusLy = 60} = {}) {
  const out = []
  for (const s of results || []) {
    if (!s || s.population > 0 || s.needs_permit || !(s.distance <= RULES.claimRangeLy)) continue
    const bodies = Array.isArray(s.bodies) ? s.bodies : [], stars = bodies.filter(b => b.type === 'Star')
    const main = stars.find(b => b.is_main_star) || stars.slice().sort((a, b) => (a.distance_to_arrival || 0) - (b.distance_to_arrival || 0))[0]
    const position = [s.x, s.y, s.z]
    let supplier = null, nearest = null
    if (position.every(Number.isFinite)) {
      for (const st of stationsNear({center: position, radiusLy: supplierRadiusLy})) {
        if (st.carrier || st.pad < 3) continue
        const d = Math.hypot(...st.position.map((v, i) => v - position[i]))
        if (nearest === null || d < nearest) { nearest = d; supplier = st.system }
      }
    }
    const notes = highlights(bodies), bodyCount = Math.max(Number(s.body_count) || 0, bodies.length)
    out.push({name: s.name, distanceLy: round1(s.distance), position, bodyCount, stars: stars.length, planets: bodies.filter(b => b.type === 'Planet').length,
      primaryStar: main ? main.subtype : null, scoopable: !!main && SCOOPABLE.test(main.subtype || ''), highlights: notes,
      nearestSupplierLy: nearest === null ? null : round1(nearest), supplier, updatedAt: s.updated_at || null,
      score: bodyCount * 10 + notes.length * 15 - (nearest === null ? 30 : Math.min(30, nearest / 2))})
  }
  return out.sort((a, b) => b.score - a.score || a.distanceLy - b.distanceLy)
}

function createCandidateFinder({fetchImpl = fetch, now = () => Date.now()} = {}) {
  const cache = new Map()
  return async function find(anchor) {
    const name = cleanName(anchor)
    if (!name) throw fail(400, 'Choose a populated system to claim from')
    const key = name.toLowerCase(), hit = cache.get(key)
    if (hit && now() - hit.at < 600000) return hit.data
    const body = {filters: {distance: {min: '0', max: String(RULES.claimRangeLy)}, population: {comparison: '<=>', value: [0, 0]}}, sort: [{distance: {direction: 'asc'}}], size: 100, page: 0, reference_system: name}
    let res
    try { res = await fetchImpl(SEARCH, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(15000), redirect: 'error'}) }
    catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
    if (!res.ok) throw fail(res.status === 400 ? 404 : 502, res.status === 400 ? `Spansh does not know a system called ${name}` : 'Spansh could not search right now')
    const json = await res.json().catch(() => ({})), data = {anchor: name, count: Number(json.count) || 0, results: Array.isArray(json.results) ? json.results : []}
    cache.set(key, {at: now(), data})
    if (cache.size > 50) cache.delete(cache.keys().next().value)
    return data
  }
}

const commodityId = name => String(name || '').replace(/^\$/, '').replace(/_name;$/i, '').toLowerCase()

// Claims and construction depots from journal events, oldest first. The newest depot reading wins.
function readColony(events) {
  const claims = new Map(), depots = new Map(), positions = new Map(), docks = new Map()
  let lastClaim = null
  for (const e of events || []) {
    if ((e.event === 'FSDJump' || e.event === 'Location') && Array.isArray(e.StarPos)) positions.set(e.StarSystem, e.StarPos)
    else if (e.event === 'Docked') docks.set(e.MarketID, {station: e.StationName, system: e.StarSystem})
    else if (e.event === 'ColonisationSystemClaim') {
      lastClaim = {system: e.StarSystem, claimedAt: e.timestamp, beaconDeployedAt: null, portDeadline: new Date(Date.parse(e.timestamp) + RULES.primaryPortWeeks * 7 * 864e5).toISOString()}
      claims.set(e.StarSystem, lastClaim)
    } else if (e.event === 'ColonisationBeaconDeployed') { if (lastClaim) lastClaim.beaconDeployedAt = e.timestamp }
    else if (e.event === 'ColonisationSystemClaimRelease') { claims.delete(e.StarSystem); if (lastClaim && lastClaim.system === e.StarSystem) lastClaim = null }
    else if (e.event === 'ColonisationConstructionDepot') {
      const dock = docks.get(e.MarketID) || {}
      const resources = (e.ResourcesRequired || []).map(r => { const id = commodityId(r.Name), required = Number(r.RequiredAmount) || 0, provided = Number(r.ProvidedAmount) || 0
        return {id, name: r.Name_Localised || commodityName(id), required, provided, remaining: Math.max(0, required - provided), payment: Number(r.Payment) || 0} })
      depots.set(e.MarketID, {marketId: e.MarketID, station: dock.station || null, system: dock.system || null, position: positions.get(dock.system) || null,
        progressPct: Math.round((Number(e.ConstructionProgress) || 0) * 100), complete: !!e.ConstructionComplete, failed: !!e.ConstructionFailed, resources,
        requiredTonnes: resources.reduce((a, r) => a + r.required, 0), remainingTonnes: resources.reduce((a, r) => a + r.remaining, 0), updatedAt: e.timestamp})
    }
  }
  return {claims: [...claims.values()], depots: [...depots.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))}
}

// For each good a depot still needs: the nearest market with enough stock and a pad the ship fits.
function haulPlan(depot, {cargo, pad = 3, offersFor, radiusLy = 150, maxAgeDays = 7}) {
  const items = []
  for (const r of depot.resources.filter(r => r.remaining > 0)) {
    const offers = depot.position ? offersFor({commodity: r.id, side: 'exports', center: depot.position, radiusLy, maxAgeDays}) : []
    const fits = offers.filter(o => o.pad >= pad && o.volume > 0 && o.price > 0), full = fits.filter(o => o.volume >= Math.min(r.remaining, cargo))
    const seller = (full.length ? full : fits).slice().sort((a, b) => a.distanceLy - b.distanceLy)[0] || null
    items.push({id: r.id, name: r.name, remaining: r.remaining, payment: r.payment, seller, short: !!seller && !full.length, load:seller?Math.min(cargo,r.remaining,seller.volume):0,unpriced:seller?Math.max(0,r.remaining-seller.volume):r.remaining,cost: seller ? seller.price * Math.min(seller.volume,r.remaining) : null})
  }
  items.sort((a, b) => b.remaining - a.remaining)
  return {items, trips: Math.ceil(depot.remainingTonnes / Math.max(1, cargo)), cost: items.reduce((a, i) => a + (i.cost || 0), 0), unsourced: items.filter(i => !i.seller).length}
}

// Reads colonisation events out of the journals. Each journal is parsed once and again only when it grows.
function createColonyReader(dir) {
  const files = new Map()
  let stamp = '', held = {claims: [], depots: []}
  return function read() {
    let names
    try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort() } catch { return held }
    const sizes = names.map(n => { try { return fs.statSync(path.join(dir, n)).size } catch { return -1 } })
    const now = names.map((n, i) => n + ':' + sizes[i]).join('|')
    if (now === stamp) return held
    names.forEach((n, i) => {
      const had = files.get(n)
      if (had && had.size === sizes[i]) return
      const events = []
      let colonial = false
      try {
        for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) {
          if (!/"event":"(Colonisation\w*|Docked|FSDJump|Location)"/.test(line)) continue
          try { const e = JSON.parse(line); colonial = colonial || /^Colonisation/.test(e.event)
            events.push(/^Colonisation/.test(e.event) ? e : {timestamp: e.timestamp, event: e.event, StarSystem: e.StarSystem, StarPos: e.StarPos, StationName: e.StationName, MarketID: e.MarketID}) } catch {}
        }
      } catch {}
      files.set(n, {size: sizes[i], events, colonial})
    })
    stamp = now
    const used = names.map(n => files.get(n)).filter(Boolean)
    held = used.some(f => f.colonial) ? readColony(used.flatMap(f => f.events)) : {claims: [], depots: []}
    return held
  }
}

module.exports = {RULES, rankCandidates, createCandidateFinder, readColony, haulPlan, createColonyReader}
