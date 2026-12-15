'use strict'
// A complete census of the systems no public database holds, within 100 ly of the ship.
// Both databases are asked for everything they know in that sphere. The game numbers the systems in each cube of
// space from 0, so inside a cube the search covers whole, every number missing below the highest known one is a
// system that exists and that neither database has seen. Only the ship's position is sent.
const {STARS, MASS, decodeAddress, parseName, missingIndices, reach} = require('./boxel-survey')
const SPANSH = 'https://spansh.co.uk/api/systems/search', EDSM = 'https://www.edsm.net/api-v1/sphere-systems', AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
// System addresses are larger than a JavaScript number holds exactly, so they are read as text.
const parse = text => JSON.parse(text.replace(/"id64":\s*(\d+)/g, '"id64":"$1"'))

// The farthest apart two points can be when one is in each cube.
function cubeSpan(minA, sizeA, minB, sizeB) {
  return Math.hypot(...minA.map((a, i) => Math.max(Math.abs(a - (minB[i] + sizeB)), Math.abs(a + sizeA - minB[i]))))
}

// The chance a system missing from both databases has truly never been entered.
// Suppose commanders visit a system at some rate and a share p of them report it. Then the share of systems on record,
// f, fixes the visit rate, and a system with no record is untouched with chance (1 - f) ^ ((1 - p) / p).
// Crowded space (f near 1) leaves little room for an unreported visit to be the only one, so the chance is low there.
const untouchedOdds = (known, reportRate) => Math.pow(Math.max(0, 1 - known), (1 - reportRate) / reportRate)

// The report rate that best explains the commander's own results. With fewer than five results it stays at one half.
function estimateReportRate(samples) {
  if (!Array.isArray(samples) || samples.length < 5) return 0.5
  let best = 0.5, bestLog = -Infinity
  for (let p = 0.2; p <= 0.901; p += 0.02) {
    let log = 0
    for (const s of samples) { const o = Math.min(0.99, Math.max(0.01, untouchedOdds(s.known, p))); log += Math.log(s.untouched ? o : 1 - o) }
    if (log > bestLog) { bestLog = log; best = p }
  }
  return Math.round(best * 100) / 100
}

function createCensus({fetchImpl = fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), reportRate = () => 0.5, onPredictions = () => {}, owner=()=>null, visited = () => []} = {}) {
  const cache = new Map()
  async function spanshAll(position, radiusLy) {
    const all = []
    for (let page = 0; page < 16; page++) {
      let res
      try { res = await fetchImpl(SPANSH, {method: 'POST', body: JSON.stringify({filters: {distance: {min: '0', max: String(radiusLy)}}, sort: [{distance: {direction: 'asc'}}], size: 500, page, reference_coords: {x: position[0], y: position[1], z: position[2]}}), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(30000), redirect: 'error'}) }
      catch { throw fail(502, 'Spansh did not answer. Try again in a moment.') }
      if (!res.ok) throw fail(502, 'Spansh could not list the systems near you')
      const json = parse(await res.text()), rows = Array.isArray(json.results) ? json.results : []
      all.push(...rows)
      if (rows.length < 500) return all
      await sleep(150)
    }
    throw fail(502, 'Too many systems near you to list in full. The census needs a complete list.')
  }
  async function edsmAll(position, radiusLy) {
    const url = new URL(EDSM); for (const [i, axis] of ['x', 'y', 'z'].entries()) url.searchParams.set(axis, String(position[i])); url.searchParams.set('radius', String(radiusLy)); url.searchParams.set('showId', '1'); url.searchParams.set('showCoordinates', '1')
    let res
    try { res = await fetchImpl(url, {headers: {Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(60000), redirect: 'error'}) }
    catch { throw fail(502, 'EDSM did not answer, and the census needs both databases. Try again in a minute.') }
    if (!res.ok) throw fail(502, 'EDSM is not answering right now, and the census needs both databases. Try again in a minute.')
    const json = parse(await res.text())
    if (!Array.isArray(json)) throw fail(502, 'EDSM returned nothing for your position, and the census needs both databases. Try again in a minute.')
    return json
  }
  return async function census({system, position, jumpRange = null, radiusLy = 100}) {
    if (!system || !Array.isArray(position)) throw fail(409, 'No recorded position. Start Elite so the cockpit knows where you are.')
    const commander=owner(),key = [commander,String(system).toLowerCase(), radiusLy, Math.round(jumpRange || 0)].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    const [fromSpansh, fromEdsm] = await Promise.all([spanshAll(position, radiusLy), edsmAll(position, radiusLy)])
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
    const rate = reportRate()
    // Only cubes that lie wholly inside the searched sphere are certain to be fully listed.
    const been = new Set(visited().map(n => String(n).toLowerCase())); let alreadyVisited = 0
    const whole = [], stops = []; let skippedCubes = 0
    for (const c of cubes.values()) {
      const r = reach(position, c.min, c.size, jumpRange)
      if (r.farthestLy > radiusLy || !c.aliases.length) { skippedCubes++; continue }
      const center = c.min.map(v => v + c.size / 2), highest = Math.max(...c.indices), gaps = missingIndices([...c.indices]), missing = gaps.filter(i => !c.aliases.some(a => been.has((a + i).toLowerCase())))
      alreadyVisited += gaps.length - missing.length
      const row = {...c, ...r, center, highest, missing, toCenter: Math.hypot(...center.map((v, i) => v - position[i]))}
      whole.push(row)
      for (const index of missing) stops.push({cube: row, index})
    }
    // How much of each cube is on record, pulled toward the average for its star class because single cubes are small.
    const classShare = {}
    for (const m of MASS) { const cs = whole.filter(c => c.mass === m), k = cs.reduce((n, c) => n + c.indices.size, 0), t = cs.reduce((n, c) => n + c.indices.size + c.missing.length, 0); classShare[m] = t ? k / t : 0.5 }
    for (const c of whole) { c.knownShare = (c.indices.size + 8 * classShare[c.mass]) / (c.indices.size + c.missing.length + 8); c.odds = untouchedOdds(c.knownShare, rate) }
    // The run: nearest cube first, then always the nearest cube not yet visited.
    const run = [], left = new Set(whole.filter(c => c.missing.length)); let at = position, last = null
    while (left.size) {
      let best = null, bestD = Infinity
      for (const c of left) { const d = Math.hypot(...c.center.map((v, i) => v - at[i])); if (d < bestD) { best = c; bestD = d } }
      left.delete(best)
      for (const [n, index] of best.missing.entries()) {
        run.push({step: run.length + 1, names: best.aliases.map(a => a + index), mass: best.mass, stars: STARS[best.mass], size: best.size, nearestLy: best.nearestLy, farthestLy: best.farthestLy, reach: best.reach, knownShare: Math.round(best.knownShare * 100) / 100, odds: Math.round(best.odds * 100),
          hopLy: n ? 0 : Math.round(bestD), hopCertain: n ? true : jumpRange > 0 ? (last ? cubeSpan(last.min, last.size, best.min, best.size) : best.farthestLy) <= jumpRange : null})
      }
      at = best.center; last = best
    }
    const byMass = [...MASS].reverse().map(mass => ({mass, stars: STARS[mass], unseen: stops.filter(s => s.cube.mass === mass).length})).filter(m => m.unseen)
    // Numbers above the highest known one may exist too. Nothing proves them, so they are offered as long shots.
    const longShots = whole.slice().sort((a, b) => MASS.indexOf(b.mass) - MASS.indexOf(a.mass) || a.toCenter - b.toCenter).slice(0, 24)
      .map(c => ({names: c.aliases.map(a => a + (c.highest + 1)), mass: c.mass, stars: STARS[c.mass], known: c.indices.size, nearestLy: c.nearestLy, farthestLy: c.farthestLy, reach: c.reach}))
    const inWhole = whole.reduce((n, c) => n + c.indices.size, 0)
    const data = {system, radiusLy, jumpRange, known: seen.size, cubes: whole.length, skippedCubes, unseen: stops.length, alreadyVisited, certainOneJump: run.filter(s => s.reach === 'certain').length, reportRate: rate, expectedUntouched: Math.round(10 * stops.reduce((n, s) => n + s.cube.odds, 0)) / 10,
      shareUnseen: inWhole + stops.length ? Math.round(1000 * stops.length / (inWhole + stops.length)) / 10 : 0, byMass, run, longShots, checkedAt: new Date(now()).toISOString(),
      notice: 'Names are inferred from gaps in searched reports. Coverage can be incomplete. Model odds estimate an untagged arrival star. Long shots may not exist.'}
    if(commander===owner())try {
      const scores=Object.create(null)
      const list=stops.flatMap(s=>s.cube.aliases.map(a=>{const name=a+s.index;scores[name]=s.cube.odds;return {name,known:Math.round(s.cube.knownShare*100)/100}}))
      onPredictions(list,{owner:commander,scores,at:data.checkedAt,baseline:untouchedOdds(inWhole/Math.max(1,inWhole+stops.length),rate),coverage:{system,radiusLy,cubes:whole.length,skippedCubes,known:seen.size,unseen:stops.length}})
    }catch{data.forecastError='Unable to save predictions'}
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

module.exports = {cubeSpan, untouchedOdds, estimateReportRate, createCensus, createCensusHandler}
