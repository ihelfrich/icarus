'use strict'
// Flight instruments for the fly-by-wire deck, worked out only from files Elite itself writes: Status.json
// (flags and fuel, about once a second) and the journal. Nothing here touches the game or sends input. The
// game publishes no heat percentage and no distance to the star, so the scoop's fill rate against its rated
// best stands in for how close the ship is.
const fs = require('fs'), path = require('path'), {StringDecoder} = require('string_decoder')

const BITS = {docked: 0, landed: 1, landingGear: 2, supercruise: 4, hardpoints: 6, cargoScoop: 9, scooping: 11, massLocked: 16,
  charging: 17, cooldown: 18, lowFuel: 19, overheating: 20, inDanger: 22, interdicted: 23, inShip: 24, hyperspace: 30}
function decodeFlags(status) {
  const flags = Number(status && status.Flags) || 0, flags2 = Number(status && status.Flags2) || 0, out = {}
  for (const [name, bit] of Object.entries(BITS)) out[name] = Math.floor(flags / 2 ** bit) % 2 === 1
  out.hyperdriveCharging = Math.floor(flags2 / 2 ** 19) % 2 === 1
  return out
}

// Best scoop rate in kg/s by module size, ratings E to A.
const SCOOP = {1: [18, 24, 30, 36, 42], 2: [32, 43, 54, 65, 75], 3: [75, 100, 126, 151, 176], 4: [147, 196, 245, 294, 342],
  5: [247, 330, 412, 494, 577], 6: [376, 502, 627, 753, 878], 7: [534, 712, 890, 1068, 1245], 8: [720, 960, 1200, 1440, 1680]}
function scoopMax(item) {
  const m = /^int_fuelscoop_size(\d)_class(\d)/i.exec(String(item || ''))
  return m && SCOOP[m[1]] && SCOOP[m[1]][m[2] - 1] ? SCOOP[m[1]][m[2] - 1] / 1000 : null
}

const JET = 'Stay out of the two jet cones unless you mean to supercharge the drive.'
const STARS = [
  [/^O/, 'O blue-white', [155, 176, 255], true], [/^B/, 'B blue-white', [170, 191, 255], true], [/^A/, 'A white', [213, 224, 255], true],
  [/^F/, 'F white', [249, 245, 255], true], [/^G/, 'G yellow-white', [255, 237, 227], true], [/^K/, 'K orange', [255, 218, 181], true],
  [/^M/, 'M red', [255, 181, 108], true],
  [/^N$/, 'Neutron star', [190, 220, 255], false, JET], [/^D/, 'White dwarf', [225, 235, 255], false, JET],
  [/^(H|SupermassiveBlackHole)$/, 'Black hole', [120, 90, 160], false, 'Nothing to see or scoop. Turn away before throttling up.'],
  [/^(L|T|Y)$/, 'Brown dwarf', [170, 90, 70], false], [/^TTS$/, 'T Tauri', [255, 200, 150], false], [/^(AeBe)$/, 'Herbig Ae/Be', [220, 225, 255], false],
  [/^W/, 'Wolf-Rayet', [190, 210, 255], false, 'Very hot. Keep well back.'], [/^(C|S|MS)/, 'Carbon star', [255, 140, 90], false],
]
function starInfo(name, starClass) {
  if (!name && !starClass) return null
  const row = STARS.find(r => r[0].test(String(starClass || '')))
  return {name: name || null, class: starClass || null, kind: row ? row[1] : starClass ? `Class ${starClass}` : 'Unknown star',
    color: row ? `rgb(${row[2].join(',')})` : 'rgb(200,200,200)', scoopable: row ? row[3] : null, hazard: row && row[4] ? row[4] : null}
}

const ms = stamp => Date.parse(stamp) || 0
const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d

function createInstruments({now = Date.now} = {}) {
  let status = null, flags = decodeFlags(null), capacity = null, max = null
  let star = null, incoming = null, next = null, arrivedAt = 0, droppedAt = 0
  let samples = []

  function event(e) {
    if (!e || !e.event) return
    if (e.event === 'Loadout') {
      capacity = e.FuelCapacity && Number(e.FuelCapacity.Main) || capacity
      const scoop = (e.Modules || []).map(m => scoopMax(m.Item)).find(Boolean)
      max = scoop || null
    } else if (e.event === 'FSDTarget') next = {...starInfo(e.Name, e.StarClass), remaining: Number.isFinite(e.RemainingJumpsInRoute) ? e.RemainingJumpsInRoute : null}
    else if (e.event === 'StartJump' && e.JumpType === 'Hyperspace') incoming = starInfo(e.StarSystem, e.StarClass)
    else if (e.event === 'FSDJump' || e.event === 'CarrierJump' || e.event === 'Location') {
      star = incoming && incoming.name === e.StarSystem ? incoming : star && star.name === e.StarSystem ? star : starInfo(e.StarSystem, null)
      incoming = null; droppedAt = 0
      if (e.event === 'FSDJump') arrivedAt = ms(e.timestamp)
      if (next && next.name === e.StarSystem) next = null
    } else if (e.event === 'SupercruiseExit') droppedAt = e.BodyType === 'Star' ? ms(e.timestamp) : 0
    else if (e.event === 'SupercruiseEntry' || e.event === 'Docked') droppedAt = 0
  }

  function setStatus(s) {
    if (!s || s.event !== 'Status') return
    status = s; flags = decodeFlags(s)
    const fuel = s.Fuel && Number(s.Fuel.FuelMain)
    if (!flags.scooping || !Number.isFinite(fuel)) { samples = []; return }
    const t = ms(s.timestamp) || now()
    if (!samples.length || samples[samples.length - 1].t !== t) samples.push({t, fuel})
    samples = samples.filter(x => t - x.t <= 8000)
  }

  function read() {
    const t = now(), live = !!status && (Number(status.Flags) || 0) !== 0
    const main = status && status.Fuel && Number.isFinite(Number(status.Fuel.FuelMain)) ? Number(status.Fuel.FuelMain) : null
    const percent = main != null && capacity ? Math.min(100, round(main / capacity * 100)) : null
    const first = samples[0], last = samples[samples.length - 1]
    const rate = flags.scooping && last && last.t - first.t >= 1000 ? Math.max(0, (last.fuel - first.fuel) / ((last.t - first.t) / 1000)) : null
    const full = percent != null && percent >= 99.5
    const scoop = {active: flags.scooping, rate: rate == null ? null : round(rate, 3), max,
      closeness: rate != null && max ? Math.min(1, round(rate / max, 2)) : null,
      secondsToFull: rate && capacity && main != null && !full ? Math.round((capacity - main) / rate) : null}
    const sinceArrival = arrivedAt ? (t - arrivedAt) / 1000 : Infinity, sinceDrop = droppedAt ? (t - droppedAt) / 1000 : Infinity
    const say = (level, key, title, text, speak) => ({level, key, title, text, say: speak || title})
    const comingUp = incoming ? `${incoming.name} is a ${incoming.kind}${incoming.scoopable ? ', and it can refuel you' : incoming.scoopable === false ? ', and it cannot refuel you' : ''}.` : ''
    let advice
    if (!live) advice = say('idle', 'offline', 'Waiting for Elite', 'These instruments come alive when you are in the cockpit.', '')
    else if (flags.overheating) advice = say('danger', 'overheat', 'Too hot', 'Heat is over 100%. Turn away from the star and throttle up until it drops.', 'Heat critical. Turn away from the star.')
    else if (!flags.supercruise && !flags.docked && sinceDrop < 90) advice = say('danger', 'dropped', 'Dropped out beside the star', 'Set throttle to zero and wait for the drive to cool down. Then turn until the star is behind you and jump, or go back to supercruise.', 'Dropped out beside the star. Throttle to zero.')
    else if (flags.interdicted) advice = say('danger', 'interdicted', 'Interdiction', 'Someone is pulling you out of supercruise. This needs the real controls.', 'Interdiction.')
    else if (flags.hyperspace) advice = say(incoming && incoming.hazard ? 'warn' : 'info', 'hyperspace', incoming ? `In hyperspace to ${incoming.name}` : 'In hyperspace', `Set throttle to zero now, so you arrive stopped in front of the star. ${comingUp} ${incoming && incoming.hazard || ''}`.trim(), `Throttle to zero. ${incoming ? (incoming.scoopable ? 'Fuel star ahead.' : incoming.hazard ? incoming.kind + ' ahead. Take care.' : 'No fuel at the next star.') : ''}`.trim())
    else if (flags.scooping && full) advice = say('ok', 'tank-full', 'Tank full', 'Pitch away from the star until it is off the screen, then throttle up and jump.', 'Tank full. Turn away and jump.')
    else if (flags.scooping && (flags.charging || flags.hyperdriveCharging)) advice = say('warn', 'charging-hot', 'Charging beside the star', 'Heat climbs fast while the drive charges this close. If the jump is not lined up, turn away first.', 'Charging beside the star. Watch the heat.')
    else if (flags.scooping && scoop.closeness != null && scoop.closeness >= 0.85) advice = say('warn', 'scoop-hold', 'Close enough', `The scoop is at ${Math.round(scoop.closeness * 100)}% of its best rate. Hold this distance: closer only adds heat.`, 'Close enough. Hold here.')
    else if (flags.scooping) advice = say('ok', 'scooping', rate != null ? `Scooping ${round(rate * 1000)} kg/s` : 'Scooping', `${scoop.secondsToFull != null ? `About ${scoop.secondsToFull} seconds to a full tank. ` : ''}Ease closer for a faster fill, and back off if the heat warning sounds.`, 'Scooping.')
    else if (flags.supercruise && sinceArrival < 8) advice = say('warn', 'arrived', star && star.name ? `Arrived at ${star.name}` : 'Arrived', `The star is dead ahead. If you are still moving, set throttle to zero before anything else. ${star && star.hazard || ''}`.trim(), `Arrived. ${star && star.hazard ? star.kind + '. Take care.' : star && star.scoopable ? 'Fuel star.' : ''}`.trim())
    else if (flags.charging || flags.hyperdriveCharging) advice = say('info', 'charging', 'Drive charging', next && next.name ? `Hold the nose on ${next.name}. The jump fires once you are lined up and at full charge.` : 'Hold the nose on the target.', 'Drive charging.')
    else if (flags.supercruise && star && star.scoopable === false && sinceArrival < 240) advice = say('warn', 'no-fuel-here', 'No fuel at this star', `${star.kind}. ${star.hazard || ''} Turn until the star is off the screen, target the next system and jump.`.replace(/\s+/g, ' ').trim(), 'No fuel here. Turn away and jump on.')
    else if (flags.supercruise && star && star.scoopable && percent != null && percent < 99 && sinceArrival < 240) advice = say('ok', 'fuel-star', `Fuel star, tank at ${percent}%`, 'Set throttle near half and ease toward the star until the scoop starts. The bar here shows how hard it is filling.', '')
    else if (flags.cooldown) advice = say('info', 'cooldown', 'Drive cooling down', 'A few seconds until the drive can charge again.', '')
    else if (flags.lowFuel) advice = say('warn', 'low-fuel', 'Fuel under 25%', next && next.scoopable === false ? `${next.name} cannot refuel you. Scoop before you leave a fuel star.` : 'Scoop at the next fuel star.', 'Fuel low.')
    else if (flags.massLocked && !flags.docked) advice = say('info', 'mass-locked', 'Mass locked', 'Fly clear of the station or ship nearby before the drive will charge.', '')
    else if (flags.docked) advice = say('idle', 'docked', 'Docked', 'Launch from the real controls. The deck is for the long haul.', '')
    else if (flags.supercruise) advice = say('ok', 'supercruise', 'Supercruise', next && next.name ? `Next: ${next.name}${next.remaining != null ? `, ${next.remaining} jumps left` : ''}. Point at it and press Jump.` : 'No target set. Plot a route on the galaxy map.', '')
    else advice = say('info', 'normal-space', 'Normal space', 'Throttle up and press Jump, or Supercruise, when clear.', '')
    return {live, at: status ? status.timestamp : null, gui: status && Number(status.GuiFocus) || 0,
      flags: {supercruise: flags.supercruise, hyperspace: flags.hyperspace, charging: flags.charging || flags.hyperdriveCharging, cooldown: flags.cooldown, massLocked: flags.massLocked,
        scooping: flags.scooping, overheating: flags.overheating, lowFuel: flags.lowFuel, docked: flags.docked, landingGear: flags.landingGear, cargoScoop: flags.cargoScoop, hardpoints: flags.hardpoints},
      fuel: {main: main == null ? null : round(main, 2), capacity, percent}, scoop, star, incoming, next, advice}
  }
  // What the deck needs to decide whether a menu key is safe to send.
  const flightState = () => ({live: !!status && (Number(status.Flags) || 0) !== 0, docked: flags.docked, landed: flags.landed, gui: status && Number(status.GuiFocus) || 0})
  return {event, status: setStatus, read, flightState}
}

// Follows Status.json and the journals in the save folder. Only the newest three journals are read at start.
const WANTED = /"event":\s?"(Loadout|FSDTarget|StartJump|FSDJump|CarrierJump|Location|SupercruiseExit|SupercruiseEntry|Docked)"/
function createInstrumentReader(dir, {now = Date.now} = {}) {
  const inst = createInstruments({now}), files = new Map()
  let statusStamp = ''
  const read = () => {
    let names = []
    try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort().slice(-3) } catch {}
    for (const name of names) {
      const file = path.join(dir, name)
      let size = 0; try { size = fs.statSync(file).size } catch { continue }
      let f = files.get(name)
      if (!f || size < f.offset) files.set(name, f = {offset: 0, pending: '', decoder: new StringDecoder('utf8')})
      if (size <= f.offset) continue
      const fd = fs.openSync(file, 'r')
      try {
        const buf = Buffer.alloc(size - f.offset), n = fs.readSync(fd, buf, 0, buf.length, f.offset)
        f.offset += n
        const lines = (f.pending + f.decoder.write(buf.subarray(0, n))).split('\n'); f.pending = lines.pop()
        for (const line of lines) { if (!WANTED.test(line.slice(0, 160))) continue; try { inst.event(JSON.parse(line)) } catch {} }
      } finally { fs.closeSync(fd) }
    }
    for (const old of [...files.keys()]) if (!names.includes(old)) files.delete(old)
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, 'Status.json'), 'utf8'))
      if (s && s.timestamp + '|' + s.Flags + '|' + JSON.stringify(s.Fuel) !== statusStamp) { statusStamp = s.timestamp + '|' + s.Flags + '|' + JSON.stringify(s.Fuel); inst.status(s) }
    } catch {}
    return inst.read()
  }
  read.flightState = () => { read(); return inst.flightState() }
  return read
}

module.exports = {decodeFlags, scoopMax, starInfo, createInstruments, createInstrumentReader}
