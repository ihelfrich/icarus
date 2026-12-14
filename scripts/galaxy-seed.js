#!/usr/bin/env node
'use strict'
// One-time (rerunnable) seed of the galaxy map from EDSM's nightly dumps.
// The dumps are streamed through gunzip and parsed line by line; nothing raw is ever written to disk.
//   node scripts/galaxy-seed.js [--stations-only|--systems-only] [--max-age-days 90]
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const {Readable} = require('stream')
const {openStore, resolveCacheDir} = require('../src/service/galaxy-store')
const L = require('../src/service/galaxy-seed-lib')

const STATIONS_URL = 'https://www.edsm.net/dump/stations.json.gz'
const SYSTEMS_URL = 'https://www.edsm.net/dump/systemsWithCoordinates.json.gz'
const TILE = 512, BATCH = 250
let flushes = 0

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const maxAgeDays = Number(args[args.indexOf('--max-age-days') + 1]) || 90
const mb = n => (n / 1048576).toFixed(0)

async function open(url) {
  const res = await fetch(url, {headers: {'User-Agent': 'galaxy-map-seed'}})
  if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 0
  const source = Readable.fromWeb(res.body)
  const progress = {read: 0, total, modified: res.headers.get('last-modified')}
  source.on('data', b => { progress.read += b.length })
  const gunzip = zlib.createGunzip()
  source.on('error', e => gunzip.destroy(e))
  return {lines: L.readLines(source.pipe(gunzip)), progress}
}

function reporter(label, progress, counts) {
  const started = Date.now()
  const timer = setInterval(() => {
    const pct = progress.total ? ` of ${mb(progress.total)} MB (${(100 * progress.read / progress.total).toFixed(1)}%)` : ''
    console.log(`${label}: ${mb(progress.read)} MB${pct}, ${Object.entries(counts).map(([k, v]) => `${v.toLocaleString()} ${k}`).join(', ')}, ${Math.round((Date.now() - started) / 1000)} s`)
  }, 15000)
  return () => clearInterval(timer)
}

async function stationsPass(store) {
  const cutoff = Date.now() - maxAgeDays * 86400000
  const {lines, progress} = await open(STATIONS_URL)
  const counts = {stations: 0, markets: 0}
  const stop = reporter('stations', progress, counts)
  let batch = []
  const flush = () => {
    store.transaction(() => {
      for (const s of batch) {
        store.upsertStation({marketId: s.marketId, systemAddress: s.systemId64, systemName: s.systemName, stationName: s.stationName, stationType: s.type,
          arrivalLs: s.arrivalLs, economy: s.economy, secondEconomy: s.secondEconomy})
        if (store.upsertMarket({marketId: s.marketId, systemName: s.systemName, stationName: s.stationName, stationType: s.type, updatedAt: s.updatedAt, rows: s.rows})) counts.markets++
      }
    })
    batch = []
    if (++flushes % 200 === 0) store.checkpoint()
  }
  try {
    for await (const line of lines) {
      const s = L.parseStationLine(line, cutoff)
      if (!s) continue
      counts.stations++
      batch.push(s)
      if (batch.length >= BATCH) flush()
    }
    flush()
  } finally { stop() }
  store.setMeta('seed.stationsAt', {at: new Date().toISOString(), dump: progress.modified, ...counts, maxAgeDays})
  console.log(`stations done: ${counts.stations.toLocaleString()} fresh stations, ${counts.markets.toLocaleString()} markets stored`)
}

function writeAtomic(file, data) {
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

async function systemsPass(store) {
  const addresses = store.unresolvedSystemAddresses()
  const names = new Set(store.unresolvedSystemNames(1e6).map(n => n.toLowerCase()))
  console.log(`systems: looking for ${addresses.size.toLocaleString()} station systems and ${names.size.toLocaleString()} named systems`)
  const grids = Object.fromEntries(Object.entries(L.GRIDS).map(([k, g]) => [k, L.createDensityGrid(g)]))
  const {lines, progress} = await open(SYSTEMS_URL)
  const counts = {systems: 0, matched: 0}
  const stop = reporter('systems', progress, counts)
  let batch = []
  const flush = () => { store.transaction(() => { for (const s of batch) store.upsertSystem(s) }); batch = []; if (++flushes % 200 === 0) store.checkpoint() }
  try {
    for await (const line of lines) {
      const s = L.parseSystemLine(line)
      if (!s) continue
      counts.systems++
      grids.galaxy.add(s.position[0], s.position[2])
      grids.bubble.add(s.position[0], s.position[2])
      if (addresses.has(String(s.id64)) || (s.name && names.has(s.name.toLowerCase()))) {
        counts.matched++
        batch.push({systemAddress: s.id64, name: s.name, position: s.position})
        if (batch.length >= BATCH) flush()
      }
    }
    flush()
  } finally { stop() }

  const dir = path.join(store.dir, 'density')
  fs.mkdirSync(dir, {recursive: true})
  const meta = {grids: {}, systems: counts.systems, generatedAt: new Date().toISOString(), dumpDates: {systems: progress.modified}}
  for (const [name, g] of Object.entries(L.GRIDS)) {
    const gray = grids[name].toGray8()
    let largest = 0
    for (const t of L.tile(gray, g.width, g.height, TILE)) {
      const png = L.encodePngGray8(t.width, t.height, t.bytes)
      largest = Math.max(largest, png.length)
      writeAtomic(path.join(dir, `${name}-${t.tx}-${t.ty}.png`), png)
    }
    meta.grids[name] = {bounds: {minX: g.minX, maxX: g.maxX, minZ: g.minZ, maxZ: g.maxZ}, width: g.width, height: g.height, tile: TILE, flipZ: true, systems: grids[name].count, largestTileBytes: largest}
  }
  writeAtomic(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1))
  store.setMeta('seed.systemsAt', {at: meta.generatedAt, dump: progress.modified, ...counts})
  console.log(`systems done: ${counts.systems.toLocaleString()} systems binned, ${counts.matched.toLocaleString()} coordinates stored`)
}

async function main() {
  const store = openStore({dir: resolveCacheDir()})
  console.log('cache:', store.dir)
  try {
    if (!flag('--systems-only')) await stationsPass(store)
    if (!flag('--stations-only')) await systemsPass(store)
    console.log('status:', JSON.stringify(store.status()))
  } finally { store.close() }
}

main().catch(e => { console.error('seed failed:', e.message); process.exit(1) })
