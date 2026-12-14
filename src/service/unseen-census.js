'use strict'
// A complete census of the systems no public database holds, within 100 ly of the ship.
// Both databases are asked for everything they know in that sphere. The game numbers the systems in each cube of
// space from 0, so inside a cube the search covers whole, every number missing below the highest known one is a
// system that exists and that neither database has seen. Only the current system name is sent.
const {STARS, MASS, decodeAddress, parseName, missingIndices, reach} = require('./boxel-survey')
const SPANSH = 'https://spansh.co.uk/api/systems/search', EDSM = 'https://www.edsm.net/api-v1/sphere-systems', AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
// System addresses are larger than a JavaScript number holds exactly, so they are read as text.
const parse = text => JSON.parse(text.replace(/"id64":\s*(\d+)/g, '"id64":"$1"'))

// The farthest apart two points can be when one is in each cube.
function cubeSpan(minA, sizeA, minB, sizeB) {
  return Math.hypot(...minA.map((a, i) => Math.max(Math.abs(a - (minB[i] + sizeB)), Math.abs(a + sizeA - minB[i]))))
}

function createCensus({fetchImpl = fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms))} = {}) {
  const cache = new Map()
  async function spanshAll(system, radiusLy) {
    const all = []
    for (let page = 0; page < 16; page++) {
      let res
      try { res = await fetchImpl(SPANSH, {method: 'POST', body: JSON.stringify({filters: {distance: {min: '0', max: String(radiusLy)}}, sort: [{distance: {direction: 'asc'}}], size: 500, page, reference_system: system}), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(30000), redirect: 'error'}) }
      catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
      if (!res.ok) throw fail(502, 'Spansh could not list the systems near you')
      const json = parse(await res.text()), rows = Array.isArray(json.results) ? json.results : []
      all.push(...rows)
      if (rows.length < 500) return all
      await sleep(150)
    }
    throw fail(502, 'Too many systems near you to list in full. The census needs a complete list.')
  }
  async function edsmAll(system, radiusLy) {
    const url = new URL(EDSM); url.searchParams.set('systemName', system); url.searchParams.set('radius', String(radiusLy)); url.searchParams.set('showId', '1'); url.searchParams.set('showCoordinates', '1')
    let res
    try { res = await fetchImpl(url, {headers: {Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(60000), redirect: 'error'}) }
    catch { throw fail(502, 'EDSM did not answer, and the census needs both databases. Try again in a minute.') }
    if (!res.ok) throw fail(502, 'EDSM is not answering right now, and the census needs both databases. Try again in a minute.')
    const json = parse(await res.text())
    if (!Array.isArray(json)) throw fail(502, 'EDSM does not know your current system, so it cannot list what is around it')
    return json
  }
  return async function census({system, position, jumpRange = null, radiusLy = 100}) {
    if (!system || !Array.isArray(position)) throw fail(409, 'No recorded position. Start Elite so the cockpit knows where you are.')
    const key = [String(system).toLowerCase(), radiusLy, Math.round(jumpRange || 0)].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    const [fromSpansh, fromEdsm] = await Promise.all([spanshAll(system, radiusLy), edsmAll(system, radiusLy)])
    const seen = new Set(), cubes = new Map()
    for (const s of [...fromSpansh, ...fromEdsm]) {
      if (!s.id64 || seen.has(s.id64)) continue
      seen.add(s.id64)
      const a = decodeAddress(s.id64), k = a.mass + '|' + a.min.join(',')
      const cube = cubes.get(k) || cubes.set(k, {mass: a.mass, size: a.size, min: a.min, indices: new Set(), aliases: []}).get(k)
      cube.indices.add(a.index)
      const named = parseName(s.name)
      if (named && named.mass === a.mass && !cube.aliases.includes(named.cell)) cube.aliases.push(named.cell)
    }
    // Only cubes that lie wholly inside the searched sphere are certain to be fully listed.
    const whole = [], stops = []; let skippedCubes = 0
    for (const c of cubes.values()) {
      const r = reach(position, c.min, c.size, jumpRange)
      if (r.farthestLy > radiusLy || !c.aliases.length) { skippedCubes++; continue }
      const center = c.min.map(v => v + c.size / 2), highest = Math.max(...c.indices), missing = missingIndices([...c.indices])
      const row = {...c, ...r, center, highest, missing, toCenter: Math.hypot(...center.map((v, i) => v - position[i]))}
      whole.push(row)
      for (const index of missing) stops.push({cube: row, index})
    }
    // The run: nearest cube first, then always the nearest cube not yet visited.
    const run = [], left = new Set(whole.filter(c => c.missing.length)); let at = position, last = null
    while (left.size) {
      let best = null, bestD = Infinity
      for (const c of left) { const d = Math.hypot(...c.center.map((v, i) => v - at[i])); if (d < bestD) { best = c; bestD = d } }
      left.delete(best)
      for (const [n, index] of best.missing.entries()) {
        run.push({step: run.length + 1, names: best.aliases.map(a => a + index), mass: best.mass, stars: STARS[best.mass], size: best.size, nearestLy: best.nearestLy, farthestLy: best.farthestLy, reach: best.reach,
          hopLy: n ? 0 : Math.round(bestD), hopCertain: n ? true : jumpRange > 0 ? (last ? cubeSpan(last.min, last.size, best.min, best.size) : best.farthestLy) <= jumpRange : null})
      }
      at = best.center; last = best
    }
    const byMass = [...MASS].reverse().map(mass => ({mass, stars: STARS[mass], unseen: stops.filter(s => s.cube.mass === mass).length})).filter(m => m.unseen)
    // Numbers above the highest known one may exist too. Nothing proves them, so they are offered as long shots.
    const longShots = whole.slice().sort((a, b) => MASS.indexOf(b.mass) - MASS.indexOf(a.mass) || a.toCenter - b.toCenter).slice(0, 24)
      .map(c => ({names: c.aliases.map(a => a + (c.highest + 1)), mass: c.mass, stars: STARS[c.mass], known: c.indices.size, nearestLy: c.nearestLy, farthestLy: c.farthestLy, reach: c.reach}))
    const inWhole = whole.reduce((n, c) => n + c.indices.size, 0)
    const data = {system, radiusLy, jumpRange, known: seen.size, cubes: whole.length, skippedCubes, unseen: stops.length, certainOneJump: run.filter(s => s.reach === 'certain').length,
      shareUnseen: inWhole + stops.length ? Math.round(1000 * stops.length / (inWhole + stops.length)) / 10 : 0, byMass, run, longShots, checkedAt: new Date(now()).toISOString(),
      notice: 'Every name in the run is a number the game must have used, because a higher number in the same cube is already known. Neither EDSM nor Spansh holds it. A commander flying without a companion tool leaves no record, so the system map has the last word. Long shots are the next number after the highest known one: they exist only if the cube holds more systems than anyone has reported.'}
    cache.set(key, {at: now(), data}); if (cache.size > 12) cache.delete(cache.keys().next().value)
    return data
  }
}

function createCensusHandler({journeyReader, census = createCensus()}) {
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/unseen-census') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    Promise.resolve().then(() => { const j = journeyReader(); return census({system: j.system, position: j.position, jumpRange: j.routeProfile?.maxJumpRange ?? null}) })
      .then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'The census failed'})) })
  }
}

module.exports = {cubeSpan, createCensus, createCensusHandler}
