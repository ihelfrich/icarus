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
  return async function survey({system, position, radiusLy = 60, jumpRange = null}) {
    const placed = Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)
    if (!system || !placed) throw fail(409, 'No recorded system. Start Elite so the cockpit knows where you are.')
    const key = [String(system).toLowerCase(), radiusLy].join('|'), hit = cache.get(key)
    if (hit && now() - hit.at < 3600000) return hit.data
    let near
    try { near = (await paged({filters: {distance: {min: '0', max: String(radiusLy)}}, sort: [{distance: {direction: 'asc'}}], reference_system: system}, 3)).all }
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
    const ranked = [...cells.values()].map(c => ({...c, distanceLy: boxDistance(position, c.min, c.size)}))
      .sort((a, b) => MASS.indexOf(b.mass) - MASS.indexOf(a.mass) || a.distanceLy - b.distanceLy).slice(0, maxCells)
    let failed = 0
    async function fill(c) {
      try {
        const center = c.min.map(v => v + c.size / 2)
        const region = await paged({filters: {distance: {min: '0', max: String(Math.ceil(c.size * 0.87))}}, sort: [{distance: {direction: 'asc'}}], reference_coords: {x: center[0], y: center[1], z: center[2]}}, 6)
        for (const s of region.all) {
          const n = parseName(s.name), box = n && decodeAddress(s.id64)
          if (box && box.mass === n.mass && cubeKey(box) === c.key) { c.aliases.add(n.cell); c.indices.add(n.index) }
        }
        const aliases = [...c.aliases]
        for (const names of await Promise.all(aliases.map(edsmCell))) for (const name of names) { const n = parseName(name); if (n && c.aliases.has(n.cell)) c.indices.add(n.index) }
        const missing = missingIndices([...c.indices]), toCenter = Math.hypot(...center.map((v, i) => v - position[i]))
        return {aliases, mass: c.mass, stars: STARS[c.mass], size: c.size, center: center.map(Math.round), distanceLy: Math.round(toCenter), jumps: jumpRange > 0 ? Math.max(1, Math.ceil(toCenter / jumpRange)) : null,
          known: c.indices.size, highest: Math.max(...c.indices), missing, names: missing.slice(0, 60).map(i => ({index: i, names: aliases.map(a => a + i)})), spanshComplete: region.complete}
      } catch { failed++; return null }
    }
    const done = []
    for (let i = 0; i < ranked.length; i += 2) { done.push(...await Promise.all(ranked.slice(i, i + 2).map(fill))); await sleep(200) }
    const out = done.filter(Boolean)
    const data = {system, radiusLy, cubesSeen: cells.size, cells: out, failed, totalMissing: out.reduce((n, c) => n + c.missing.length, 0), checkedAt: new Date(now()).toISOString(),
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
      return survey({system: journey.system, position: journey.position, radiusLy: radius, jumpRange: journey.routeProfile?.maxJumpRange ?? null})
    }).then(out => res.end(JSON.stringify(out)), e => { res.statusCode = e.status || 500; res.end(JSON.stringify({error: e.status ? e.message : 'The survey failed'})) })
  }
}

module.exports = {decodeAddress, parseName, missingIndices, boxDistance, createSurvey, createBoxelSurveyHandler}
