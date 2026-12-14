'use strict'
// Rare-star search and permit-locked systems, both read from Spansh's public search. Only system names are sent.
const BODIES = 'https://spansh.co.uk/api/bodies/search', SYSTEMS = 'https://spansh.co.uk/api/systems/search', AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
const GROUPS = {
  blackholes: {label: 'Black holes', types: ['Black Hole', 'Supermassive Black Hole']},
  neutron: {label: 'Neutron stars', types: ['Neutron Star']},
  whitedwarfs: {label: 'White dwarfs', types: ['D', 'DA', 'DAB', 'DAV', 'DAZ', 'DB', 'DBV', 'DBZ', 'DC', 'DCV', 'DQ'].map(t => `White Dwarf (${t}) Star`)},
  wolfrayet: {label: 'Wolf-Rayet stars', types: ['Wolf-Rayet Star', 'Wolf-Rayet C Star', 'Wolf-Rayet N Star', 'Wolf-Rayet NC Star', 'Wolf-Rayet O Star']},
  carbon: {label: 'Carbon and S-type stars', types: ['C Star', 'CJ Star', 'CN Star', 'MS-type Star', 'S-type Star']},
  ostars: {label: 'O-type blue giants', types: ['O (Blue-White) Star']},
  supergiants: {label: 'Supergiants', types: ['A (Blue-White super giant) Star', 'B (Blue-White super giant) Star', 'F (White super giant) Star', 'G (White-Yellow super giant) Star', 'M (Red super giant) Star']},
  herbig: {label: 'Herbig Ae/Be stars', types: ['Herbig Ae/Be Star']},
}

function poster(fetchImpl) {
  return async (url, body) => {
    let res
    try { res = await fetchImpl(url, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(25000), redirect: 'error'}) }
    catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
    if (!res.ok) throw fail(502, 'Spansh could not search right now')
    const json = await res.json().catch(() => ({}))
    return {count: Number(json.count) || 0, results: Array.isArray(json.results) ? json.results : []}
  }
}
const from = (system, position) => Array.isArray(position) ? {reference_coords: {x: position[0], y: position[1], z: position[2]}} : {reference_system: system}
const jumpsFor = (ly, range) => range > 0 ? Math.max(1, Math.ceil(ly / range)) : null

function createStarSearch({fetchImpl = fetch, now = () => Date.now()} = {}) {
  const post = poster(fetchImpl), cache = new Map()
  return async function search({system, position = null, type, jumpRange = null}) {
    const group = GROUPS[type]
    if (!group) throw fail(400, `Choose a star type: ${Object.keys(GROUPS).join(', ')}`)
    if (!system) throw fail(409, 'No recorded system. Start Elite so the cockpit knows where you are.')
    const key = [String(system).toLowerCase(), type, Math.round(jumpRange || 0)].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    const found = await post(BODIES, {filters: {subtype: {value: group.types}}, sort: [{distance: {direction: 'asc'}}], size: 100, page: 0, ...from(system, position)})
    const bySystem = new Map()
    for (const b of found.results) {
      const row = bySystem.get(b.system_name)
      if (row) { if (b.subtype !== row.subtype && !row.also.includes(b.subtype)) row.also.push(b.subtype); continue }
      bySystem.set(b.system_name, {system: b.system_name, star: b.name, subtype: b.subtype, also: [], distanceLy: Math.round(b.distance * 10) / 10, jumps: jumpsFor(b.distance, jumpRange),
        arrivalLs: Number.isFinite(b.distance_to_arrival) ? Math.round(b.distance_to_arrival) : null, mainStar: b.is_main_star === true, state: 'unknown', unscanned: null, bodyCount: null})
    }
    // One more request tells how much of each system has been scanned.
    const names = [...bySystem.keys()]
    if (names.length) {
      const held = await post(SYSTEMS, {filters: {name: {value: names}}, size: 500, page: 0})
      for (const s of held.results) {
        const row = bySystem.get(s.name); if (!row) continue
        const listed = Array.isArray(s.bodies) ? s.bodies.length : 0, count = Number.isFinite(s.body_count) && s.body_count > 0 ? s.body_count : null
        row.bodyCount = count
        if (count === null) row.state = 'unsurveyed'
        else if (listed < count) { row.state = 'partial'; row.unscanned = count - listed }
        else { row.state = 'complete'; row.unscanned = 0 }
      }
    }
    const stars = [...bySystem.values()], counts = {complete: 0, partial: 0, unsurveyed: 0}
    for (const s of stars) if (s.state in counts) counts[s.state]++
    const data = {system, type, label: group.label, known: found.count, stars, counts, checkedAt: new Date(now()).toISOString()}
    cache.set(key, {at: now(), data}); if (cache.size > 40) cache.delete(cache.keys().next().value)
    return data
  }
}

// Permit-locked systems nearest the ship. A lock with no population and no known permit has no public explanation.
function createLockedSearch({fetchImpl = fetch, now = () => Date.now()} = {}) {
  const post = poster(fetchImpl), cache = new Map()
  return async function locked({system, position = null, jumpRange = null}) {
    if (!system) throw fail(409, 'No recorded system. Start Elite so the cockpit knows where you are.')
    const key = String(system).toLowerCase() + '|' + Math.round(jumpRange || 0), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    const r = await post(SYSTEMS, {filters: {needs_permit: {value: true}}, sort: [{distance: {direction: 'asc'}}], size: 60, page: 0, ...from(system, position)})
    const data = {system, total: r.count, systems: r.results.map(s => ({name: s.name, distanceLy: Math.round(s.distance), jumps: jumpsFor(s.distance, jumpRange), population: Number(s.population) || 0,
      permitKnown: s.known_permit === true, unexplained: !(Number(s.population) > 0) && s.known_permit !== true}))}
    cache.set(key, {at: now(), data}); if (cache.size > 20) cache.delete(cache.keys().next().value)
    return data
  }
}

function createStarSearchHandler({journeyReader, search = createStarSearch(), locked = createLockedSearch()}) {
  return (req, res, next) => {
    const [pathname, query = ''] = req.url.split('?')
    if (pathname !== '/cockpit/star-search' && pathname !== '/cockpit/locked-systems') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    Promise.resolve().then(() => {
      const journey = journeyReader(), jumpRange = journey.routeProfile?.maxJumpRange ?? null
      const position = Array.isArray(journey.position) ? {position: journey.position} : {}
      return pathname === '/cockpit/locked-systems' ? locked({system: journey.system, ...position, jumpRange}) : search({system: journey.system, ...position, type: new URLSearchParams(query).get('type') || 'blackholes', jumpRange})
    }).then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'The search failed'})) })
  }
}

module.exports = {GROUPS, createStarSearch, createLockedSearch, createStarSearchHandler}
