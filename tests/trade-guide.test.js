'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const {readTradeState, tradeStep} = require('../src/service/trade-guide')

const offer = (station, price, extra = {}) => ({system: station + ' System', station, type: 'Coriolis', distanceLy: 10, arrivalLs: 300, pad: 3, price, volume: 5000, marketId: station.length * 1000 + price, ...extra})
const state = (extra = {}) => ({ship: 'type9', cargoCapacity: 100, jumpRange: 20, shipPad: 3, system: 'Sol', docked: null, docking: null, near: null, cargo: [], ...extra})
const book = entries => new Map(Object.entries(entries))
const HERE = {station: 'Home Port', marketId: 77, system: 'Sol'}

test('the journal gives the ship, the dock and the docking exchange', () => {
  const s = readTradeState([
    {event: 'Loadout', Ship: 'mandalay', CargoCapacity: 12, MaxJumpRange: 54.9},
    {event: 'Location', StarSystem: 'Sol', Docked: true, StationName: 'Abraham Lincoln', MarketID: 5},
    {event: 'Undocked', StationName: 'Abraham Lincoln'},
    {event: 'FSDJump', StarSystem: 'Vega'},
    {event: 'SupercruiseExit', StarSystem: 'Vega', Body: 'Taylor City', BodyType: 'Station'},
    {event: 'DockingRequested', StationName: 'Taylor City'},
    {event: 'DockingGranted', StationName: 'Taylor City', LandingPad: 23}],
  {cargo: {Vessel: 'Ship', Inventory: [{Name: 'drones', Name_Localised: 'Limpet', Count: 8}, {Name: 'gold', Count: 4}]},
    market: {MarketID: 9, StationName: 'Taylor City', Items: [{Name: '$gold_name;', Name_Localised: 'Gold', BuyPrice: 0, SellPrice: 47000, Stock: 0, Demand: 900}]}})
  assert.equal(s.ship, 'mandalay'); assert.equal(s.cargoCapacity, 12); assert.equal(s.shipPad, 2); assert.equal(s.system, 'Vega'); assert.equal(s.docked, null)
  assert.deepEqual(s.docking, {state: 'granted', station: 'Taylor City', pad: 23}); assert.deepEqual(s.near, {station: 'Taylor City'})
  assert.deepEqual(s.cargo, [{name: 'gold', label: 'Gold', count: 4}], 'limpets are not trade cargo'); assert.equal(s.limpets, 8)
  assert.equal(s.market.marketId, 9); assert.deepEqual(s.market.items.gold, {label: 'Gold', buy: 0, sell: 47000, stock: 0, demand: 900})
  const docked = readTradeState([{event: 'Loadout', Ship: 'type9', CargoCapacity: 790}, {event: 'DockingGranted', StationName: 'X', LandingPad: 2}, {event: 'Docked', StationName: 'X', MarketID: 3, StarSystem: 'Sol'}], {})
  assert.deepEqual(docked.docked, {station: 'X', marketId: 3, system: 'Sol'}); assert.equal(docked.docking, null); assert.equal(docked.shipPad, 3)
  assert.equal(readTradeState([{event: 'SupercruiseExit', Body: 'X', BodyType: 'Station'}, {event: 'SupercruiseEntry'}], {}).near, null)
})

test('a granted request names the pad, a denial says why, and a station in range asks for the request', () => {
  const land = tradeStep({state: state({docking: {state: 'granted', station: 'Taylor City', pad: 23}})})
  assert.equal(land.kind, 'land'); assert.equal(land.title, 'Land on pad 23'); assert.equal(land.active, true)
  const no = tradeStep({state: state({docking: {state: 'denied', station: 'Taylor City', reason: 'TooLarge'}})})
  assert.equal(no.kind, 'denied'); assert.equal(no.level, 'warn'); assert.match(no.text, /too large/i)
  const ask = tradeStep({state: state({near: {station: 'Taylor City'}})})
  assert.equal(ask.kind, 'request'); assert.equal(ask.title, 'Request docking at Taylor City'); assert.match(ask.text, /7.5 km/)
})

test('docked with cargo: sell here when nowhere near pays more', () => {
  const s = tradeStep({state: state({docked: HERE, cargo: [{name: 'gold', label: 'Gold', count: 100}], market: {marketId: 77, items: {gold: {label: 'Gold', buy: 0, sell: 50000, stock: 0, demand: 900}}}}),
    offers: book({gold: {imports: [offer('Far Buyer', 51000)], exports: []}}), credits: 1e6})
  assert.equal(s.kind, 'sell'); assert.equal(s.title, 'Sell 100 t of Gold here'); assert.match(s.text, /50,000/); assert.match(s.text, /5,000,000/)
})

test('docked with cargo: keep it when another station pays clearly more, and say when this one does not buy it', () => {
  const offers = book({gold: {imports: [offer('Small Pad Rich', 90000, {pad: 2}), offer('Rich Buyer', 60000), offer('Poor Buyer', 40000)], exports: []}})
  const keep = tradeStep({state: state({docked: HERE, cargo: [{name: 'gold', label: 'Gold', count: 100}], market: {marketId: 77, items: {gold: {label: 'Gold', buy: 0, sell: 50000, stock: 0, demand: 900}}}}), offers, credits: 0})
  assert.equal(keep.kind, 'carry'); assert.equal(keep.title, 'Keep the Gold for Rich Buyer', 'a station whose pad is too small is passed over'); assert.equal(keep.copy, 'Rich Buyer System'); assert.match(keep.text, /1,000,000 more/)
  const none = tradeStep({state: state({docked: HERE, cargo: [{name: 'gold', label: 'Gold', count: 100}], market: {marketId: 77, items: {}}}), offers, credits: 0})
  assert.equal(none.kind, 'carry'); assert.match(none.text, /does not buy Gold/)
})

test('docked with an unread market asks you to open it', () => {
  const s = tradeStep({state: state({docked: HERE, cargo: [{name: 'gold', label: 'Gold', count: 5}], market: {marketId: 1, items: {}}}), offers: book({}), credits: 0})
  assert.equal(s.kind, 'open-market'); assert.match(s.title, /commodities market/i)
})

test('docked with an empty hold: buy the cargo with the best profit that fits the hold, the stock and the wallet', () => {
  const market = {marketId: 77, items: {gold: {label: 'Gold', buy: 40000, sell: 39000, stock: 5000, demand: 0}, silver: {label: 'Silver', buy: 1000, sell: 900, stock: 30, demand: 0}, tea: {label: 'Tea', buy: 500, sell: 400, stock: 9000, demand: 0}}}
  const offers = book({gold: {imports: [offer('Gold Buyer', 50000)], exports: []}, silver: {imports: [offer('Silver Buyer', 30000)], exports: []}, tea: {imports: [offer('Tea Buyer', 2500)], exports: []}})
  const s = tradeStep({state: state({docked: HERE, market, limpets: 10}), offers, credits: 1000000})
  // gold: wallet allows 25 t, +250,000. silver: stock allows 30 t, +870,000. tea: hold allows 90 t, +180,000.
  assert.equal(s.kind, 'buy'); assert.equal(s.title, 'Buy 30 t of Silver'); assert.equal(s.copy, 'Silver Buyer System'); assert.match(s.text, /870,000/)
  assert.deepEqual(s.items.map(i => i.name), ['25 t of Gold', '90 t of Tea'])
  const poor = tradeStep({state: state({docked: HERE, market}), offers: book({gold: {imports: [offer('Gold Buyer', 39000)], exports: []}}), credits: 1e9})
  assert.equal(poor.kind, 'leave')
})

test('in flight with cargo the guide names the best buyer, and with an empty hold the best place to load', () => {
  const offers = book({gold: {imports: [offer('Gold Buyer', 50000, {distanceLy: 12.3})], exports: [offer('Gold Mine', 40000, {distanceLy: 30})]}})
  const deliver = tradeStep({state: state({cargo: [{name: 'gold', label: 'Gold', count: 10}]}), offers, credits: 0})
  assert.equal(deliver.kind, 'deliver'); assert.equal(deliver.title, 'Take the Gold to Gold Buyer'); assert.equal(deliver.copy, 'Gold Buyer System'); assert.match(deliver.text, /500,000/); assert.equal(deliver.active, true)
  const load = tradeStep({state: state(), offers, credits: 1e9})
  assert.equal(load.kind, 'go-buy'); assert.equal(load.title, 'Fly to Gold Mine'); assert.equal(load.copy, 'Gold Mine System'); assert.match(load.text, /1,000,000/); assert.equal(load.active, false, 'an idle suggestion does not take over the flight deck')
  assert.equal(tradeStep({state: state(), offers: book({}), credits: 1e9}).kind, 'nomarket')
  assert.equal(tradeStep({state: state({cargo: [{name: 'gold', label: 'Gold', count: 10}]}), offers: book({}), credits: 0}).kind, 'nomarket')
})

test('a ship with no room says so, and a small hold is noted', () => {
  assert.equal(tradeStep({state: state({cargoCapacity: 0}), offers: book({}), credits: 0}).kind, 'nohold')
  assert.equal(tradeStep({state: state({ship: null, cargoCapacity: null}), offers: book({}), credits: 0}).kind, 'wait')
  const offers = book({gold: {imports: [offer('Gold Buyer', 50000)], exports: [offer('Gold Mine', 40000)]}})
  const small = tradeStep({state: state({ship: 'mandalay', cargoCapacity: 12, limpets: 8, shipPad: 2}), offers, credits: 1e9})
  assert.equal(small.kind, 'go-buy'); assert.match(small.text, /4 t/); assert.ok(small.notes.some(n => /12 t/.test(n.text)))
})
