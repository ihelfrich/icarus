'use strict'
// Local galaxy store: markets, stations, systems, traffic lanes and exploration heat in one SQLite file.
const fs = require('fs'), os = require('os'), path = require('path')
const {DatabaseSync} = require('node:sqlite')

const DAY = 86400000, HOUR = 3600000
const LANE_HALF_LIFE = 14 * DAY, LANE_MIN_WEIGHT = 0.05, LANE_MAX_ROWS = 200000, LANE_WIDE_LY = 400
// Small areas read lanes through the fx/tx indexes; wide areas walk lanes heaviest-first and stop at the limit.
const LANES_AREA_SQL = 'SELECT * FROM lanes WHERE (fx BETWEEN ? AND ? AND fy BETWEEN ? AND ? AND fz BETWEEN ? AND ?) OR (tx BETWEEN ? AND ? AND ty BETWEEN ? AND ? AND tz BETWEEN ? AND ?)'
const LANES_TOP_SQL = 'SELECT * FROM lanes ORDER BY weight DESC'
const MARKET_MAX_AGE = 90 * DAY, HEAT_MAX_AGE = 7 * DAY
// Fleet carriers hold market ids from 3.70 billion (3.717 billion was the highest seen in Dec 2026). Stations built
// by colonisation and on-foot settlements start at 3.79 billion and are ordinary markets.
const CARRIER_MIN_ID = 3700000000, CARRIER_MAX_ID = 3750000000
const CELL = 10

const LARGE_TYPES = new Set(['coriolis', 'orbis', 'ocellus', 'bernal', 'asteroidbase', 'megaship', 'fleetcarrier', 'craterport', 'crateroutpost',
  'coriolis starport', 'orbis starport', 'ocellus starport', 'asteroid base', 'mega ship', 'fleet carrier', 'planetary port', 'planetary outpost'])

function resolveCacheDir(env = process.env, home = os.homedir()) {
  return env.GALAXY_CACHE_DIR || path.join(home, 'Library', 'Application Support', 'Elite Cockpit', 'cache', 'galaxy')
}

function padFor(pads, type) {
  if (pads && typeof pads === 'object') {
    if (pads.Large > 0) return 3
    if (pads.Medium > 0) return 2
    if (pads.Small > 0) return 1
  }
  const t = String(type || '').toLowerCase()
  if (t === 'outpost') return 2
  return LARGE_TYPES.has(t) ? 3 : null
}

const validPosition = p => Array.isArray(p) && p.length === 3 && p.every(v => typeof v === 'number' && Number.isFinite(v))
const quant = v => Math.floor(v / CELL)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
// CROSS JOIN fixes the join order: without statistics the planner otherwise scans every price row first.
const AREA_OFFERS_SQL = `SELECT c.name AS commodity, m.market_id, m.system_name, m.station_name, m.station_type, m.updated_at, m.x, m.y, m.z,
  r.buy, r.sell, r.stock, r.demand, s.pad, s.arrival_ls, s.name AS st_name
  FROM markets m CROSS JOIN rows r ON r.market_id = m.market_id JOIN commodities c ON c.id = r.commodity_id LEFT JOIN stations s ON s.market_id = m.market_id
  WHERE m.updated_at >= ? AND m.x BETWEEN ? AND ? AND m.y BETWEEN ? AND ? AND m.z BETWEEN ? AND ? AND (? OR m.market_id < ${CARRIER_MIN_ID} OR m.market_id >= ${CARRIER_MAX_ID})`
const box = (c, r) => [c[0] - r, c[0] + r, c[1] - r, c[1] + r, c[2] - r, c[2] + r]

function openStore({dir, now = () => Date.now(), budgetBytes = 2 * 1024 ** 3, laneMaxRows = LANE_MAX_ROWS} = {}) {
  fs.mkdirSync(dir, {recursive: true})
  const file = path.join(dir, 'galaxy.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA journal_size_limit=33554432; PRAGMA busy_timeout=10000; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS systems(address TEXT PRIMARY KEY, name TEXT, name_lc TEXT, x REAL, y REAL, z REAL);
    CREATE INDEX IF NOT EXISTS systems_name ON systems(name_lc);
    CREATE TABLE IF NOT EXISTS stations(market_id INTEGER PRIMARY KEY, system_address TEXT, system_name TEXT, name TEXT, type TEXT, pad INTEGER, arrival_ls REAL, economy TEXT, second_economy TEXT);
    CREATE TABLE IF NOT EXISTS markets(market_id INTEGER PRIMARY KEY, system_name TEXT, system_lc TEXT, station_name TEXT, station_type TEXT, updated_at INTEGER, x REAL, y REAL, z REAL);
    CREATE INDEX IF NOT EXISTS stations_system ON stations(system_address);
    CREATE INDEX IF NOT EXISTS markets_system ON markets(system_lc);
    CREATE INDEX IF NOT EXISTS markets_time ON markets(updated_at);
    CREATE TABLE IF NOT EXISTS commodities(id INTEGER PRIMARY KEY, name TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS rows(commodity_id INTEGER, market_id INTEGER, buy INTEGER, sell INTEGER, stock INTEGER, demand INTEGER, PRIMARY KEY(commodity_id, market_id)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS rows_market ON rows(market_id);
    CREATE TABLE IF NOT EXISTS lanes(key TEXT PRIMARY KEY, fx REAL, fy REAL, fz REAL, tx REAL, ty REAL, tz REAL, weight REAL, at INTEGER, neutron INTEGER);
    CREATE INDEX IF NOT EXISTS lanes_fx ON lanes(fx);
    CREATE INDEX IF NOT EXISTS lanes_tx ON lanes(tx);
    CREATE INDEX IF NOT EXISTS lanes_weight ON lanes(weight);
    CREATE TABLE IF NOT EXISTS heat(cell TEXT, hour INTEGER, kind TEXT, count INTEGER, x REAL, y REAL, z REAL, PRIMARY KEY(cell, hour, kind));
    CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);`)

  const q = {}
  const prep = (name, sql) => (q[name] ||= db.prepare(sql))
  let depth = 0
  function transaction(fn) {
    if (depth) return fn()
    depth++
    db.exec('BEGIN')
    try { const out = fn(); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e } finally { depth-- }
  }

  const commodityIds = new Map()
  function commodityId(name) {
    let id = commodityIds.get(name)
    if (id !== undefined) return id
    prep('comInsert', 'INSERT OR IGNORE INTO commodities(name) VALUES(?)').run(name)
    id = prep('comGet', 'SELECT id FROM commodities WHERE name = ?').get(name).id
    commodityIds.set(name, id)
    return id
  }

  function coordinatesFor(systemAddress, systemName) {
    if (systemAddress != null) {
      const r = prep('sysByAddr', 'SELECT x, y, z FROM systems WHERE address = ?').get(String(systemAddress))
      if (r) return r
    }
    if (systemName) return prep('sysByName', 'SELECT x, y, z FROM systems WHERE name_lc = ? LIMIT 1').get(String(systemName).toLowerCase()) || null
    return null
  }

  function upsertSystem({systemAddress, name, position}) {
    if (!validPosition(position) || (systemAddress == null && !name)) return
    const key = systemAddress != null ? String(systemAddress) : 'name:' + String(name).toLowerCase()
    const lc = name ? String(name).toLowerCase() : null
    transaction(() => {
      prep('sysUpsert', `INSERT INTO systems(address, name, name_lc, x, y, z) VALUES(?, ?, ?, ?, ?, ?)
        ON CONFLICT(address) DO UPDATE SET name = COALESCE(excluded.name, name), name_lc = COALESCE(excluded.name_lc, name_lc), x = excluded.x, y = excluded.y, z = excluded.z`)
        .run(key, name || null, lc, ...position)
      if (lc) prep('mktResolveName', 'UPDATE markets SET x = ?, y = ?, z = ? WHERE system_lc = ? AND x IS NULL').run(...position, lc)
      if (systemAddress != null) prep('mktResolveAddr', `UPDATE markets SET x = ?, y = ?, z = ? WHERE x IS NULL AND market_id IN (SELECT market_id FROM stations WHERE system_address = ?)`).run(...position, key)
    })
  }

  function upsertStation({marketId, systemAddress = null, systemName = null, stationName = null, stationType = null, pads = null, arrivalLs = null, economy = null, secondEconomy = null}) {
    if (!Number.isFinite(marketId)) return
    const address = systemAddress != null ? String(systemAddress) : null
    transaction(() => {
      prep('stUpsert', `INSERT INTO stations(market_id, system_address, system_name, name, type, pad, arrival_ls, economy, second_economy) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(market_id) DO UPDATE SET system_address = COALESCE(excluded.system_address, system_address), system_name = COALESCE(excluded.system_name, system_name),
        name = COALESCE(excluded.name, name), type = COALESCE(excluded.type, type), pad = COALESCE(excluded.pad, pad), arrival_ls = COALESCE(excluded.arrival_ls, arrival_ls),
        economy = COALESCE(excluded.economy, economy), second_economy = COALESCE(excluded.second_economy, second_economy)`)
        .run(marketId, address, systemName, stationName, stationType, padFor(pads, stationType), Number.isFinite(arrivalLs) ? arrivalLs : null, economy, secondEconomy)
      const c = coordinatesFor(address, systemName)
      if (c) prep('mktResolveOne', 'UPDATE markets SET x = ?, y = ?, z = ? WHERE market_id = ? AND x IS NULL').run(c.x, c.y, c.z, marketId)
    })
  }

  function upsertMarket({marketId, systemName, stationName, stationType, updatedAt, rows}) {
    const t = Date.parse(updatedAt || '')
    if (!Number.isFinite(marketId) || !Number.isFinite(t) || !Array.isArray(rows) || t > now() + DAY) return false
    return transaction(() => {
      const existing = prep('mktTime', 'SELECT updated_at FROM markets WHERE market_id = ?').get(marketId)
      if (existing && existing.updated_at >= t) return false
      // A station's stored system is trusted only while the market still reports that system: fleet carriers move.
      const st = prep('stAddr', 'SELECT system_address, system_name FROM stations WHERE market_id = ?').get(marketId)
      const sameSystem = st && (!st.system_name || !systemName || st.system_name.toLowerCase() === String(systemName).toLowerCase())
      const c = coordinatesFor(sameSystem ? st.system_address : null, systemName)
      prep('mktUpsert', `INSERT INTO markets(market_id, system_name, system_lc, station_name, station_type, updated_at, x, y, z) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(market_id) DO UPDATE SET system_name = excluded.system_name, system_lc = excluded.system_lc, station_name = excluded.station_name,
        station_type = COALESCE(excluded.station_type, station_type), updated_at = excluded.updated_at, x = CASE WHEN excluded.system_lc IS NOT system_lc THEN excluded.x ELSE COALESCE(excluded.x, x) END,
        y = CASE WHEN excluded.system_lc IS NOT system_lc THEN excluded.y ELSE COALESCE(excluded.y, y) END,
        z = CASE WHEN excluded.system_lc IS NOT system_lc THEN excluded.z ELSE COALESCE(excluded.z, z) END`)
        .run(marketId, systemName || null, systemName ? String(systemName).toLowerCase() : null, stationName || null, stationType || null, t, c ? c.x : null, c ? c.y : null, c ? c.z : null)
      prep('rowsDelete', 'DELETE FROM rows WHERE market_id = ?').run(marketId)
      const ins = prep('rowInsert', 'INSERT OR REPLACE INTO rows(commodity_id, market_id, buy, sell, stock, demand) VALUES(?, ?, ?, ?, ?, ?)')
      for (const r of rows) {
        if (!r || typeof r.commodity !== 'string') continue
        ins.run(commodityId(r.commodity.toLowerCase()), marketId, r.buyPrice | 0, r.sellPrice | 0, r.stock | 0, r.demand | 0)
      }
      return true
    })
  }

  function* withinSphere(iter, center, radiusLy) {
    for (const r of iter) {
      const p = [r.x, r.y, r.z], d = dist(p, center)
      if (d <= radiusLy) yield [r, p, d]
    }
  }

  function offersFor({commodity, side, center, radiusLy, maxAgeDays, includeCarriers = false}) {
    if (!validPosition(center)) return []
    const imports = side === 'imports'
    const sql = `SELECT m.market_id, m.system_name, m.station_name, m.station_type, m.updated_at, m.x, m.y, m.z, r.buy, r.sell, r.stock, r.demand, s.pad, s.arrival_ls, s.name AS st_name
      FROM rows r JOIN markets m ON m.market_id = r.market_id LEFT JOIN stations s ON s.market_id = m.market_id
      WHERE r.commodity_id = ? AND m.updated_at >= ? AND m.x BETWEEN ? AND ? AND m.y BETWEEN ? AND ? AND m.z BETWEEN ? AND ? AND (? OR m.market_id < ${CARRIER_MIN_ID} OR m.market_id >= ${CARRIER_MAX_ID})
      AND ${imports ? 'r.sell > 0 AND r.demand > 0' : 'r.buy > 0 AND r.stock > 0'} ORDER BY ${imports ? 'r.sell DESC' : 'r.buy ASC'}, m.market_id`
    const it = prep('offers:' + side, sql).iterate(commodityId(String(commodity).toLowerCase()), now() - maxAgeDays * DAY, ...box(center, radiusLy), includeCarriers ? 1 : 0)
    const out = []
    for (const [r, p, d] of withinSphere(it, center, radiusLy)) {
      out.push(toOffer(r, p, d, imports))
      if (out.length >= 100) break
    }
    return out
  }

  function toOffer(r, p, d, imports) {
    return {system: r.system_name, station: r.station_name || r.st_name, type: r.station_type, coordinates: p, distanceLy: Math.round(d * 100) / 100,
      arrivalLs: r.arrival_ls ?? null, pad: r.pad ?? padFor(null, r.station_type), price: imports ? r.sell : r.buy, volume: imports ? r.demand : r.stock,
      updatedAt: new Date(r.updated_at).toISOString(), marketId: r.market_id}
  }

  // Every commodity's offers in one area-first pass: starting from nearby markets reads ~200k rows for the Bubble,
  // where one offersFor per commodity walked every market carrying it galaxy-wide (13 s for 311 commodities).
  function offersByCommodity({center, radiusLy, maxAgeDays, includeCarriers = false}) {
    const out = new Map()
    if (!validPosition(center)) return out
    const it = prep('offersArea', AREA_OFFERS_SQL).iterate(now() - maxAgeDays * DAY, ...box(center, radiusLy), includeCarriers ? 1 : 0)
    for (const [r, p, d] of withinSphere(it, center, radiusLy)) {
      const importing = r.sell > 0 && r.demand > 0, exporting = r.buy > 0 && r.stock > 0
      if (!importing && !exporting) continue
      let entry = out.get(r.commodity)
      if (!entry) out.set(r.commodity, entry = {imports: [], exports: []})
      if (importing) entry.imports.push([r, p, d])
      if (exporting) entry.exports.push([r, p, d])
    }
    // Offers are built only for the 100 survivors per side; most rows in a wide area never become one.
    for (const entry of out.values()) {
      entry.imports = entry.imports.sort((a, b) => b[0].sell - a[0].sell || a[0].market_id - b[0].market_id).slice(0, 100).map(([r, p, d]) => toOffer(r, p, d, true))
      entry.exports = entry.exports.sort((a, b) => a[0].buy - b[0].buy || a[0].market_id - b[0].market_id).slice(0, 100).map(([r, p, d]) => toOffer(r, p, d, false))
    }
    return out
  }

  function commoditiesNear({center, radiusLy, maxAgeDays}) {
    if (!validPosition(center)) return []
    return prep('commodities', `SELECT DISTINCT c.name AS commodity FROM rows r JOIN markets m ON m.market_id = r.market_id JOIN commodities c ON c.id = r.commodity_id
      WHERE m.updated_at >= ? AND m.x BETWEEN ? AND ? AND m.y BETWEEN ? AND ? AND m.z BETWEEN ? AND ? ORDER BY c.name`)
      .all(now() - maxAgeDays * DAY, ...box(center, radiusLy)).map(r => r.commodity)
  }

  function stationsNear({center, radiusLy, limit = 2000}) {
    if (!validPosition(center)) return []
    const it = prep('stationsNear', `SELECT m.market_id, m.system_name, m.station_name, m.station_type, m.updated_at, m.x, m.y, m.z, s.pad, s.economy
      FROM markets m LEFT JOIN stations s ON s.market_id = m.market_id WHERE m.x BETWEEN ? AND ? AND m.y BETWEEN ? AND ? AND m.z BETWEEN ? AND ? ORDER BY m.updated_at DESC`)
      .iterate(...box(center, radiusLy))
    const out = []
    for (const [r, p] of withinSphere(it, center, radiusLy)) {
      out.push({name: r.station_name, system: r.system_name, position: p, pad: r.pad ?? padFor(null, r.station_type), type: r.station_type, economy: r.economy || null,
        updatedAt: new Date(r.updated_at).toISOString(), carrier: r.market_id >= CARRIER_MIN_ID && r.market_id < CARRIER_MAX_ID})
      if (out.length >= limit) break
    }
    return out
  }

  const decay = (weight, from, to) => weight * Math.pow(0.5, (to - from) / LANE_HALF_LIFE)
  db.function('lane_decay', {deterministic: true}, decay)

  function addLane({from, to, neutron = false, at = now()}) {
    if (!validPosition(from) || !validPosition(to)) return
    const key = from.map(quant).join(',') + '>' + to.map(quant).join(',')
    const old = prep('laneGet', 'SELECT weight, at, neutron FROM lanes WHERE key = ?').get(key)
    if (!old) return void prep('laneInsert', 'INSERT INTO lanes(key, fx, fy, fz, tx, ty, tz, weight, at, neutron) VALUES(?, ?, ?, ?, ?, ?, ?, 1, ?, ?)').run(key, ...from, ...to, at, neutron ? 1 : 0)
    const latest = Math.max(old.at, at)
    const weight = decay(old.weight, old.at, latest) + decay(1, at, latest)
    prep('laneUpdate', 'UPDATE lanes SET weight = ?, at = ?, neutron = ? WHERE key = ?').run(weight, latest, old.neutron || neutron ? 1 : 0, key)
  }

  function lanesNear({center, radiusLy, limit = 2000}) {
    if (!validPosition(center)) return []
    const b = box(center, radiusLy), t = now(), out = [], wide = radiusLy > LANE_WIDE_LY
    const inBox = (x, y, z) => x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && z >= b[4] && z <= b[5]
    const rows = wide ? prep('lanesTop', LANES_TOP_SQL).iterate() : prep('lanesArea', LANES_AREA_SQL).iterate(...b, ...b)
    for (const r of rows) {
      if (wide && !inBox(r.fx, r.fy, r.fz) && !inBox(r.tx, r.ty, r.tz)) continue
      const weight = decay(r.weight, r.at, t)
      if (weight < LANE_MIN_WEIGHT) continue
      out.push({from: [r.fx, r.fy, r.fz], to: [r.tx, r.ty, r.tz], weight, neutron: !!r.neutron})
      if (wide && out.length >= limit * 2) break
    }
    return out.sort((a, b) => b.weight - a.weight).slice(0, limit)
  }

  function addHeat({position, kind, at = now()}) {
    if (!validPosition(position)) return
    const q3 = position.map(quant)
    prep('heatUpsert', `INSERT INTO heat(cell, hour, kind, count, x, y, z) VALUES(?, ?, ?, 1, ?, ?, ?) ON CONFLICT(cell, hour, kind) DO UPDATE SET count = count + 1`)
      .run(q3.join(','), Math.floor(at / HOUR), String(kind), ...q3.map(v => (v + 0.5) * CELL))
  }

  function heatNear({center, radiusLy, cellLy = CELL}) {
    if (!validPosition(center)) return []
    const size = Math.max(CELL, cellLy), cells = new Map()
    const it = prep('heatNear', 'SELECT x, y, z, kind, count FROM heat WHERE hour >= ? AND x BETWEEN ? AND ? AND y BETWEEN ? AND ? AND z BETWEEN ? AND ?')
      .iterate(Math.floor((now() - HEAT_MAX_AGE) / HOUR), ...box(center, radiusLy))
    for (const [r, p] of withinSphere(it, center, radiusLy)) {
      const k = p.map(v => Math.floor(v / size)).join(',')
      let c = cells.get(k)
      if (!c) cells.set(k, c = {sum: [0, 0, 0], count: 0, kinds: {}})
      c.count += r.count
      c.kinds[r.kind] = (c.kinds[r.kind] || 0) + r.count
      for (let i = 0; i < 3; i++) c.sum[i] += p[i] * r.count
    }
    // Report each cell at the count-weighted center of its activity, so glows follow where explorers are
    // rather than lining up on the cell lattice.
    return [...cells.values()].map(({sum, count, kinds}) => ({position: sum.map(v => v / count), count, kinds}))
  }

  function unresolvedSystemNames(limit = 10) {
    return prep('unresolved', 'SELECT DISTINCT system_name FROM markets WHERE x IS NULL AND system_name IS NOT NULL LIMIT ?').all(limit).map(r => r.system_name)
  }

  function unresolvedSystemAddresses() {
    return new Set(prep('unresolvedAddr', `SELECT DISTINCT s.system_address FROM markets m JOIN stations s ON s.market_id = m.market_id
      WHERE m.x IS NULL AND s.system_address IS NOT NULL`).all().map(r => r.system_address))
  }

  function getMeta(key) {
    const r = prep('metaGet', 'SELECT value FROM meta WHERE key = ?').get(key)
    return r ? JSON.parse(r.value) : undefined
  }
  function setMeta(key, value) { prep('metaSet', 'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)) }

  function fileBytes() {
    let total = 0
    for (const f of [file, file + '-wal', file + '-shm']) { try { total += fs.statSync(f).size } catch {} }
    return total
  }
  // Pages in use: deleted rows leave free pages that SQLite reuses, so this, not the file size, is what grows.
  const usedBytes = () => {
    const p = db.prepare('SELECT (SELECT page_count FROM pragma_page_count()) - (SELECT freelist_count FROM pragma_freelist_count()) AS used, (SELECT page_size FROM pragma_page_size()) AS size').get()
    return p.used * p.size
  }

  function deleteMarketsBefore(cutoff) {
    prep('rowsOld', 'DELETE FROM rows WHERE market_id IN (SELECT market_id FROM markets WHERE updated_at < ?)').run(cutoff)
    return Number(prep('mktOld', 'DELETE FROM markets WHERE updated_at < ?').run(cutoff).changes)
  }

  // Bulk writers call this between batches: a WAL left to auto-checkpoint grew to 2.7 GB during the first full seed.
  function checkpoint() { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') }

  function prune() {
    const t = now()
    const result = transaction(() => {
      const deletedMarkets = deleteMarketsBefore(t - MARKET_MAX_AGE)
      const deletedHeat = Number(prep('heatOld', 'DELETE FROM heat WHERE hour < ?').run(Math.floor((t - HEAT_MAX_AGE) / HOUR)).changes)
      let deletedLanes = 0
      deletedLanes += Number(prep('laneDecayed', 'DELETE FROM lanes WHERE lane_decay(weight, at, ?) < ?').run(t, LANE_MIN_WEIGHT).changes)
      const over = prep('laneCount', 'SELECT COUNT(*) AS n FROM lanes').get().n - laneMaxRows
      if (over > 0) deletedLanes += Number(prep('laneCap', 'DELETE FROM lanes WHERE key IN (SELECT key FROM lanes ORDER BY lane_decay(weight, at, ?) LIMIT ?)').run(t, over).changes)
      return {deletedMarkets, deletedLanes, deletedHeat}
    })
    while (usedBytes() > budgetBytes) {
      const oldest = prep('mktOldest', 'SELECT updated_at FROM markets ORDER BY updated_at LIMIT 1 OFFSET 999').get()
        || prep('mktNewest', 'SELECT MAX(updated_at) + 1 AS updated_at FROM markets').get()
      if (!oldest || oldest.updated_at == null) break
      result.deletedMarkets += transaction(() => deleteMarketsBefore(oldest.updated_at + 1))
    }
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    return {...result, bytes: fileBytes()}
  }

  function status() {
    const count = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
    const span = db.prepare('SELECT MIN(updated_at) AS lo, MAX(updated_at) AS hi FROM markets').get()
    const iso = v => v == null ? null : new Date(v).toISOString()
    return {markets: count('markets'), systems: count('systems'), stations: count('stations'), lanes: count('lanes'),
      bytes: fileBytes(), newestMarketAt: iso(span.hi), oldestMarketAt: iso(span.lo)}
  }

  return {upsertSystem, upsertStation, upsertMarket, offersFor, offersByCommodity, commoditiesNear, stationsNear, addLane, lanesNear, addHeat, heatNear,
    unresolvedSystemNames, unresolvedSystemAddresses, getMeta, setMeta, status, prune, checkpoint, transaction, close: () => db.close(), dir, file}
}

module.exports = {openStore, resolveCacheDir, padFor, AREA_OFFERS_SQL, LANES_AREA_SQL, LANES_TOP_SQL}
