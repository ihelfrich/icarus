'use strict'
// Arrival brief: what a commander wants to know on dropping into a system. Built from the journal position,
// EDSM community body reports, and the local galaxy store (ports here, traffic lanes nearby).
const {scoopable} = require('./journey')

const finite = v => typeof v === 'number' && Number.isFinite(v)
const FAR_LS = 100000
const LANE_RADIUS_LY = 20

// Approximate payout for scanning and mapping a body someone else already discovered. Community figures,
// rounded; first discovery and first mapping pay more. Used to rank bodies, not to promise credits.
const VALUES = [
  [/earth[- ]?like/i, 1100000, 1100000],
  [/water world/i, 420000, 1100000],
  [/ammonia world/i, 600000, 600000],
  [/high metal content/i, 0, 680000],
  [/rocky body/i, 0, 540000],
  [/metal[- ]rich/i, 130000, 130000],
]

function worth(body) {
  const row = VALUES.find(([re]) => re.test(body.class || ''))
  if (!row) return null
  const value = body.terraformable ? row[2] : row[1]
  if (!value) return null
  const reason = body.terraformable && !/earth[- ]?like|ammonia/i.test(body.class) ? `Terraformable ${body.class.toLowerCase()}` : body.class
  return {value, reason}
}

function segmentDistance(p, a, b) {
  const ab = b.map((v, i) => v - a[i]), ap = p.map((v, i) => v - a[i])
  const len = ab.reduce((s, v) => s + v * v, 0), t = len ? Math.max(0, Math.min(1, ap.reduce((s, v, i) => s + v * ab[i], 0) / len)) : 0
  return Math.hypot(...ap.map((v, i) => v - ab[i] * t))
}

function buildBrief({journey, bodies, stations = [], lanes = []}) {
  const system = journey.system, lc = String(system || '').toLowerCase()
  const mainStar = bodies?.known ? bodies.bodies.find(b => b.isStar && (b.distanceLs === 0 || b.distanceLs === null)) || bodies.bodies.find(b => b.isStar) : null
  const starClass = mainStar?.class || null
  const worthList = bodies?.known ? bodies.bodies.filter(b => !b.isStar).map(b => ({b, w: worth(b)})).filter(x => x.w)
    .sort((x, y) => y.w.value - x.w.value || (x.b.distanceLs ?? Infinity) - (y.b.distanceLs ?? Infinity))
    .map(({b, w}) => ({name: b.name, short: b.name.toLowerCase().startsWith(lc + ' ') ? b.name.slice(system.length + 1) : b.name, reason: w.reason, value: w.value,
      distanceLs: finite(b.distanceLs) ? b.distanceLs : null, far: finite(b.distanceLs) && b.distanceLs > FAR_LS})) : []
  const here = stations.filter(s => String(s.system || '').toLowerCase() === lc)
  const neutron = lanes.filter(l => l.neutron).map(l => segmentDistance(journey.position, l.from, l.to)).sort((a, b) => a - b)[0]
  const next = Array.isArray(journey.route) && journey.route[0]
  return {
    system, arrivedAt: journey.positionObservedAt || null, loaded: !!journey.loaded,
    star: starClass ? {class: starClass, scoopable: scoopable(starClass.split(' ')[0]) === true} : null,
    fuel: finite(journey.fuel?.main) ? {main: journey.fuel.main, capacity: journey.fuel.capacity ?? null, hasScoop: journey.fuel.hasScoop ?? null} : null,
    bodies: bodies ? {known: !!bodies.known, reported: bodies.known ? bodies.reportedBodyCount ?? bodies.bodies.length : null, worth: worthList.slice(0, 6),
      estimatedValue: worthList.filter(b => !b.far).reduce((s, b) => s + b.value, 0)} : null,
    ports: here.filter(s => !s.carrier).map(s => ({name: s.name, pad: s.pad, type: s.type, updatedAt: s.updatedAt})).slice(0, 6),
    carriers: here.filter(s => s.carrier).length,
    docked: journey.station || null,
    lanes: {count: lanes.length, radiusLy: LANE_RADIUS_LY, neutron: finite(neutron) ? {distanceLy: Math.round(neutron * 10) / 10} : null},
    next: next ? {system: next.system, star: next.star ?? null, scoopable: next.scoopable ?? null, distance: next.distance ?? null, remainingJumps: journey.remainingJumps ?? null, destination: journey.destination ?? null} : null,
    notice: 'Bodies are community reports, not your scans; values are approximate. Ports and lanes come from the local galaxy store.',
  }
}

// Returns an async function giving the brief for the commander's current system. The body report is cached
// per system once it succeeds; a failed lookup (offline, cooldown) still returns everything else.
function createBrief({journeyReader, bodiesLookup, store}) {
  let cached = {system: null, bodies: null}
  return async function brief() {
    const journey = journeyReader()
    if (!journey?.system || !Array.isArray(journey.position)) throw Object.assign(new Error('No recorded system position'), {status: 409})
    if (cached.system !== journey.system) cached = {system: journey.system, bodies: null}
    if (!cached.bodies) { try { cached.bodies = await bodiesLookup(journey.system) } catch {} }
    return buildBrief({journey, bodies: cached.bodies,
      stations: store.stationsNear({center: journey.position, radiusLy: 1, limit: 200}),
      lanes: store.lanesNear({center: journey.position, radiusLy: LANE_RADIUS_LY, limit: 200})})
  }
}

module.exports = {buildBrief, createBrief, worth}
