'use strict'
// The galaxy map inside the service: store, EDDN listener, coordinate backfill, pruning and the /cockpit/galaxy-* endpoints.
const fs = require('fs'), path = require('path')
const {openStore, resolveCacheDir} = require('./galaxy-store')
const {createLiveFeed} = require('./galaxy-live')
const {runTrades} = require('./galaxy-trades-worker')
const {normalize} = require('./eddn-normalize')
const {startEddnListener} = require('./eddn-listener')
const {createBrief} = require('./arrival-brief')

const AGE_OPTIONS = new Set([1, 3, 7, 30, 90])
const clamp = (lo, hi, v) => Math.max(lo, Math.min(hi, v))
const fail = (status, message) => Object.assign(new Error(message), {status})

function createGalaxyService({dir = resolveCacheDir(), journeyReader, walletReader = null, tradeReader = null, colonyReader = null, candidateFinder = require('./colony').createCandidateFinder(), bodiesLookup = require('./edsm-bodies').createLookup(), travelReader, routePlanner = require('./spansh-routes').createPlanner(), startListener = opts => startEddnListener(opts), backfillLookup = require('./edsm').createLookup(), log = () => {}} = {}) {
  const store = openStore({dir})
  const live = createLiveFeed({})
  const listener = startListener({store, live, normalize, paused: store.getMeta('feed.paused') === true, log})
  const timers = []
  const every = (ms, fn) => { const t = setInterval(() => { try { fn() } catch (e) { log('galaxy: ' + e.message) } }, ms); t.unref && t.unref(); timers.push(t) }

  if (backfillLookup) {
    const tried = new Map()
    every(10000, async () => {
      const t = Date.now()
      const name = store.unresolvedSystemNames(50).find(n => !(tried.get(n.toLowerCase()) > t - 6 * 3600000))
      if (!name) return
      tried.set(name.toLowerCase(), t)
      try {
        const found = await backfillLookup(name)
        if (found.known && found.coordinates) store.upsertSystem({name: found.name, position: [found.coordinates.x, found.coordinates.y, found.coordinates.z]})
      } catch {}
    })
  }
  every(3600000, () => { const r = store.prune(); log(`galaxy prune: ${JSON.stringify(r)}`) })

  let statusCache = null
  function status() {
    const t = Date.now()
    if (!statusCache || t - statusCache.at > 30000) statusCache = {at: t, store: store.status(), seed: {stations: store.getMeta('seed.stationsAt') || null, systems: store.getMeta('seed.systemsAt') || null}}
    return {feed: listener.status(), store: statusCache.store, seed: statusCache.seed}
  }

  function center(q) {
    const xyz = ['x', 'y', 'z'].map(k => q.get(k))
    if (xyz.every(v => v !== null && v !== '')) {
      const p = xyz.map(Number)
      if (!p.every(Number.isFinite)) throw fail(400, 'Choose a valid map position')
      return p
    }
    const position = journeyReader && journeyReader().position
    if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) throw fail(409, 'No recorded ship position; choose a system to center on')
    return position
  }

  function density(q) {
    const metaFile = path.join(dir, 'density', 'meta.json')
    if (!fs.existsSync(metaFile)) throw fail(404, 'Galaxy density not seeded yet; run scripts/galaxy-seed.js')
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'))
    if (!q.has('grid')) return meta
    const grid = q.get('grid'), tile = q.get('tile') || ''
    if (!/^\d{1,3},\d{1,3}$/.test(tile)) throw fail(400, 'Choose a valid density tile')
    if (!/^[a-z]+$/.test(grid) || !meta.grids[grid]) throw fail(404, 'Unknown density grid')
    const [tx, ty] = tile.split(',').map(Number)
    const file = path.join(dir, 'density', `${grid}-${tx}-${ty}.png`)
    if (!fs.existsSync(file)) throw fail(404, 'No such density tile')
    const g = meta.grids[grid]
    return {grid, tx, ty, bounds: g.bounds, width: g.width, height: g.height, tile: g.tile, flipZ: g.flipZ, png: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64')}
  }

  function layers(q) {
    const c = center(q), radius = clamp(10, 25000, Number(q.get('radius')) || 500)
    const cellLy = Math.max(10, Math.ceil(2 * radius / 14))
    return {center: c, radius, lanes: store.lanesNear({center: c, radiusLy: radius, limit: 2000}), heat: store.heatNear({center: c, radiusLy: radius, cellLy}).slice(0, 3000),
      stations: store.stationsNear({center: c, radiusLy: radius, limit: 2000})}
  }

  async function trades(q) {
    const c = center(q), days = Number(q.get('days') || 7)
    if (!AGE_OPTIONS.has(days)) throw fail(400, 'Choose a market age of 1, 3, 7, 30 or 90 days')
    const result = await runTrades(dir, {center: c, radiusLy: clamp(10, 500, Number(q.get('radius')) || 60), cargo: Number(q.get('cargo') ?? 100), pad: Number(q.get('pad') ?? 2),
      maxAgeDays: days, fill: Number(q.get('fill') || 0), rank: q.get('rank') || 'gross', includeCarriers: q.get('carriers') === '1'})
    return {...result, center: c, maxAgeDays: days, notice: 'Reported prices, not guaranteed profit. Confirm prices, stock, demand, pads and legality in Elite.'}
  }

  // A cargo ship the commander can afford and the loops that pay it best per hour, near the ship or in the Bubble.
  // One next step in a haul, from the journal and the price book around the commander.
  const tradeGuide = tradeReader ? require('./trade-guide').createTradeGuide({read: tradeReader, store, journeyReader, walletReader}) : null

  async function hauler(q) {
    const {recommend, fitFor, sizeLoops} = require('./hauler')
    const wallet = walletReader ? walletReader() : null, credits = wallet && Number.isFinite(wallet.credits) ? wallet.credits : null
    const recommendation = recommend({credits: credits ?? 0})
    const wanted = q.get('ship'), ship = wanted ? fitFor(wanted) : recommendation.pick || fitFor('type6')
    if (!ship) throw fail(400, 'Choose a known cargo ship')
    const where = q.get('where') === 'bubble' ? 'bubble' : 'here', days = Number(q.get('days') || 3)
    if (!AGE_OPTIONS.has(days)) throw fail(400, 'Choose a market age of 1, 3, 7, 30 or 90 days')
    const c = where === 'bubble' ? [0, 0, 0] : center(q)
    // Buying the ship comes out of the trading cash unless it is already in the hangar.
    const cash = Math.max(0, (credits ?? 0) - (q.get('owned') === '1' ? 0 : ship.cost))
    const result = await runTrades(dir, {center: c, radiusLy: where === 'bubble' ? 150 : clamp(10, 500, Number(q.get('radius')) || 250), cargo: Math.min(1000, ship.cargo), pad: ship.pad,
      maxAgeDays: days, fill: 0, rank: 'gross', loopLimit: 200})
    const loops = sizeLoops(result.loops, {cash, cargo: ship.cargo, jumpLy: ship.ladenJumpLy}).slice(0, 12)
    return {credits, recommendation, ship, cash, where, center: c, maxAgeDays: days, loops, checkedAt: result.checkedAt,
      notice: 'Reported prices, not guaranteed profit. Jump range and time are estimates for a fit with no engineering. Confirm prices, stock, demand and pads in Elite.'}
  }

  // Systems that can be claimed from the anchor (the commander's system unless one is named), plus every
  // construction depot in the journal with the nearest seller for each good it still needs.
  async function colony(q) {
    const {RULES, rankCandidates, haulPlan} = require('./colony'), {recommend, fitFor} = require('./hauler')
    const wallet = walletReader ? walletReader() : null, credits = wallet && Number.isFinite(wallet.credits) ? wallet.credits : null
    const wanted = q.get('ship'), ship = wanted ? fitFor(wanted) : recommend({credits: credits ?? 0}).pick || fitFor('type6')
    if (!ship) throw fail(400, 'Choose a known cargo ship')
    const journey = journeyReader ? journeyReader() : {}, anchor = q.get('anchor') || journey.system
    if (!anchor) throw fail(409, 'No recorded system; name a populated system to claim from')
    const found = await candidateFinder(anchor)
    const candidates = rankCandidates(found.results, {stationsNear: a => store.stationsNear(a)}).slice(0, 40)
    const state = colonyReader ? colonyReader() : {claims: [], depots: []}
    const depots = state.depots.map(d => ({...d, plan: haulPlan(d, {cargo: ship.cargo, pad: ship.pad, offersFor: a => store.offersFor(a)})}))
    return {rules: RULES, anchor: found.anchor, inRange: found.count, candidates, ship, credits, claims: state.claims, depots,
      notice: 'Body counts are what explorers have reported, so a system may hold more than is listed. Build slots are only shown in the game, in the system map. Confirm the claim price with the colonisation contact.'}
  }

  const arrivalBrief = journeyReader ? createBrief({journeyReader, bodiesLookup, store}) : async () => { throw fail(503, 'Journal unavailable') }

  // The commander's lifetime travel record. Paths are sent as bare coordinates; the newest systems win when
  // the record outgrows what a map can usefully draw.
  function travels() {
    if (!travelReader) throw fail(503, 'Journal unavailable')
    const t = travelReader()
    return {totals: t.totals, systems: t.systems.slice(-15000), paths: t.paths.map(p => p.map(x => x.p))}
  }

  // Start and jump range default to the commander's recorded system and ship.
  function spanshRoute(q) {
    const journey = journeyReader ? journeyReader() : {}
    return routePlanner({type: q.get('type') || 'neutron', from: q.get('from') || journey.system, to: q.get('to') || undefined,
      range: q.get('range') || journey.routeProfile?.maxJumpRange, efficiency: q.get('efficiency') || undefined, radius: q.get('radius') || undefined, minValue: q.get('min') || undefined})
  }

  const routes = {
    '/cockpit/galaxy-status': () => status(),
    '/cockpit/galaxy-density': density,
    '/cockpit/galaxy-live': q => live.since(Number(q.get('since')) || 0, 500),
    '/cockpit/galaxy-layers': layers,
    '/cockpit/galaxy-trades': trades,
    '/cockpit/hauler': hauler,
    '/cockpit/trade-guide': async () => { if (!tradeGuide) throw fail(503, 'Journal unavailable'); return tradeGuide() },
    '/cockpit/colony': colony,
    '/cockpit/arrival-brief': () => arrivalBrief(),
    '/cockpit/travel-history': travels,
    '/cockpit/spansh-route': spanshRoute,
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = ''
      req.on('data', c => { body += c; if (body.length > 1024) { reject(fail(413, 'Request too large')); req.destroy() } })
      req.on('end', () => resolve(body))
      req.on('error', reject)
    })
  }

  async function handler(req, res, next) {
    const pathname = req.url.split('?')[0]
    if (pathname !== '/cockpit/galaxy-feed' && !routes[pathname]) return next()
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      if (pathname === '/cockpit/galaxy-feed') {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({error: 'Use POST'})) }
        if (!require('./flight-service').sameOrigin(req)) { res.statusCode = 403; return res.end(JSON.stringify({error: 'Cross-site request refused'})) }
        let paused
        try { paused = JSON.parse(await readBody(req)).paused } catch (e) { throw e.status ? e : fail(400, 'Send {"paused": true or false}') }
        if (typeof paused !== 'boolean') throw fail(400, 'Send {"paused": true or false}')
        store.setMeta('feed.paused', paused)
        paused ? listener.pause() : listener.resume()
        return res.end(JSON.stringify(status()))
      }
      if (req.method !== 'GET') { res.statusCode = 405; return res.end(JSON.stringify({error: 'Use GET'})) }
      res.end(JSON.stringify(await routes[pathname](new URL(req.url, 'http://127.0.0.1').searchParams)))
    } catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error: e.message || 'Galaxy map unavailable'})) }
  }

  function stop() {
    for (const t of timers) clearInterval(t)
    listener.stop()
    try { store.close() } catch {}
  }

  return {handler, stop, store, live, tradeGuide}
}

module.exports = {createGalaxyService}
