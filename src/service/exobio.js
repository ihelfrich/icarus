// Exobiology planner: which nearby landable bodies carry biological signals, what they probably hold and what the trip pays per hour.
// Body reports come from Spansh; habitats and payouts come from Canonn's codex statistics (scripts/build-exobio-species.js).
// It reads public data only. It never touches the game.
const SPECIES = require('./data/exobio-species.json').species

const ASSUMPTIONS = Object.freeze({
  jumpMinutes: 1, landingMinutes: 4, sampleMinutes: 5, extraBodyMinutes: 1.5,
  note: 'Times are estimates: one minute a jump, supercruise by arrival distance, four minutes to land and leave, five minutes a species. Payouts are base values. The first commander to sell a species from a body gets a bonus on top, reported as several times the base value. A body listed here with a reported species has probably paid that bonus already.'
})
const fail = (statusCode, message) => Object.assign(new Error(message), {statusCode})
const bioCount = body => Number((body.signals || []).find(s => s.name === 'Biological')?.count) || 0
const parentStar = body => (body.parents || []).find(p => p && p.type === 'Star' && p.subtype)?.subtype || null
// A habitat list is either plain names or a count of sightings per name; the counts say how common the species is in that setting.
const has = (set, key) => Array.isArray(set) ? set.includes(key) : Object.hasOwn(set, key)
const sightings = (s, body) => Array.isArray(s.atmos) || Array.isArray(s.bodies) ? s.count : s.atmos[body.atmosphere || 'No atmosphere'] * s.bodies[body.subtype] / Object.values(s.bodies).reduce((n, v) => n + v, 0)
const GEOLOGY = /fumarole|gas vent|lava spout|geyser|ice crystals|magma/i
const within = (range, v) => !range || !Number.isFinite(v) || (v >= range[0] && v <= range[1])

function candidates(body, species = SPECIES) {
  const atmosphere = body.atmosphere || 'No atmosphere', star = parentStar(body)
  return species.filter(s => has(s.bodies, body.subtype) && has(s.atmos, atmosphere) && within(s.gravity, body.gravity) && within(s.temperature, body.surface_temperature)
    && (!star || !s.stars.length || s.stars.includes(star)))
}

function appraise(body, species = SPECIES) {
  const signals = bioCount(body)
  if (!signals) return null
  const known = [...new Map((body.landmarks || []).filter(l => l.subtype && Number(l.value) > 0 && !GEOLOGY.test(l.subtype)).map(l => [l.subtype, {name: l.subtype, genus: l.type || l.subtype.split(' ')[0], value: Number(l.value)}])).values()].slice(0, signals)
  const taken = new Set(known.map(k => k.genus)), genera = new Map()
  for (const s of candidates(body, species)) {
    if (taken.has(s.genus)) continue
    const g = genera.get(s.genus) || {genus: s.genus, seen: 0, sum: 0, best: 0, floor: Infinity, species: []}
    const seen = sightings(s, body); g.seen += seen; g.sum += seen * s.value; g.best = Math.max(g.best, s.value); g.floor = Math.min(g.floor, s.value); g.species.push(s.name)
    genera.set(s.genus, g)
  }
  const open = Math.max(0, signals - known.length), all = (open ? [...genera.values()] : []).map(g => ({genus: g.genus, seen: g.seen, value: Math.round(g.sum / g.seen), best: g.best, floor: g.floor, species: g.species}))
  const top = (key, direction = -1) => [...all].sort((a, b) => direction * (a[key] - b[key])).slice(0, open).reduce((n, g) => n + g[key], 0)
  const base = known.reduce((n, k) => n + k.value, 0)
  return {signals, known, unexplained: Math.max(0, open - all.length), likely: all.sort((a, b) => b.value - a.value),
    typical: base + [...all].sort((a, b) => b.seen - a.seen).slice(0, open).reduce((n, g) => n + g.value, 0), best: base + top('best'), floor: base + top('floor', 1)}
}

// Supercruise time grows slowly with distance: about three minutes for 1,000 ls and seven for 100,000 ls.
const cruiseMinutes = ls => 0.9 * Math.log(1 + Math.max(0, Number(ls) || 0) / 50)

function plan({bodies, jumpRange, species = SPECIES}) {
  const range = Number.isFinite(jumpRange) && jumpRange > 0 ? jumpRange : 30, systems = new Map()
  for (const body of bodies) {
    const worth = appraise(body, species)
    if (!worth) continue
    const name = body.system_name || body.name, sys = systems.get(name) || {system: name, distanceLy: Number(body.distance) || 0, position: [body.system_x ?? body.x, body.system_y ?? body.y, body.system_z ?? body.z], bodies: []}
    sys.bodies.push({name: body.name, type: body.subtype, atmosphere: body.atmosphere || 'No atmosphere', gravity: Number.isFinite(body.gravity) ? Number(body.gravity.toFixed(2)) : null,
      temperature: Number.isFinite(body.surface_temperature) ? Math.round(body.surface_temperature) : null, arrivalLs: Math.round(Number(body.distance_to_arrival) || 0), star: parentStar(body), reportedAt: body.updated_at || null, ...worth})
    systems.set(name, sys)
  }
  const ranked = [...systems.values()].map(sys => {
    const sum = key => sys.bodies.reduce((n, b) => n + b[key], 0), jumps = sys.distanceLy > 0 ? Math.ceil(sys.distanceLy / range) : 0
    const minutes = jumps * ASSUMPTIONS.jumpMinutes + cruiseMinutes(Math.max(...sys.bodies.map(b => b.arrivalLs))) + (sys.bodies.length - 1) * ASSUMPTIONS.extraBodyMinutes
      + sys.bodies.length * ASSUMPTIONS.landingMinutes + sum('signals') * ASSUMPTIONS.sampleMinutes
    const typical = sum('typical')
    sys.bodies.sort((a, b) => b.typical - a.typical)
    return {...sys, distanceLy: Number(sys.distanceLy.toFixed(1)), jumps, signals: sum('signals'), typical, best: sum('best'), floor: sum('floor'), minutes: Number(minutes.toFixed(1)), perHour: Math.round(typical / Number(minutes.toFixed(1)) * 60)}
  }).sort((a, b) => b.perHour - a.perHour)
  return {systems: ranked, assumptions: ASSUMPTIONS}
}

function createPlanner({fetchImpl = fetch, now = () => Date.now(), species = SPECIES, maxPages = 3, cacheMs = 10 * 60e3} = {}) {
  const cache = new Map()
  async function search(position, radiusLy) {
    const key = position.map(v => Math.round(v)).join(',') + '|' + radiusLy, hit = cache.get(key)
    if (hit && now() - hit.at < cacheMs) return hit
    const bodies = []
    let known = 0
    for (let page = 0; page < maxPages; page++) {
      const response = await fetchImpl('https://spansh.co.uk/api/bodies/search', {method: 'POST', headers: {'Content-Type': 'application/json'}, signal: AbortSignal.timeout(25000), body: JSON.stringify({
        filters: {distance: {min: '0', max: String(radiusLy)}, is_landable: {value: true}, signals: [{comparison: '<=>', count: [1, 99], name: 'Biological'}]},
        sort: [{distance: {direction: 'asc'}}], size: 100, page, reference_coords: {x: position[0], y: position[1], z: position[2]}})}).catch(() => null)
      if (!response || !response.ok) throw fail(502, `Spansh did not answer${response ? ` (${response.status})` : ''}; the body list is unavailable`)
      const data = await response.json(), results = Array.isArray(data.results) ? data.results : []
      known = Number(data.count) || results.length; bodies.push(...results)
      if (results.length < 100 || bodies.length >= known) break
    }
    const entry = {at: now(), bodies, known}
    cache.set(key, entry); if (cache.size > 20) cache.delete(cache.keys().next().value)
    return entry
  }
  async function find({position, radiusLy = 60, jumpRange}) {
    if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) throw fail(409, 'No recorded ship position yet')
    const found = await search(position, radiusLy)
    return {...plan({bodies: found.bodies, jumpRange, species}), radiusLy, jumpRange: jumpRange ?? null, known: found.known, fetched: found.bodies.length, truncated: found.bodies.length < found.known,
      fetchedAt: new Date(found.at).toISOString(), source: 'Bodies reported to Spansh; habitats and payouts from Canonn', notice: 'Predictions from habitat, not a guarantee. A body nobody has reported cannot appear here: scan new systems yourself.'}
  }
  return {find}
}

// GET /cockpit/exobio?radius=60 answers for the ship's recorded position and jump range.
function createExobioHandler({journeyReader, planner = createPlanner()}) {
  return (req, res, next) => {
    const [pathname, query = ''] = req.url.split('?')
    if (pathname !== '/cockpit/exobio') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    const radius = Number(new URLSearchParams(query).get('radius') || 60)
    Promise.resolve().then(() => {
      if (![30, 60, 100, 200].includes(radius)) throw fail(400, 'Choose a radius of 30, 60, 100 or 200 light-years')
      const journey = journeyReader()
      return planner.find({position: journey.position, radiusLy: radius, jumpRange: journey.routeProfile?.maxJumpRange ?? undefined}).then(out => ({...out, system: journey.system || null}))
    }).then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.statusCode || 500; res.end(JSON.stringify({error: e.statusCode ? e.message : 'Exobiology planner failed'})) })
  }
}

module.exports = {SPECIES, ASSUMPTIONS, candidates, appraise, plan, createPlanner, createExobioHandler}
