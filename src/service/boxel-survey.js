'use strict'
// Naming-gap survey. Elite's generator names the systems in each cube of space ("boxel") in sequence from 0, so a
// name with index 91 proves that indices 0 to 90 exist in the same cube. Any of those that neither EDSM nor Spansh
// holds is a system no commander running a companion tool has ever entered. Only public names and coordinates are sent.
const SPANSH = 'https://spansh.co.uk/api/systems/search', EDSM = 'https://www.edsm.net/api-v1/systems', AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
const ORIGIN = [-49985, -40985, -24105], SECTOR = 1280, MASS = 'abcdefgh'
const STARS = {a: 'Brown dwarfs and the smallest stars', b: 'Mostly red dwarfs', c: 'Red and orange dwarfs', d: 'Sun-like stars: F, G, K and some A', e: 'Hot A and B stars, some giants',
  f: 'Massive stars, with neutron stars and black holes', g: 'Very massive stars and black holes', h: 'The most massive stars in the sector'}

// The 64-bit system address packs, from the low bits up: mass code, then cube and sector numbers for z, y and x, then the index.
function decodeAddress(id64) {
  let id
  try { id = BigInt(id64) } catch { return null }
  const take = bits => { const v = Number(id & ((1n << BigInt(bits)) - 1n)); id >>= BigInt(bits); return v }
  const mc = take(3), cube = 7 - mc, zb = take(cube), zs = take(7), yb = take(cube), ys = take(6), xb = take(cube), xs = take(7), index = take(11 + mc * 3), size = 10 * 2 ** mc
  return {mass: MASS[mc], index, size, min: [xs * SECTOR + xb * size + ORIGIN[0], ys * SECTOR + yb * size + ORIGIN[1], zs * SECTOR + zb * size + ORIGIN[2]]}
}

function parseName(name) {
  const m = /^(.+ [A-Z][A-Z]-[A-Z] ([a-h]))(?:(\d+)-)?(\d+)$/.exec(String(name || ''))
  return m ? {cell: m[1] + (m[3] ? m[3] + '-' : ''), mass: m[2], index: Number(m[4])} : null
}

function missingIndices(indices) {
  const have = new Set(indices), out = []
  for (let i = 0, max = Math.max(-1, ...have); i < max; i++) if (!have.has(i)) out.push(i)
  return out
}

const boxDistance = (p, min, size) => Math.hypot(...p.map((v, i) => Math.max(min[i] - v, 0, v - (min[i] + size))))

// How a cube sits against one jump from a position: certain when even its far corner is in range.
function reach(p, min, size, jumpRange) {
  const nearestLy = Math.round(boxDistance(p, min, size)), farthestLy = Math.round(Math.hypot(...p.map((v, i) => Math.max(Math.abs(v - min[i]), Math.abs(v - (min[i] + size))))))
  if (!(jumpRange > 0)) return {nearestLy, farthestLy, reach: null, shareInRange: null}
  let hit = 0
  for (let x = 0.5; x < 10; x++) for (let y = 0.5; y < 10; y++) for (let z = 0.5; z < 10; z++) if (Math.hypot(min[0] + x * size / 10 - p[0], min[1] + y * size / 10 - p[1], min[2] + z * size / 10 - p[2]) <= jumpRange) hit++
  return {nearestLy, farthestLy, reach: farthestLy <= jumpRange ? 'certain' : nearestLy <= jumpRange ? 'possible' : 'beyond', shareInRange: farthestLy <= jumpRange ? 100 : Math.round(hit / 10)}
}

const SCOPES = {all: 'abcdefgh', reach: 'abc', sunlike: 'd', massive: 'efgh'}
const LOOKUP = 'https://spansh.co.uk/api/systems/field_values/system_names'

function createSurvey({fetchImpl = fetch, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), maxCells = 10} = {}) {
  const cache = new Map()
  // Addresses exceed what a JavaScript number holds exactly, so they are kept as text.
  async function spansh(body) {
    const res = await fetchImpl(SPANSH, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(25000), redirect: 'error'})
    if (!res.ok) throw fail(502, 'Spansh could not search right now')
    const json = JSON.parse((await res.text()).replace(/"id64":\s*(\d+)/g, '"id64":"$1"'))
    return {count: Number(json.count) || 0, results: Array.isArray(json.results) ? json.results : []}
  }
  async function paged(body, pages) {
    const all = []; let count = 0
    for (let page = 0; page < pages; page++) {
      const r = await spansh({...body, size: 500, page}); count = r.count; all.push(...r.results)
      if (r.results.length < 500) break
      await sleep(200)
    }
    return {all, complete: all.length >= count}
  }
  // EDSM refuses bursts, so its requests run one at a time with a pause, a refusal is retried once, and answers are kept for six hours.
  const edsmKept = new Map(); let edsmLine = Promise.resolve()
  async function edsmAsk(cell) {
    for (let attempt = 0; ; attempt++) {
      const url = new URL(EDSM); url.searchParams.set('systemName', cell)
      const res = await fetchImpl(url, {headers: {Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(20000), redirect: 'error'})
      if (res.status === 429 && attempt === 0) { await sleep(12000); continue }
      if (!res.ok) throw fail(502, 'EDSM could not answer')
      const list = await res.json()
      if (!Array.isArray(list)) throw fail(502, 'EDSM gave an unexpected answer')
      return list.map(s => s.name)
    }
  }
  function edsmCell(cell) {
    const kept = edsmKept.get(cell)
    if (kept && now() - kept.at < 21600000) return Promise.resolve(kept.names)
    const turn = edsmLine.then(async () => { const names = await edsmAsk(cell); edsmKept.set(cell, {at: now(), names}); if (edsmKept.size > 400) edsmKept.delete(edsmKept.keys().next().value); await sleep(1200); return names })
    edsmLine = turn.catch(() => sleep(1200))
    return turn
  }
  // Whether Spansh holds exactly this name. Used for cubes too large to sweep.
  async function spanshHas(name) {
    const url = new URL(LOOKUP); url.searchParams.set('q', name)
    const res = await fetchImpl(url, {headers: {Accept: 'application/json', 'User-Agent': AGENT}, signal: AbortSignal.timeout(15000), redirect: 'error'})
    if (!res.ok) throw fail(502, 'Spansh could not look up a name')
    const json = await res.json()
    return (json.min_max || []).some(s => String(s.name).toLowerCase() === name.toLowerCase())
  }
  return async function survey({system, position, radiusLy = 60, jumpRange = null, scope = 'all'}) {
    if (!SCOPES[scope]) throw fail(400, 'Choose a scope of all, reach, sunlike or massive')
    const placed = Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)
    if (!system || !placed) throw fail(409, 'No recorded system. Start Elite so the cockpit knows where you are.')
    const key = [String(system).toLowerCase(), radiusLy, scope, Math.round(jumpRange || 0)].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    let near
    try { near = (await paged({filters: {distance: {min: '0', max: String(radiusLy)}}, sort: [{distance: {direction: 'asc'}}], reference_coords: {x: position[0], y: position[1], z: position[2]}}, 3)).all }
    catch (e) { throw e.status ? e : fail(502, 'Spansh did not answer. Try again in a moment.') }
    // A cube is keyed by its position, not its name: where a named sector overlaps the generated grid, one cube holds
    // systems under two names that share a single numbering.
    const cubeKey = box => box.mass + '|' + box.min.join(',')
    const cells = new Map()
    for (const s of near) {
      const n = parseName(s.name), box = n && decodeAddress(s.id64)
      if (!n || !box || box.mass !== n.mass) continue
      const k = cubeKey(box), c = cells.get(k) || {key: k, mass: n.mass, size: box.size, min: box.min, aliases: new Set(), indices: new Set()}
      c.aliases.add(n.cell); c.indices.add(n.index); cells.set(k, c)
    }
    let ranked = [...cells.values()].filter(c => SCOPES[scope].includes(c.mass)).map(c => ({...c, distanceLy: boxDistance(position, c.min, c.size)}))
    if (scope === 'reach' && jumpRange > 0) {
      // Keep the cubes that are wholly or mostly inside one jump: the certain ones first, then by how much of the cube is in range.
      ranked = ranked.map(c => ({...c, r: reach(position, c.min, c.size, jumpRange)})).filter(c => c.r.shareInRange >= 75)
        .sort((a, b) => b.r.shareInRange - a.r.shareInRange || b.size - a.size || a.distanceLy - b.distanceLy).slice(0, 26)
    } else ranked = ranked.sort((a, b) => MASS.indexOf(b.mass) - MASS.indexOf(a.mass) || a.distanceLy - b.distanceLy).slice(0, scope === 'reach' ? 16 : maxCells)
    let failed = 0
    async function fill(c) {
      try {
        const center = c.min.map(v => v + c.size / 2)
        const sweep = c.size <= 80   // larger cubes hold too many systems to list, so their candidates are looked up by name instead
        const region = sweep ? await paged({filters: {distance: {min: '0', max: String(Math.ceil(c.size * 0.87))}}, sort: [{distance: {direction: 'asc'}}], reference_coords: {x: center[0], y: center[1], z: center[2]}}, 6) : {all: [], complete: true}
        for (const s of region.all) {
          const n = parseName(s.name), box = n && decodeAddress(s.id64)
          if (box && box.mass === n.mass && cubeKey(box) === c.key) { c.aliases.add(n.cell); c.indices.add(n.index) }
        }
        const aliases = [...c.aliases]
        for (const names of await Promise.all(aliases.map(edsmCell))) for (const name of names) { const n = parseName(name); if (n && c.aliases.has(n.cell)) c.indices.add(n.index) }
        let missing = missingIndices([...c.indices]), unchecked = 0
        if (!sweep) {
          const checked = missing.slice(0, 40), kept = []; unchecked = missing.length - checked.length
          for (const i of checked) { let held = false; for (const a of aliases) { if (await spanshHas(a + i)) { held = true; break } await sleep(120) } if (!held) kept.push(i) }
          missing = kept
        }
        const toCenter = Math.hypot(...center.map((v, i) => v - position[i]))
        return {aliases, mass: c.mass, stars: STARS[c.mass], size: c.size, center: center.map(Math.round), distanceLy: Math.round(toCenter), jumps: jumpRange > 0 ? Math.max(1, Math.ceil(toCenter / jumpRange)) : null,
          known: c.indices.size, highest: Math.max(...c.indices), missing, names: missing.slice(0, 60).map(i => ({index: i, names: aliases.map(a => a + i)})), spanshComplete: region.complete, unchecked, ...reach(position, c.min, c.size, jumpRange)}
      } catch { failed++; return null }
    }
    const done = []
    for (let i = 0; i < ranked.length; i += 2) { done.push(...await Promise.all(ranked.slice(i, i + 2).map(fill))); await sleep(200) }
    const out = done.filter(Boolean)
    const data = {system, radiusLy, scope, jumpRange, cubesSeen: cells.size, cells: out, failed, totalMissing: out.reduce((n, c) => n + c.missing.length, 0), checkedAt: new Date(now()).toISOString(),
      notice: 'The game numbers the systems in each cube of space from 0, so every index below the highest known one exists. The names listed are in neither EDSM nor Spansh, which means nobody running a companion tool has entered them. Where a cube carries two names, a missing system has one of them, so try both. A commander flying without a companion tool leaves no record, so the system map still has the last word. Paste a name into the galaxy map search to plot to it.'}
    if (!failed) { cache.set(key, {at: now(), data}); if (cache.size > 20) cache.delete(cache.keys().next().value) }
    return data
  }
}

// GET /cockpit/boxel-survey?radius=60 answers for the ship's recorded position.
function createBoxelSurveyHandler({journeyReader, survey = createSurvey()}) {
  return (req, res, next) => {
    const [pathname, query = ''] = req.url.split('?')
    if (pathname !== '/cockpit/boxel-survey') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    const radius = Number(new URLSearchParams(query).get('radius') || 60)
    Promise.resolve().then(() => {
      if (![30, 60, 100].includes(radius)) throw fail(400, 'Choose a radius of 30, 60 or 100 light-years')
      const journey = journeyReader()
      const scope = new URLSearchParams(query).get('scope')
      return survey({system: journey.system, position: journey.position, radiusLy: radius, jumpRange: journey.routeProfile?.maxJumpRange ?? null, ...(scope ? {scope} : {})})
    }).then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'The survey failed'})) })
  }
}

module.exports = {STARS, MASS, ORIGIN, decodeAddress, parseName, missingIndices, boxDistance, reach, createSurvey, createBoxelSurveyHandler}
