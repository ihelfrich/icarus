'use strict'
// The trade guide: one next step in a haul, read from the journal, the cargo and market files, and the local price book.
// It only advises. Nothing here sends a key press, flies the ship or buys anything.
const fs = require('node:fs'), path = require('node:path')
const {commodityName} = require('./hauler')

const LARGE = new Set(['anaconda', 'cutter', 'federation_corvette', 'type7', 'type9', 'type9_military', 'belugaliner', 'panthermkii'])
const WANTED = /"event":"(Loadout|Location|FSDJump|CarrierJump|SupercruiseEntry|SupercruiseExit|DockingRequested|DockingGranted|DockingDenied|DockingCancelled|DockingTimeout|Docked|Undocked)"/
const credits = n => Math.round(n).toLocaleString('en-US')
const label = name => { try { return commodityName(name) || name } catch { return name } }
const DENIED = {TooLarge: 'Your ship is too large for this station\'s pads.', NoSpace: 'Every pad is taken. Wait a minute and ask again.', Distance: 'You are too far away. Get within 7.5 km and ask again.',
  Hostile: 'This station is hostile to you.', Offences: 'You have a fine or bounty here. Clear it before docking.', ActiveFighter: 'Recall your fighter first.', RestrictedAccess: 'Access to this station is restricted.'}

function readTradeState(events, {cargo = null, market = null} = {}) {
  const s = {ship: null, cargoCapacity: null, jumpRange: null, shipPad: 2, system: null, docked: null, docking: null, near: null, cargo: [], limpets: 0, market: null}
  for (const e of events) {
    switch (e.event) {
      case 'Loadout': s.ship = e.Ship || null; s.cargoCapacity = Number.isFinite(e.CargoCapacity) ? e.CargoCapacity : null; s.jumpRange = e.MaxJumpRange ?? null; s.shipPad = LARGE.has(String(e.Ship).toLowerCase()) ? 3 : 2; break
      case 'Location': s.system = e.StarSystem || s.system; s.docked = e.Docked ? {station: e.StationName, marketId: e.MarketID ?? null, system: e.StarSystem} : null; s.docking = null; s.near = null; break
      case 'FSDJump': case 'CarrierJump': s.system = e.StarSystem || s.system; s.docking = null; s.near = null; break
      case 'SupercruiseEntry': s.docking = null; s.near = null; break
      case 'SupercruiseExit': s.near = e.BodyType === 'Station' && e.Body ? {station: e.Body} : null; s.docking = null; break
      case 'DockingRequested': s.docking = {state: 'requested', station: e.StationName}; s.near = s.near || {station: e.StationName}; break
      case 'DockingGranted': s.docking = {state: 'granted', station: e.StationName, pad: e.LandingPad}; s.near = s.near || {station: e.StationName}; break
      case 'DockingDenied': s.docking = {state: 'denied', station: e.StationName, reason: e.Reason || null}; break
      case 'DockingCancelled': case 'DockingTimeout': s.docking = null; break
      case 'Docked': s.docked = {station: e.StationName, marketId: e.MarketID ?? null, system: e.StarSystem}; s.system = e.StarSystem || s.system; s.docking = null; s.near = null; break
      case 'Undocked': s.docked = null; s.docking = null; s.near = null; break
    }
  }
  if (cargo && Array.isArray(cargo.Inventory) && (cargo.Vessel || 'Ship') === 'Ship') for (const i of cargo.Inventory) {
    const name = String(i.Name || '').toLowerCase(), count = Number(i.Count) || 0
    if (!name || count <= 0) continue
    if (name === 'drones') s.limpets += count; else s.cargo.push({name, label: i.Name_Localised || label(name), count})
  }
  if (market && Array.isArray(market.Items)) {
    const items = {}, n = v => Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0
    for (const x of market.Items) {
      const name = String(x.Name || '').toLowerCase().replace(/^\$/, '').replace(/_name;$/, '')
      if (name) items[name] = {label: x.Name_Localised || label(name), buy: n(x.BuyPrice), sell: n(x.SellPrice), stock: n(x.Stock), demand: n(x.Demand)}
    }
    s.market = {marketId: market.MarketID ?? null, station: market.StationName || null, items}
  }
  return s
}

function tradeStep({state: s, offers = new Map(), credits: cash = 0}) {
  const notes = [], step = (kind, level, title, text, more = {}) => ({kind, level, title, text, items: [], notes, active: true, ...more})
  if (!s) return step('wait', 'idle', 'Waiting for Elite', 'Start the game and the guide follows along.', {active: false})
  const d = s.docking
  if (!s.docked && d && d.state === 'granted') return step('land', 'go', `Land on pad ${d.pad}`, `${d.station} has cleared you. Landing gear down, and keep it slow through the entrance.`)
  if (!s.docked && d && d.state === 'denied') return step('denied', 'warn', 'Docking denied', `${DENIED[d.reason] || 'The station refused the request.'}`)
  if (!s.docked && s.near) return step('request', 'info', `Request docking at ${s.near.station}`, 'Get within 7.5 km, then open the left panel, Contacts, pick the station and choose Request Docking.')
  if (!s.ship || s.cargoCapacity == null) return step('wait', 'idle', 'Waiting for Elite', 'Start the game and the guide follows along.', {active: false})
  const active = !!s.docked || s.cargo.length > 0
  if (s.cargoCapacity === 0) return step('nohold', 'idle', 'No cargo racks on this ship', 'Fit a cargo rack, or switch to a hauler at a shipyard. Hauler shows what each ship would earn.', {active: false})
  if (s.cargoCapacity < 64) notes.push({kind: 'info', text: `This ship carries ${s.cargoCapacity} t, so each run is small. Hauler shows what a cargo ship would earn on the same loops.`})
  notes.push({kind: 'info', text: 'Prices are player reports and can be days old. Confirm them in the market before you buy.'})

  const fits = o => o.pad == null || o.pad >= s.shipPad, hereId = s.docked ? s.docked.marketId : null
  const elsewhere = o => fits(o) && (hereId == null || o.marketId !== hereId)
  const side = (name, which) => (offers.get(name) || {})[which] || []
  const bestBuyer = name => side(name, 'imports').filter(elsewhere).sort((a, b) => b.price - a.price)[0] || null
  const where = o => `${o.station}, ${o.system}, ${o.distanceLy} ly away`
  const myMarket = s.docked && s.market && s.market.marketId === hereId ? s.market : null
  const free = s.cargoCapacity - (s.limpets || 0) - s.cargo.reduce((t, c) => t + c.count, 0)

  if (s.cargo.length) {
    const c = s.cargo.slice().sort((a, b) => b.count - a.count)[0], buyer = bestBuyer(c.name)
    if (!s.docked) {
      if (!buyer) return step('nomarket', 'idle', `No buyer on record for ${c.label} nearby`, 'No station within range has reported buying it lately. Try a larger station, or sell at the next market you pass.')
      return step('deliver', 'info', `Take the ${c.label} to ${buyer.station}`, `${buyer.system}, ${buyer.distanceLy} ly away. It pays ${credits(buyer.price)} a tonne, about ${credits(buyer.price * c.count)} for ${c.count} t.`, {copy: buyer.system})
    }
    const onBook = side(c.name, 'imports').find(o => o.marketId === hereId)
    const here = myMarket ? (myMarket.items[c.name] ? myMarket.items[c.name].sell : 0) : onBook ? onBook.price : null
    if (here == null) return step('open-market', 'info', 'Open the commodities market', `The game then records this station's prices, and the guide can tell you whether to sell the ${c.label} here.`)
    if (!here) return buyer
      ? step('carry', 'info', `Keep the ${c.label} for ${buyer.station}`, `This station does not buy ${c.label}. ${where(buyer)}, pays ${credits(buyer.price)} a tonne.`, {copy: buyer.system})
      : step('nomarket', 'idle', `This station does not buy ${c.label}`, 'No other buyer is on record nearby. Sell at the next market you pass.')
    const gain = buyer ? (buyer.price - here) * c.count : 0
    if (buyer && buyer.price > here * 1.05 && gain >= 50000) return step('carry', 'info', `Keep the ${c.label} for ${buyer.station}`,
      `It sells for ${credits(here)} here and ${credits(buyer.price)} at ${where(buyer)}. That is ${credits(gain)} more for ${c.count} t.`, {copy: buyer.system})
    return step('sell', 'go', `Sell ${c.count} t of ${c.label} here`, `${credits(here)} credits a tonne, about ${credits(here * c.count)}. Nothing on record nearby pays enough more to be worth the trip.`)
  }

  if (free <= 0) return step('nohold', 'idle', 'No room in the hold', 'The hold is full of limpets. Sell or use some to make room for cargo.', {active: false})
  const deal = (name, text, buy, stock, buyer) => { const tonnes = Math.max(0, Math.min(free, stock, buy > 0 ? Math.floor(cash / buy) : free, buyer.volume ?? free)); return {name, label: text, buy, buyer, tonnes, profit: (buyer.price - buy) * tonnes} }

  if (s.docked) {
    const sold = myMarket ? Object.entries(myMarket.items).filter(([, i]) => i.buy > 0 && i.stock > 0).map(([name, i]) => ({name, label: i.label, buy: i.buy, stock: i.stock}))
      : [...offers.keys()].flatMap(name => side(name, 'exports').filter(o => o.marketId === hereId).map(o => ({name, label: label(name), buy: o.price, stock: o.volume})))
    if (!myMarket && !sold.length) return step('open-market', 'info', 'Open the commodities market', 'The game then records this station\'s prices, and the guide can pick the cargo that pays best from here.')
    const deals = sold.map(x => { const buyer = bestBuyer(x.name); return buyer ? deal(x.name, x.label, x.buy, x.stock, buyer) : null }).filter(x => x && x.tonnes > 0 && x.profit > 0).sort((a, b) => b.profit - a.profit)
    if (!deals.length) return step('leave', 'idle', 'Nothing here is worth hauling', 'No cargo sold at this station has a buyer on record nearby that pays more. Best loops on this page lists better places to load.')
    const b = deals[0]
    return step('buy', 'go', `Buy ${b.tonnes} t of ${b.label}`, `${credits(b.buy)} a tonne here, ${credits(b.buyer.price)} at ${where(b.buyer)}. About ${credits(b.profit)} profit.`,
      {copy: b.buyer.system, items: deals.slice(1, 4).map(x => ({name: `${x.tonnes} t of ${x.label}`, detail: `${credits(x.profit)} profit at ${x.buyer.station}`, copy: x.buyer.system}))})
  }

  const jump = s.jumpRange > 0 ? s.jumpRange : 20, runs = []
  for (const name of offers.keys()) {
    const seller = side(name, 'exports').filter(fits).sort((a, b) => a.price - b.price)[0], buyer = seller && side(name, 'imports').filter(o => fits(o) && o.marketId !== seller.marketId).sort((a, b) => b.price - a.price)[0]
    if (!buyer) continue
    const x = deal(name, label(name), seller.price, seller.volume ?? free, buyer)
    if (x.tonnes > 0 && x.profit > 0) runs.push({...x, seller, score: x.profit / (5 + Math.ceil(seller.distanceLy / jump))})
  }
  runs.sort((a, b) => b.score - a.score)
  if (!runs.length) return step('nomarket', 'idle', 'No trade on record near you', 'No pair of stations in range has a reported price gap. Best loops, with In the Bubble chosen, lists runs in inhabited space.', {active: false})
  const r = runs[0]
  return step('go-buy', 'info', `Fly to ${r.seller.station}`, `${r.seller.system}, ${r.seller.distanceLy} ly away. Buy ${r.tonnes} t of ${r.label} at ${credits(r.buy)} and sell it at ${r.buyer.station} in ${r.buyer.system} for ${credits(r.buyer.price)}. About ${credits(r.profit)} profit.`,
    {copy: r.seller.system, active, items: runs.slice(1, 4).map(x => ({name: `${x.label} from ${x.seller.station}`, detail: `${credits(x.profit)} profit, ${x.seller.distanceLy} ly`, copy: x.seller.system}))})
}

// Journal files are parsed once per size; the two small state files once per change.
function createTradeReader(dir) {
  const files = new Map(), json = new Map()
  const state = name => {
    const file = path.join(dir, name)
    try { const st = fs.statSync(file), key = st.mtimeMs + ':' + st.size, held = json.get(name); if (held && held.key === key) return held.data; if (st.size > 8e6) return null; const data = JSON.parse(fs.readFileSync(file, 'utf8')); json.set(name, {key, data}); return data } catch { return null }
  }
  return function read() {
    let names; try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort().slice(-3) } catch { return null }
    const events = []
    for (const n of names) {
      let size = -1; try { size = fs.statSync(path.join(dir, n)).size } catch {}
      if (files.get(n)?.size !== size) {
        const list = []
        try { for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) { if (!WANTED.test(line)) continue; try { list.push(JSON.parse(line)) } catch {} } } catch {}
        files.set(n, {size, list})
      }
      events.push(...files.get(n).list)
    }
    return readTradeState(events, {cargo: state('Cargo.json'), market: state('Market.json')})
  }
}

// The price book for the area is read once per system and kept for five minutes.
function createTradeGuide({read, store, journeyReader, walletReader = null, radiusLy = 120, maxAgeDays = 7, now = () => Date.now()}) {
  let held = null
  return function guide() {
    const s = read(), j = journeyReader ? journeyReader() : {}
    const key = s && s.system
    if (!held || held.key !== key || now() - held.at > 300000) held = {key, at: now(), offers: Array.isArray(j.position) ? store.offersByCommodity({center: j.position, radiusLy, maxAgeDays}) : new Map()}
    const wallet = walletReader ? walletReader() : null, cash = wallet && Number.isFinite(wallet.credits) ? wallet.credits : 0
    const {market, ...brief} = s || {}
    return {system: key || null, ship: brief.ship ?? null, cargoCapacity: brief.cargoCapacity ?? null, docked: brief.docked ?? null, cargo: brief.cargo ?? [], credits: cash, radiusLy, step: tradeStep({state: s, offers: held.offers, credits: cash})}
  }
}

module.exports = {readTradeState, tradeStep, createTradeReader, createTradeGuide}
