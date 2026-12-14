'use strict'
// First-discovery finder: nearby systems where nobody has reported a scan, and the directions where the least is scanned.
// Public data shows where no scan was reported, not where nobody has been: a commander flying without a companion
// tool leaves no trace. Only system names and coordinates are sent to Spansh.
const SEARCH = 'https://spansh.co.uk/api/systems/search', AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
const round1 = v => Math.round(v * 10) / 10

// Spansh's body_count is the full count a discovery scan reported; it is absent when nobody recorded one.
// 'partial': the count is on record and exceeds the bodies scanned, so unscanned bodies are known to exist.
// 'unsurveyed': no count on record and at most the arrival star scanned. A count of one is a lone star: nothing to find.
function survey(s) {
  if (!s || s.population > 0) return {kind: null, state: 'populated'}
  const listed = Array.isArray(s.bodies) ? s.bodies.length : 0, count = Number.isFinite(s.body_count) && s.body_count > 0 ? s.body_count : null
  if (count === null) return listed <= 1 ? {kind: 'unsurveyed', listed, count} : {kind: null, state: 'surveyed'}
  if (count === 1) return {kind: null, state: 'loneStar'}
  return listed < count ? {kind: 'partial', listed, count} : {kind: null, state: 'surveyed'}
}
const classify = s => survey(s).kind

// A rule of thumb from the arrival star: warm main-sequence stars most often carry terraformable and living worlds.
function odds(subtype) {
  const s = String(subtype || '')
  if (!s) return {level: 'unknown', rank: 2, text: 'Star not on record'}
  if (/neutron|black hole|white dwarf|wolf-rayet/i.test(s)) return {level: 'notable', rank: 3, text: 'A rare star, worth a tag on its own'}
  if (/^[AFGK] /.test(s)) return {level: 'good', rank: 3, text: 'Good odds of valuable worlds'}
  if (/^M /.test(s)) return {level: 'fair', rank: 1, text: 'Common star, modest odds'}
  return {level: 'low', rank: 0, text: 'Low odds of valuable worlds'}
}

function pickCandidates(results, {jumpRange} = {}) {
  const out = []
  for (const s of results || []) {
    const v = survey(s)
    if (!v.kind) continue
    const star = (s.bodies || []).find(b => b.type === 'Star')?.subtype || null, o = odds(star)
    out.push({name: s.name, kind: v.kind, bodyCount: v.count, unscanned: v.count ? v.count - v.listed : null, distanceLy: round1(s.distance),
      jumps: jumpRange > 0 ? Math.max(1, Math.ceil(s.distance / jumpRange)) : null, star, odds: o, position: [s.x, s.y, s.z], updatedAt: s.updated_at || null})
  }
  const tier = c => c.kind === 'partial' ? 0 : 1
  return out.sort((a, b) => tier(a) - tier(b) || (tier(a) ? b.odds.rank - a.odds.rank : 0) || a.distanceLy - b.distanceLy)
}

const COMPASS = ['toward the core', 'core and east', 'east', 'rim and east', 'toward the rim', 'rim and west', 'west', 'core and west']
// Eight directions in the galactic plane at each distance. +z points to the galactic core.
function probePoints(position, distances = [300, 600]) {
  const out = []
  for (const d of distances) for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4
    out.push({position: [Math.round(position[0] + d * Math.sin(a)), position[1], Math.round(position[2] + d * Math.cos(a))], distanceLy: d, heading: COMPASS[i]})
  }
  return out
}

function createFinder({fetchImpl = fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms))} = {}) {
  const cache = new Map()
  async function search(body) {
    let res
    try { res = await fetchImpl(SEARCH, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(20000), redirect: 'error'}) }
    catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
    if (!res.ok) throw fail(502, 'Spansh could not search right now')
    const json = await res.json().catch(() => ({}))
    return {count: Number(json.count) || 0, results: Array.isArray(json.results) ? json.results : []}
  }
  return async function find({system, position, radiusLy = 60, jumpRange = null}) {
    const placed = Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)
    if (!system || !placed) throw fail(409, 'No recorded system. Start Elite so the cockpit knows where you are.')
    const key = [String(system).toLowerCase(), radiusLy, Math.round(jumpRange || 0)].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    // Nearby: every known system out to the radius, up to 1,500 of them.
    const near = []; let total = 0
    for (let page = 0; page < 3; page++) {
      const r = await search({filters: {distance: {min: '0', max: String(radiusLy)}}, sort: [{distance: {direction: 'asc'}}], size: 500, page, ...(Array.isArray(position) ? {reference_coords: {x: position[0], y: position[1], z: position[2]}} : {reference_system: system})})
      total = r.count; near.push(...r.results)
      if (r.results.length < 500) break
      await sleep(250)
    }
    // Farther out: a 20 light-year sample at each probe point says how much of that region is scanned.
    const regions = []
    for (const p of probePoints(position)) {
      await sleep(250)
      const [x, y, z] = p.position
      const r = await search({filters: {distance: {min: '0', max: '20'}}, sort: [{distance: {direction: 'asc'}}], size: 100, page: 0, reference_coords: {x, y, z}})
      const untouched = r.results.filter(s => classify(s)), target = untouched[0] || r.results[0] || null
      regions.push({heading: p.heading, distanceLy: p.distanceLy, jumps: jumpRange > 0 ? Math.ceil(p.distanceLy / jumpRange) : null, known: r.count, sampled: r.results.length,
        untouchedPct: r.results.length ? Math.round(100 * untouched.length / r.results.length) : null, target: target ? target.name : null, targetUntouched: !!untouched[0]})
    }
    regions.sort((a, b) => (b.untouchedPct ?? -1) - (a.untouchedPct ?? -1) || a.known - b.known || a.distanceLy - b.distanceLy)
    const picked = pickCandidates(near, {jumpRange}), counts = {partial: 0, unsurveyed: 0, loneStars: 0, surveyed: 0}
    for (const n of near) { const v = survey(n); if (v.kind) counts[v.kind]++; else if (v.state === 'loneStar') counts.loneStars++; else if (v.state === 'surveyed') counts.surveyed++ }
    const data = {system, radiusLy, jumpRange, checked: near.length, known: total, truncated: total > near.length, counts,
      candidates: [...picked.filter(c => c.kind === 'partial').slice(0, 40), ...picked.filter(c => c.kind === 'unsurveyed').slice(0, 40)], regions, checkedAt: new Date(now()).toISOString(),
      notice: 'These are systems with unscanned bodies or no survey on public record. A commander flying without a companion tool leaves no record, so the game has the last word: an undiscovered body shows no "first discovered by" line in the system map. Sell your data at a station to claim the tag.'}
    cache.set(key, {at: now(), data}); if (cache.size > 30) cache.delete(cache.keys().next().value)
    return data
  }
}

// GET /cockpit/first-discovery?radius=60 answers for the ship's recorded position and jump range.
function createFirstDiscoveryHandler({journeyReader, finder = createFinder()}) {
  return (req, res, next) => {
    const [pathname, query = ''] = req.url.split('?')
    if (pathname !== '/cockpit/first-discovery') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    const radius = Number(new URLSearchParams(query).get('radius') || 60)
    Promise.resolve().then(() => {
      if (![30, 60, 100].includes(radius)) throw fail(400, 'Choose a radius of 30, 60 or 100 light-years')
      const journey = journeyReader()
      return finder({system: journey.system, position: journey.position, radiusLy: radius, jumpRange: journey.routeProfile?.maxJumpRange ?? null})
    }).then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'First-discovery finder failed'})) })
  }
}

module.exports = {classify, odds, pickCandidates, probePoints, createFinder, createFirstDiscoveryHandler}
