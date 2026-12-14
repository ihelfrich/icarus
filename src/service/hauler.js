'use strict'
// Which cargo ship the commander can afford, and how much a trade loop pays that ship per hour.
// Ship and module figures are from the community Coriolis data set (EDCD/coriolis-data), read on 14 Dec 2026.
// Jump ranges and trip times are estimates for ranking, not promises.

const RACK_COST = {1: 1000, 2: 3250, 3: 10563, 4: 34328, 5: 111566, 6: 362591, 7: 1178420, 8: 3829866}
// A-rated frame shift drives by class: cost, mass, optimal mass, fuel per jump, and the two fuel constants.
const FSD = {4: [1610080, 10, 525, 3, 0.012, 2.3], 5: [5103953, 20, 1050, 5, 0.012, 2.45], 6: [16179531, 40, 1800, 8, 0.012, 2.6], 7: [51289112, 80, 2700, 12.8, 0.012, 2.75]}
// [id, name, hull price, hull mass, pad (1 small, 2 medium, 3 large), drive class, fuel tank class, cargo-capable slots, note]
const SHIPS = [
  ['type6', 'Type-6 Transporter', 1045945, 155, 2, 4, 4, [5, 5, 4, 4, 3, 2, 2, 1]],
  ['type7', 'Type-7 Transporter', 17472252, 350, 3, 5, 5, [6, 6, 6, 5, 5, 5, 3, 3, 2, 1]],
  ['type8', 'Type-8 Transporter', 38453970, 400, 2, 5, 5, [7, 6, 6, 6, 5, 5, 4, 2, 1]],
  ['python', 'Python', 56978179, 350, 2, 5, 5, [6, 6, 6, 5, 5, 4, 3, 3, 2, 1]],
  ['type9', 'Type-9 Heavy', 76555842, 850, 3, 6, 6, [8, 8, 7, 6, 5, 4, 4, 3, 3, 2, 1]],
  ['type10', 'Type-10 Defender', 124755342, 1200, 3, 7, 6, [8, 7, 6, 5, 4, 4, 3, 3, 2, 1]],
  ['anaconda', 'Anaconda', 146969451, 400, 3, 6, 5, [7, 6, 6, 6, 5, 5, 5, 4, 4, 4, 2, 1]],
  ['cutter', 'Imperial Cutter', 208969451, 1100, 3, 7, 6, [8, 8, 6, 6, 6, 5, 5, 4, 3, 1], 'Needs the Imperial Navy rank of Duke.'],
  ['panther', 'Panther Clipper Mk II', 301348586, 1200, 3, 7, 7, [8, 8, 7, 7, 6, 6, 6, 5, 5, 4, 2, 1], 'Its two cargo-only bays may hold more than standard racks; this counts standard racks.'],
].map(([id, name, hull, hullMass, pad, drive, tank, slots, note = '']) => ({id, name, hull, hullMass, pad, drive, tank, slots, note}))
const BY_ID = new Map(SHIPS.map(s => [s.id, s]))
const INSURANCE = 0.05, WORKING_PER_TONNE = 5000

// Every cargo-capable slot filled with a rack, no shield, an A-rated drive.
function fitFor(id) {
  const s = BY_ID.get(id)
  if (!s) return null
  const cargo = s.slots.reduce((a, c) => a + 2 ** c, 0), racks = s.slots.reduce((a, c) => a + RACK_COST[c], 0)
  const [driveCost, driveMass, optimal, perJump, mul, power] = FSD[s.drive]
  // Core modules other than the drive are not priced; their mass is allowed for at half the hull's.
  const laden = s.hullMass * 1.5 + 100 + driveMass + 2 ** s.tank + cargo
  const ladenJumpLy = Math.round(optimal / laden * (perJump / mul) ** (1 / power) * 10) / 10
  return {id: s.id, name: s.name, pad: s.pad, cargo, cost: s.hull + racks + driveCost, hull: s.hull, ladenJumpLy, note: s.note}
}

// The biggest hold that still leaves the insurance excess and enough cash to fill it.
function recommend({credits}) {
  const have = Number.isFinite(credits) ? credits : 0
  const ships = SHIPS.map(s => {
    const f = fitFor(s.id), reserve = Math.round(f.cost * INSURANCE) + f.cargo * WORKING_PER_TONNE, short = f.cost + reserve - have
    const affordable = short <= 0 && !/rank/i.test(f.note)
    return {...f, reserve, cashAfter: have - f.cost, affordable,
      why: affordable ? '' : short > 0 ? `Short by ${Math.ceil(short / 1e5) / 10} million credits.${/rank/i.test(f.note) ? ' ' + f.note : ''}` : f.note}
  })
  const pick = ships.filter(s => s.affordable).sort((a, b) => b.cargo - a.cargo)[0] || null
  return {credits: have, pick, ships}
}

// Seconds for one leg: jumps, the supercruise run to the station, then docking, trading and launching.
function tripSeconds({ly, jumpLy, arrivalLs}) {
  const jumps = ly < 0.01 ? 0 : Math.max(1, Math.ceil(ly / Math.max(1, jumpLy)))
  return jumps * 55 + 12 * Math.max(1, Number(arrivalLs) || 500) ** 0.33 + 240
}

// Display names for the price book's commodity ids ("cmmcomposite" -> "CMM Composite").
let names = null
function commodityName(id) {
  if (!names) { names = new Map(); try { for (const c of require('./data/edcd/fdevids/commodity.json')) names.set(String(c.symbol).toLowerCase(), c.name) } catch {} }
  return names.get(String(id).toLowerCase()) || String(id)
}
// Ports on a planet's surface take a landing through the atmosphere-free descent, which costs time.
const surface = type => /planet|crater|surface|settlement/i.test(type || '')

// Cut each loop down to what the hold and the cash allow, then rank by profit per hour.
function sizeLoops(loops, {cash, cargo, jumpLy}) {
  const leg = l => {
    const price = l.capital / l.tonnes, byCash = Math.floor(cash / price), tonnes = Math.max(0, Math.min(l.tonnes, cargo, byCash))
    return {...l, name: commodityName(l.commodity), tonnes, gross: l.spread * tonnes, capital: Math.round(price * tonnes), cashLimited: byCash < Math.min(l.tonnes, cargo)}
  }
  const best = new Map()
  for (const l of loops) {
    const out = leg(l.out), back = leg(l.back), profit = out.gross + back.gross
    if (profit <= 0) continue
    const seconds = tripSeconds({ly: l.betweenLy, jumpLy, arrivalLs: out.buyer.arrivalLs}) + tripSeconds({ly: l.betweenLy, jumpLy, arrivalLs: back.buyer.arrivalLs}) + (surface(out.buyer.type) ? 150 : 0) + (surface(back.buyer.type) ? 150 : 0)
    const jumpsEachWay = l.betweenLy < 0.01 ? 0 : Math.max(1, Math.ceil(l.betweenLy / Math.max(1, jumpLy)))
    const sized = {...l, out, back, profit, minutes: Math.round(seconds / 60), perHour: Math.round(profit / seconds * 3600), jumpsEachWay,
      limitedBy: out.cashLimited || back.cashLimited ? 'cash' : out.tonnes < cargo || back.tonnes < cargo ? 'market' : 'hold'}
    // Many loops differ only in which of several similar sellers feeds one buyer; keep the best of each.
    const key = [out.buyer.system, out.buyer.station, out.commodity, back.commodity].join('|').toLowerCase(), held = best.get(key)
    if (!held || sized.perHour > held.perHour) best.set(key, sized)
  }
  return [...best.values()].sort((a, b) => b.perHour - a.perHour)
}

module.exports = {SHIPS, fitFor, recommend, sizeLoops, tripSeconds, commodityName}
