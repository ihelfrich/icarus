'use strict'
// The commander's own discovery record, read from the journal: bodies scanned before anyone else, mapped first,
// walked on first, and the worlds already scanned where a first mapping or first footfall is still open.
const fs = require('node:fs'), path = require('node:path')
const WANTED = /"event":"(Scan|SAAScanComplete|Disembark|SellExplorationData|MultiSellExplorationData|Died)"/

function readLog(events) {
  const bodies = new Map()
  const settle = (to, keep) => { for (const b of bodies.values()) for (const k of ['discovered', 'mapped']) if (b[k] === 'pending' && keep(b, k)) b[k] = to }
  for (const e of events || []) {
    if (e.event === 'Scan') {
      if (!e.BodyName || (!e.PlanetClass && !e.StarType) || bodies.has(e.BodyName)) continue   // belt clusters carry no tag; the first sighting holds the flags
      bodies.set(e.BodyName, {body: e.BodyName, system: e.StarSystem || null, type: e.PlanetClass || `${e.StarType} star`, planet: !!e.PlanetClass, landable: !!e.Landable,
        arrivalLs: Number.isFinite(e.DistanceFromArrivalLS) ? Math.round(e.DistanceFromArrivalLS) : null, at: e.timestamp, wasMapped: e.WasMapped, wasFootfalled: e.WasFootfalled,
        discovered: e.WasDiscovered === false ? 'pending' : null, discoveredAt: e.timestamp, mapped: null, mappedAt: null, footfall: false})
    } else if (e.event === 'SAAScanComplete') {
      const b = bodies.get(e.BodyName)
      if (b) { b.didMap = true; if (b.wasMapped === false && !b.mapped) { b.mapped = 'pending'; b.mappedAt = e.timestamp } }
    } else if (e.event === 'Disembark') {
      const b = e.OnPlanet ? bodies.get(e.Body) : null
      if (b) { b.didWalk = true; if (b.wasFootfalled === false) b.footfall = true }
    } else if (e.event === 'MultiSellExplorationData' || e.event === 'SellExplorationData') {
      const sold = new Set(e.event === 'SellExplorationData' ? e.Systems || [] : (e.Discovered || []).map(d => d.SystemName))
      settle('claimed', (b, k) => sold.has(b.system) && b[k + 'At'] <= e.timestamp)
    } else if (e.event === 'Died') settle('lost', () => true)
  }
  const all = [...bodies.values()].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
  const count = k => ({claimed: all.filter(b => b[k] === 'claimed').length, pending: all.filter(b => b[k] === 'pending').length, lost: all.filter(b => b[k] === 'lost').length})
  const show = b => ({body: b.body, system: b.system, type: b.type, arrivalLs: b.arrivalLs, at: b.at})
  const openings = []
  for (const b of all) {
    if (!b.planet) continue
    const open = []
    if (b.wasMapped === false && !b.didMap) open.push('map')
    if (b.landable && b.wasFootfalled === false && !b.didWalk) open.push('footfall')
    if (open.length) openings.push({...show(b), open})
  }
  return {scanned: all.length, tally: {discovered: count('discovered'), mapped: count('mapped'), footfall: all.filter(b => b.footfall).length},
    unsoldSystems: new Set(all.filter(b => b.discovered === 'pending' || b.mapped === 'pending').map(b => b.system)).size,
    mine: all.filter(b => b.discovered || b.mapped || b.footfall).slice(0, 60).map(b => ({...show(b), discovered: b.discovered, mapped: b.mapped, footfall: b.footfall})),
    openings: openings.slice(0, 60), openingCount: openings.length}
}

// Rereads only journal files whose size changed, and returns the same object while nothing has.
function createDiscoveryLog(dir) {
  const files = new Map()
  let stamp = null, held = readLog([])
  return function read() {
    let names
    try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort() } catch { return held }
    const sizes = names.map(n => { try { return fs.statSync(path.join(dir, n)).size } catch { return -1 } })
    const now = names.map((n, i) => n + ':' + sizes[i]).join('|')
    if (now === stamp) return held
    names.forEach((n, i) => {
      if (files.get(n)?.size === sizes[i]) return
      const events = []
      try { for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) { if (!WANTED.test(line)) continue; try { events.push(JSON.parse(line)) } catch {} } } catch {}
      files.set(n, {size: sizes[i], events})
    })
    stamp = now; held = readLog(names.flatMap(n => files.get(n).events))
    return held
  }
}

function createDiscoveryLogHandler({read}) {
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/discovery-log') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(read())) } catch { res.statusCode = 500; res.end(JSON.stringify({error: 'Could not read the journal'})) }
  }
}

module.exports = {readLog, createDiscoveryLog, createDiscoveryLogHandler}
