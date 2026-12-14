const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {decodeFlags, scoopMax, createInstruments, createInstrumentReader} = require('../src/service/flight-instruments')

const F = {supercruise: 1 << 4, scooping: 1 << 11, charging: 1 << 17, cooldown: 1 << 18, lowFuel: 1 << 19, overheating: 1 << 20, inShip: 1 << 24, jump: 1 << 30}
const at = s => new Date(Date.UTC(2026, 11, 14, 6, 0, s)).toISOString()
const status = (s, flags, fuel) => ({timestamp: at(s), event: 'Status', Flags: flags | F.inShip, Fuel: {FuelMain: fuel, FuelReservoir: 0.5}})
const LOADOUT = {event: 'Loadout', timestamp: at(0), FuelCapacity: {Main: 32, Reserve: 0.63}, Modules: [{Slot: 'Slot03_Size4', Item: 'int_fuelscoop_size4_class5'}]}
function ship(seconds = 0) {
  let t = seconds
  const i = createInstruments({now: () => Date.UTC(2026, 11, 14, 6, 0, t)})
  i.event(LOADOUT)
  return {i, tick: s => { t = s }}
}

test('status flags decode to the states a pilot needs', () => {
  const f = decodeFlags({Flags: F.supercruise | F.scooping | F.overheating | F.inShip, Flags2: 1 << 19})
  assert.deepEqual([f.supercruise, f.scooping, f.overheating, f.charging, f.hyperdriveCharging, f.docked], [true, true, true, false, true, false])
})

test('a fuel scoop module gives its best rate in tons per second', () => {
  assert.equal(scoopMax('int_fuelscoop_size4_class5'), 0.342)
  assert.equal(scoopMax('Int_FuelScoop_Size6_Class5'), 0.878)
  assert.equal(scoopMax('int_hyperdrive_size5_class5'), null)
})

test('with the game closed the instruments say so instead of guessing', () => {
  const {i} = ship()
  i.status({timestamp: at(0), event: 'Status', Flags: 0})
  const r = i.read()
  assert.equal(r.live, false); assert.equal(r.advice.key, 'offline')
})

test('in hyperspace the pilot is told to cut the throttle, and what star is coming', () => {
  const {i, tick} = ship()
  i.event({event: 'StartJump', timestamp: at(1), JumpType: 'Hyperspace', StarSystem: 'Sol', StarClass: 'G'})
  tick(3); i.status(status(3, F.supercruise | F.jump, 20))
  const r = i.read()
  assert.equal(r.advice.key, 'hyperspace'); assert.match(r.advice.text, /throttle to zero/i)
  assert.equal(r.incoming.name, 'Sol'); assert.equal(r.incoming.scoopable, true)
})

test('scoop rate is measured from the tank and shown against the scoop\'s best rate', () => {
  const {i, tick} = ship()
  i.event({event: 'StartJump', timestamp: at(0), JumpType: 'Hyperspace', StarSystem: 'Sol', StarClass: 'G'})
  i.event({event: 'FSDJump', timestamp: at(1), StarSystem: 'Sol'})
  for (let s = 20; s <= 26; s++) { tick(s); i.status(status(s, F.supercruise | F.scooping, 10 + (s - 20) * 0.171)) }
  const r = i.read()
  assert.equal(r.star.class, 'G')
  assert.ok(Math.abs(r.scoop.rate - 0.171) < 0.005, String(r.scoop.rate))
  assert.ok(Math.abs(r.scoop.closeness - 0.5) < 0.02)
  assert.equal(r.advice.key, 'scooping')
  assert.ok(Math.abs(r.scoop.secondsToFull - (32 - 11.026) / 0.171) < 3)
})

test('near the scoop\'s best rate the advice is to hold, since closer only adds heat', () => {
  const {i, tick} = ship()
  for (let s = 20; s <= 26; s++) { tick(s); i.status(status(s, F.supercruise | F.scooping, 10 + (s - 20) * 0.33)) }
  assert.equal(i.read().advice.key, 'scoop-hold')
})

test('a full tank tells the pilot to turn away, and overheating outranks everything', () => {
  const {i, tick} = ship()
  tick(30); i.status(status(30, F.supercruise | F.scooping, 32))
  assert.equal(i.read().advice.key, 'tank-full')
  tick(31); i.status(status(31, F.supercruise | F.scooping | F.overheating, 32))
  const r = i.read()
  assert.equal(r.advice.key, 'overheat'); assert.equal(r.advice.level, 'danger')
})

test('dropping out of supercruise beside a star is called out with the way out', () => {
  const {i, tick} = ship()
  i.event({event: 'SupercruiseExit', timestamp: at(40), StarSystem: 'Sol', Body: 'Sol', BodyType: 'Star'})
  tick(42); i.status(status(42, F.cooldown, 12))
  assert.equal(i.read().advice.key, 'dropped')
  i.event({event: 'SupercruiseEntry', timestamp: at(70), StarSystem: 'Sol'})
  tick(71); i.status(status(71, F.supercruise, 12))
  assert.notEqual(i.read().advice.key, 'dropped')
})

test('arriving at a star that cannot refuel the ship warns, and names a hazard', () => {
  const {i, tick} = ship()
  i.event({event: 'StartJump', timestamp: at(0), JumpType: 'Hyperspace', StarSystem: 'PSR J', StarClass: 'N'})
  i.event({event: 'FSDJump', timestamp: at(10), StarSystem: 'PSR J'})
  tick(30); i.status(status(30, F.supercruise, 9))
  const r = i.read()
  assert.equal(r.advice.key, 'no-fuel-here'); assert.match(r.star.hazard, /jet/i)
  assert.equal(r.star.scoopable, false)
})

test('at a fuel star with room in the tank, the advice is how to start the scoop', () => {
  const {i, tick} = ship()
  i.event({event: 'StartJump', timestamp: at(0), JumpType: 'Hyperspace', StarSystem: 'Sol', StarClass: 'G'})
  i.event({event: 'FSDJump', timestamp: at(10), StarSystem: 'Sol'})
  i.event({event: 'FSDTarget', timestamp: at(11), Name: 'Alpha Centauri', StarClass: 'K', RemainingJumpsInRoute: 3})
  tick(12); i.status(status(12, F.supercruise, 9))
  assert.equal(i.read().advice.key, 'arrived')
  tick(30); i.status(status(30, F.supercruise, 9))
  const r = i.read()
  assert.equal(r.advice.key, 'fuel-star'); assert.equal(r.next.name, 'Alpha Centauri'); assert.equal(r.next.remaining, 3)
  assert.equal(r.fuel.percent, 28)
})

test('events from an old session do not produce fresh warnings', () => {
  const {i, tick} = ship()
  i.event({event: 'SupercruiseExit', timestamp: at(0), Body: 'Sol', BodyType: 'Star'})
  tick(3600); i.status({...status(3600, 0, 12)})
  assert.notEqual(i.read().advice.key, 'dropped')
})

test('the reader follows Status.json and the journal as the game appends to them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saves-'))
  const journal = path.join(dir, 'Journal.2026-12-14T060000.01.log')
  fs.writeFileSync(journal, JSON.stringify(LOADOUT) + '\r\n' + JSON.stringify({event: 'StartJump', timestamp: at(0), JumpType: 'Hyperspace', StarSystem: 'Sol', StarClass: 'G'}) + '\r\n')
  fs.writeFileSync(path.join(dir, 'Status.json'), JSON.stringify(status(2, F.supercruise | F.jump, 20)))
  const read = createInstrumentReader(dir, {now: () => Date.UTC(2026, 11, 14, 6, 0, 3)})
  assert.equal(read().advice.key, 'hyperspace')
  fs.appendFileSync(journal, JSON.stringify({event: 'FSDJump', timestamp: at(3), StarSystem: 'Sol'}) + '\r\n')
  fs.writeFileSync(path.join(dir, 'Status.json'), '{"timestamp":"' + at(3) + '", "event":"Sta')
  assert.equal(read().star.name, 'Sol', 'a half-written status file keeps the last good reading')
  assert.equal(read().scoop.max, 0.342)
})

test('the open panel is reported, so the deck knows when a menu has focus', () => {
  const {i, tick} = ship()
  tick(5); i.status({...status(5, F.supercruise, 20), GuiFocus: 6})
  assert.equal(i.read().gui, 6)
  assert.deepEqual(i.flightState(), {live: true, docked: false, landed: false, gui: 6})
})
