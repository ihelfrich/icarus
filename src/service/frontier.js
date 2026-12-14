'use strict'
// Frontier map: where around the ship is a system missing from the databases most likely to be truly untouched?
// Each probe lists the known systems in a 50 ly sphere and estimates what share of all systems there is on record.
// The game numbers the systems in each 20 ly cube from 0, so the highest number seen in a cube bounds how many it holds.
// With k systems known and the highest numbered h, the best estimate of the cube's total is (h + 1)(1 + 1/k) - 1,
// the same estimate used for counting tanks from serial numbers. Only the probe positions are sent.
const {ORIGIN, decodeAddress} = require('./boxel-survey')
const {untouchedOdds} = require('./unseen-census')
const SPANSH = 'https://spansh.co.uk/api/systems/search', AGENT = 'EliteCockpit/1.0', SIZE = 20, RADIUS = 50
const COMPASS = ['toward the core', 'core and east', 'east', 'rim and east', 'toward the rim', 'rim and west', 'west', 'core and west']
const fail = (status, message) => Object.assign(new Error(message), {status})
const parse = text => JSON.parse(text.replace(/"id64":\s*(\d+)/g, '"id64":"$1"'))

function shareOnRecord(systems, center, radius) {
  // Every 20 ly cube that lies wholly inside the sphere, whether or not anything in it is known.
  const lo = center.map((c, i) => Math.floor((c - radius - ORIGIN[i]) / SIZE)), hi = center.map((c, i) => Math.floor((c + radius - ORIGIN[i]) / SIZE)), inside = new Set()
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const min = [x, y, z].map((n, i) => ORIGIN[i] + n * SIZE)
    if (Math.hypot(...min.map((m, i) => Math.max(Math.abs(center[i] - m), Math.abs(center[i] - m - SIZE)))) <= radius) inside.add(min.join(','))
  }
  const seen = new Map()
  for (const s of systems) {
    const a = s.id64 ? decodeAddress(s.id64) : null
    if (!a || a.size !== SIZE || !inside.has(a.min.join(','))) continue
    const c = seen.get(a.min.join(',')) || seen.set(a.min.join(','), {indices: new Set()}).get(a.min.join(','))
    c.indices.add(a.index)
  }
  let known = 0, estimated = 0
  for (const c of seen.values()) { const k = c.indices.size; known += k; estimated += (Math.max(...c.indices) + 1) * (1 + 1 / k) - 1 }
  const emptyCubes = inside.size - seen.size
  if (!seen.size) return {cubes: inside.size, emptyCubes, known: 0, total: null, share: null}
  const total = estimated + emptyCubes * estimated / seen.size
  return {cubes: inside.size, emptyCubes, known, total, share: Math.min(1, known / total)}
}

function probes(position, distances = [500, 1000, 2000]) {
  const out = []
  for (const d of distances) {
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; out.push({position: [Math.round(position[0] + d * Math.sin(a)), position[1], Math.round(position[2] + d * Math.cos(a))], distanceLy: d, heading: COMPASS[i]}) }
    out.push({position: [position[0], position[1] + d, position[2]], distanceLy: d, heading: 'above the plane'}, {position: [position[0], position[1] - d, position[2]], distanceLy: d, heading: 'below the plane'})
  }
  return out
}

function createFrontier({fetchImpl = fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), reportRate = () => 0.5, distances = [500, 1000, 2000]} = {}) {
  const cache = new Map()
  async function known(center) {
    const all = []
    for (let page = 0; page < 4; page++) {
      let res
      try { res = await fetchImpl(SPANSH, {method: 'POST', body: JSON.stringify({filters: {distance: {min: '0', max: String(RADIUS)}}, sort: [{distance: {direction: 'asc'}}], size: 500, page, reference_coords: {x: center[0], y: center[1], z: center[2]}}), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(30000), redirect: 'error'}) }
      catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
      if (!res.ok) throw fail(502, 'Spansh could not list the systems out there')
      const json = parse(await res.text()), rows = Array.isArray(json.results) ? json.results : []
      all.push(...rows)
      if (rows.length < 500) return {all, complete: true}
      await sleep(150)
    }
    return {all, complete: false}
  }
  return async function frontier({system, position, jumpRange = null}) {
    if (!Array.isArray(position)) throw fail(409, 'No recorded position. Start Elite so the cockpit knows where you are.')
    const key = position.map(v => Math.round(v / 50)).join(',') + '|' + Math.round(jumpRange || 0), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    const rate = reportRate()
    const measure = async center => {
      const r = await known(center)
      // A sphere too crowded to list in full is measured out to the last system returned.
      const radius = r.complete ? RADIUS : Math.floor(Number(r.all[r.all.length - 1]?.distance) || RADIUS), s = shareOnRecord(r.all, center, radius)
      return {...s, listed: r.all.length, nearest: r.all[0]?.name || null, locked: r.all[0]?.needs_permit === true, share: s.share == null ? null : Math.round(s.share * 1000) / 1000, odds: s.share == null ? null : Math.round(100 * untouchedOdds(s.share, rate))}
    }
    const here = await measure(position)
    const points = probes(position, distances), regions = []
    for (let i = 0; i < points.length; i += 4) {
      const batch = await Promise.all(points.slice(i, i + 4).map(async p => { try { return {p, m: await measure(p.position)} } catch { return {p, m: null} } }))
      for (const {p, m} of batch) if (m) regions.push({heading: p.heading, distanceLy: p.distanceLy, jumps: jumpRange > 0 ? Math.ceil(p.distanceLy / jumpRange) : null, position: p.position, target: m.nearest, share: m.share, odds: m.odds, known: m.listed, cubes: m.cubes, emptyCubes: m.emptyCubes, locked: m.locked, thin: m.cubes > 0 && m.emptyCubes / m.cubes >= 0.3})
      await sleep(250)
    }
    if (!regions.length) throw fail(502, 'Spansh could not list the systems out there')
    // Best odds first. Directions with nothing on record carry no number and go last, after them permit-locked space.
    regions.sort((a, b) => a.locked - b.locked || (b.odds ?? -1) - (a.odds ?? -1) || a.distanceLy - b.distanceLy)
    const data = {system, reportRate: rate, here: {share: here.share, odds: here.odds, known: here.listed}, regions, failed: points.length - regions.length, checkedAt: new Date(now()).toISOString(),
      notice: 'Each direction is one 50 ly sample, so treat the figures as a guide and not a measurement. The share on record is an estimate from the numbering of 20 ly cubes, and it assumes a cube with nothing on record holds as many systems as its neighbors. Where nothing at all is on record there is no number: that is either empty space or space nobody has reported from. The target is the known system nearest the sample, to give the galaxy map something to plot to.'}
    cache.set(key, {at: now(), data}); if (cache.size > 12) cache.delete(cache.keys().next().value)
    return data
  }
}

function createFrontierHandler({journeyReader, frontier = createFrontier()}) {
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/frontier') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    Promise.resolve().then(() => { const j = journeyReader(); return frontier({system: j.system, position: j.position, jumpRange: j.routeProfile?.maxJumpRange ?? null}) })
      .then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'The frontier map failed'})) })
  }
}

module.exports = {shareOnRecord, probes, createFrontier, createFrontierHandler}
