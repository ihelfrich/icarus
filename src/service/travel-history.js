'use strict'
// Lifetime travel record from every journal on disk: each system visited, the paths flown between them,
// and first discoveries. The journey reader only looks at recent journals; this one scans them all once and
// then reads only what is appended.
const fs = require('fs'), path = require('path'), {StringDecoder} = require('string_decoder')

const finite = v => typeof v === 'number' && Number.isFinite(v)
const position = p => Array.isArray(p) && p.length === 3 && p.every(finite) ? p : null
const WANTED = /"event":"(?:FSDJump|CarrierJump|Location|Scan|LoadGame)"/

function deriveTravel(events) {
  let fid = null, systems = new Map(), paths = [], current = null, here = null, jumps = 0, carrierJumps = 0, distance = 0, firsts = new Set(), since = null
  const reset = () => { systems = new Map(); paths = []; current = null; here = null; jumps = 0; carrierJumps = 0; distance = 0; firsts = new Set(); since = null }
  for (const e of events) {
    if (e.event === 'LoadGame') { if (e.FID && fid && e.FID !== fid) reset(); fid = e.FID || fid; continue }
    if (e.event === 'Scan') {
      if (e.WasDiscovered === false && e.BodyName && !firsts.has(e.BodyName) && e.ScanType !== 'NavBeaconDetail') {
        firsts.add(e.BodyName)
        const s = systems.get(String(e.SystemAddress ?? e.StarSystem)); if (s) s.firstDiscoveries++
      }
      continue
    }
    const p = position(e.StarPos); if (!p || !e.StarSystem) continue
    const key = String(e.SystemAddress ?? e.StarSystem)
    let s = systems.get(key)
    if (!s) systems.set(key, s = {name: e.StarSystem, position: p, visits: 0, firstAt: e.timestamp, lastAt: e.timestamp, firstDiscoveries: 0})
    since = since || e.timestamp
    const moved = here !== key
    if (e.event === 'Location') {
      // Logging in, respawning or riding a taxi puts the ship somewhere without a jump: start a new path.
      if (moved || !current) { current = [{name: s.name, p}]; paths.push(current); s.visits++; s.lastAt = e.timestamp }
    } else {
      if (!current) { current = []; paths.push(current) }
      current.push({name: s.name, p}); s.visits++; s.lastAt = e.timestamp
      if (e.event === 'FSDJump') { jumps++; if (finite(e.JumpDist)) distance += e.JumpDist } else carrierJumps++
    }
    here = key
  }
  const list = [...systems.values()]
  return {
    systems: list,
    paths: paths.filter(p => p.length > 1),
    totals: {jumps, carrierJumps, systems: list.length, distanceLy: Math.round(distance * 10) / 10,
      farthestFromSolLy: list.length ? Math.round(Math.max(...list.map(s => Math.hypot(...s.position)))) : null, firstDiscoveries: firsts.size, since},
  }
}

function createTravelReader(dir) {
  const files = new Map()
  let cacheKey = '', cached = null
  return () => {
    const names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort()
    for (const old of files.keys()) if (!names.includes(old)) files.delete(old)
    for (const name of names) {
      const file = path.join(dir, name), size = fs.statSync(file).size
      let f = files.get(name)
      if (!f || size < f.offset) files.set(name, f = {offset: 0, pending: '', events: [], decoder: new StringDecoder('utf8')})
      if (size <= f.offset) continue
      const fd = fs.openSync(file, 'r')
      try {
        const buf = Buffer.alloc(size - f.offset), n = fs.readSync(fd, buf, 0, buf.length, f.offset)
        f.offset += n
        const lines = (f.pending + f.decoder.write(buf.subarray(0, n))).split('\n')
        f.pending = lines.pop()
        for (const line of lines) { if (!WANTED.test(line.replace(/": "/g, '":"').replace(/", "/g, '","').slice(0, 120))) continue; try { f.events.push(slim(JSON.parse(line))) } catch {} }
      } finally { fs.closeSync(fd) }
    }
    const key = names.map(n => n + ':' + files.get(n).offset).join('|')
    if (key !== cacheKey) { cacheKey = key; cached = deriveTravel(names.flatMap(n => files.get(n).events)) }
    return cached
  }
}

// Keep only the fields deriveTravel reads, so a long journal archive stays small in memory.
function slim(e) {
  return {timestamp: e.timestamp, event: e.event, FID: e.FID, StarSystem: e.StarSystem, SystemAddress: e.SystemAddress, StarPos: e.StarPos, JumpDist: e.JumpDist,
    BodyName: e.BodyName, WasDiscovered: e.WasDiscovered, ScanType: e.ScanType}
}

module.exports = {deriveTravel, createTravelReader}
