'use strict'
// Live discovery copilot. It reads the game's own journal as you fly and says what the system you are in holds:
// whether anyone was here first, what is left to scan, what is worth mapping or landing on, and what the unsold data is worth.
// It only reads files the game writes. It never touches the game.
const fs = require('fs'), path = require('path')
const {appraise} = require('./exobio')

// Scan values follow the formula the exploration community worked out from sale records. Treat every figure as an estimate.
const Q = 0.56591828
function bodyValue(b, {first = false, mapped = false, firstMap = false} = {}) {
  const cls = String(b.PlanetClass || '').toLowerCase(), terra = /terraform/i.test(b.TerraformState || '')
  let k = 300, bonus = terra ? 93328 : 0
  if (cls.includes('metal rich')) { k = 21790; bonus = terra ? 65631 : 0 }
  else if (cls.includes('ammonia world')) { k = 96932; bonus = 0 }
  else if (cls.includes('class i gas giant')) { k = 1656; bonus = 0 }
  else if (cls.includes('class ii gas giant') || cls.includes('high metal content')) { k = 9654; bonus = terra ? 100677 : 0 }
  else if (cls.includes('water world')) { k = 64831; bonus = terra ? 116295 : 0 }
  else if (cls.includes('earthlike')) { k = 64831; bonus = 116295 }
  k += bonus
  const mass = Number(b.MassEM) > 0 ? Number(b.MassEM) : 1
  let v = k + k * Q * Math.pow(mass, 0.2)
  if (mapped) { v *= first && firstMap ? 3.699622554 : firstMap ? 8.0956 : 3.3333333333; v += Math.max(v * 0.3, 555); v *= 1.25 }
  v = Math.max(500, v)
  return Math.round(first ? v * 2.6 : v)
}
function starValue(s, {first = false} = {}) {
  const t = String(s.StarType || ''), k = /^D/.test(t) ? 14057 : t === 'N' || t === 'H' ? 22628 : t === 'SupermassiveBlackHole' ? 33.5678 : 1200
  const v = k + (Number(s.StellarMass) || 1) * k / 66.25
  return Math.round(first ? v * 2.6 : v)
}

const STAR_NAMES = {O: 'O (Blue-White) Star', B: 'B (Blue-White) Star', A: 'A (Blue-White) Star', F: 'F (White) Star', G: 'G (White-Yellow) Star', K: 'K (Yellow-Orange) Star', M: 'M (Red dwarf) Star', L: 'L (Brown dwarf) Star', T: 'T (Brown dwarf) Star', Y: 'Y (Brown dwarf) Star',
  TTS: 'T Tauri Star', AeBe: 'Herbig Ae/Be Star', N: 'Neutron Star', H: 'Black Hole', K_OrangeGiant: 'K (Yellow-Orange giant) Star', M_RedGiant: 'M (Red giant) Star', A_BlueWhiteSuperGiant: 'A (Blue-White super giant) Star', B_BlueWhiteSuperGiant: 'B (Blue-White super giant) Star', W: 'Wolf-Rayet Star', WC: 'Wolf-Rayet C Star'}
const starName = t => STAR_NAMES[t] || (/^D/.test(t || '') ? `White Dwarf (${t}) Star` : null)
const BODY_NAMES = {'high metal content body': 'High metal content world', 'rocky body': 'Rocky body', 'icy body': 'Icy body', 'rocky ice body': 'Rocky Ice world', 'metal rich body': 'Metal-rich body'}
// "thin carbon dioxide rich atmosphere" in the journal is "Thin Carbon dioxide-rich" in the species table.
function atmosphereName(text) {
  const t = String(text || '').replace(/\s*atmosphere\s*$/i, '').trim().toLowerCase()
  if (!t) return 'No atmosphere'
  const m = t.match(/^(hot )?(thin|thick)? ?(.+?)( rich)?$/); if (!m || !m[3]) return t
  return `${m[1] ? 'Hot ' : ''}${m[2] ? m[2] + ' ' : ''}${m[3][0].toUpperCase()}${m[3].slice(1)}${m[4] ? '-rich' : ''}`.replace(/^t/, 'T').replace(/^Hot t/, 'Hot t')
}

function readCopilot(events, {predicted = () => null} = {}) {
  const systems = new Map(), unsold = new Set(); let current = null, next = null, lost = 0
  const sys = (address, name) => { const k = String(address ?? name); if (!systems.has(k)) systems.set(k, {name: name || null, bodies: new Map(), signals: new Map(), mapped: new Set(), bodyCount: null, allFound: false, verdict: 'unknown'}); const s = systems.get(k); if (name && !s.name) s.name = name; return s }
  const worth = (s, b) => b.StarType ? starValue(b, {first: b.WasDiscovered === false}) : bodyValue(b, {first: b.WasDiscovered === false, mapped: s.mapped.has(b.BodyName), firstMap: b.WasMapped === false})
  const carried = () => [...unsold].reduce((n, s) => n + [...s.bodies.values()].reduce((m, b) => m + worth(s, b), 0), 0)
  for (const e of events) {
    switch (e.event) {
      case 'FSDJump': case 'Location': case 'CarrierJump':
        current = sys(e.SystemAddress, e.StarSystem); if (next && next.name === e.StarSystem) next = null; break
      case 'FSDTarget': next = {name: e.Name, starClass: e.StarClass || null, jumpsLeft: e.RemainingJumpsInRoute ?? null}; break
      case 'FSSDiscoveryScan': { const s = sys(e.SystemAddress, e.SystemName); s.bodyCount = e.BodyCount; break }
      case 'FSSAllBodiesFound': sys(e.SystemAddress, e.SystemName).allFound = true; break
      case 'Scan': {
        if (/Belt Cluster/.test(e.BodyName || '') || (!e.StarType && !e.PlanetClass)) break
        const s = sys(e.SystemAddress, e.StarSystem)
        if (!s.bodies.has(e.BodyID)) { s.bodies.set(e.BodyID, e); unsold.add(s) }
        if (e.StarType && e.DistanceFromArrivalLS === 0 && typeof e.WasDiscovered === 'boolean') s.verdict = e.WasDiscovered ? 'visited' : 'untouched'
        break
      }
      case 'FSSBodySignals': case 'SAASignalsFound': {
        const s = sys(e.SystemAddress), count = type => Number((e.Signals || []).find(x => String(x.Type).includes(type))?.Count) || 0
        s.signals.set(e.BodyName, {bio: count('Biological'), geo: count('Geological')}); break
      }
      case 'SAAScanComplete': sys(e.SystemAddress).mapped.add(e.BodyName); break
      case 'MultiSellExplorationData': case 'SellExplorationData': {
        const names = new Set((e.Discovered || []).map(d => d.SystemName).concat(e.Systems || []))
        for (const s of [...unsold]) if (names.has(s.name)) unsold.delete(s)
        break
      }
      case 'Died': lost = carried(); unsold.clear(); break
    }
  }
  const results = []
  for (const s of systems.values()) { const p = s.name && s.verdict !== 'unknown' ? predicted(s.name) : null; if (p) results.push({name: s.name, known: p.known, untouched: s.verdict === 'untouched'}) }
  const visited = [...systems.values()].filter(s => s.name && s.bodies.size).map(s => s.name).slice(-2000)
  const record = {tested: results.length, untouched: results.filter(r => r.untouched).length, results}
  const carrying = {systems: unsold.size, bodies: [...unsold].reduce((n, s) => n + s.bodies.size, 0), firsts: [...unsold].reduce((n, s) => n + [...s.bodies.values()].filter(b => b.WasDiscovered === false).length, 0), value: carried(), lost}
  if (!current) return {system: null, verdict: 'unknown', predicted: false, bodyCount: null, scanned: 0, remaining: null, allFound: false, bodies: [], next, carrying, record, visited}
  const s = current, arrival = [...s.bodies.values()].find(b => b.StarType && b.DistanceFromArrivalLS === 0)
  const bodies = [...s.bodies.values()].map(b => {
    const isStar = Boolean(b.StarType), first = b.WasDiscovered === false, mapped = s.mapped.has(b.BodyName), sig = s.signals.get(b.BodyName) || {bio: 0, geo: 0}
    const short = b.BodyName === s.name ? 'Star' : String(b.BodyName).startsWith(s.name + ' ') ? b.BodyName.slice(s.name.length + 1) : b.BodyName
    const value = isStar ? starValue(b, {first}) : bodyValue(b, {first}), mapValue = isStar ? null : bodyValue(b, {first, mapped: true, firstMap: b.WasMapped === false})
    const row = {name: short, kind: isStar ? (starName(b.StarType) || `${b.StarType} star`) : b.PlanetClass, isStar, terraformable: /terraform/i.test(b.TerraformState || ''), landable: b.Landable === true, first, mapped,
      value, mapValue, worthMapping: !isStar && !mapped && mapValue >= 1000000, arrivalLs: Math.round(b.DistanceFromArrivalLS || 0), bio: sig.bio, geo: sig.geo, footfallOpen: b.Landable === true && b.WasFootfalled === false, species: [], bioValue: 0}
    if (sig.bio && !isStar) {
      const parentId = (b.Parents || []).map(p => p.Star).find(v => v != null), parent = s.bodies.get(parentId) || arrival
      const a = appraise({subtype: BODY_NAMES[String(b.PlanetClass).toLowerCase()] || b.PlanetClass, atmosphere: atmosphereName(b.Atmosphere), gravity: Number(b.SurfaceGravity) / 9.80665, surface_temperature: b.SurfaceTemperature,
        signals: [{name: 'Biological', count: sig.bio}], parents: parent ? [{type: 'Star', subtype: starName(parent.StarType)}] : []})
      if (a) { row.species = a.likely.slice(0, 6).map(g => ({genus: g.genus, value: g.value, best: g.best, species: g.species.slice(0, 3)})); row.bioValue = a.typical }
    }
    return row
  }).sort((a, b) => a.isStar - b.isStar || (b.mapValue || b.value) + b.bioValue - ((a.mapValue || a.value) + a.bioValue))
  const pred = s.name ? predicted(s.name) : null
  return {system: s.name, verdict: s.verdict, predicted: Boolean(pred), bodyCount: s.bodyCount, scanned: s.bodies.size, remaining: s.bodyCount == null ? null : Math.max(0, s.bodyCount - s.bodies.size), allFound: s.allFound, bodies, next, carrying, record, visited}
}

const WANTED = /"event":"(FSDJump|Location|CarrierJump|FSDTarget|FSSDiscoveryScan|FSSAllBodiesFound|Scan|FSSBodySignals|SAASignalsFound|SAAScanComplete|MultiSellExplorationData|SellExplorationData|Died)"/
function createCopilot(dir, options = {}) {
  const files = new Map(); let stamp = null, held = readCopilot([], options)
  return function read() {
    let names
    try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort() } catch { return held }
    const sizes = names.map(n => { try { return fs.statSync(path.join(dir, n)).size } catch { return -1 } }), now = names.map((n, i) => n + ':' + sizes[i]).join('|')
    if (now === stamp) return held
    names.forEach((n, i) => {
      if (files.get(n)?.size === sizes[i]) return
      const events = []
      try { for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) { if (!WANTED.test(line)) continue; try { events.push(JSON.parse(line)) } catch {} } } catch {}
      files.set(n, {size: sizes[i], events})
    })
    stamp = now; held = readCopilot(names.flatMap(n => files.get(n).events), options)
    return held
  }
}

// Names the finder has predicted, kept so the copilot can score them when you arrive. Names and one number each, nothing else.
function createPredictionStore(file) {
  let map = null
  const load = () => { if (!map) { try { map = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) } catch { map = new Map() } } return map }
  return {
    get: name => { const known = load().get(String(name).toLowerCase()); return known == null ? null : {known} },
    add(list) {
      const m = load(); let changed = false
      for (const p of list) { const k = String(p.name).toLowerCase(); if (m.get(k) !== p.known) { m.delete(k); m.set(k, p.known); changed = true } }
      while (m.size > 6000) m.delete(m.keys().next().value)
      if (changed) { try { fs.writeFileSync(file, JSON.stringify(Object.fromEntries(m))) } catch {} }
    },
  }
}

function createCopilotHandler({read}) {
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/copilot') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const {visited, ...state} = read(); res.end(JSON.stringify(state)) } catch { res.statusCode = 500; res.end(JSON.stringify({error: 'Could not read the journal'})) }
  }
}

module.exports = {bodyValue, starValue, atmosphereName, readCopilot, createCopilot, createPredictionStore, createCopilotHandler}
