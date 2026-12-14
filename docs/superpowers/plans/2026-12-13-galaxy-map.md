# Living Galaxy Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Stellar Atlas into a live galaxy map: real charted-space density from EDSM's dumps, a price book seeded from EDSM and kept fresh by EDDN, best trades across every commodity, traffic and neutron lanes, exploration heat and live tracers, centered on the ship or any system.

**Architecture:** A SQLite store (`node:sqlite`) under the cache folder holds markets, stations, systems, lanes and heat. A one-time streamed seed fills it and writes density tiles; an in-process `zeromq` EDDN listener keeps it live through pure normalizers. Read-only GET endpoints expose status, density tiles, live events, view-bounded layers and best trades, and the iPad gateway forwards them. `atlas.js` adds bands by camera scale, orthographic projection outside the local band, density rendering, a separate tracer canvas, new layers and panels.

**Tech Stack:** Node 24 (`node:sqlite`, `node:zlib` incl. `zlib.crc32`, `node:test`), `zeromq@6` (only new dependency), vanilla JS + Canvas 2D on the client.

**Spec:** `docs/superpowers/specs/2026-12-13-galaxy-map-design.md`

## Global Constraints

- **Never more than 10 GB on disk for this feature at any moment.** Raw dumps are never written to disk. Internal cache ceiling: 2 GB (`2 * 1024 ** 3` bytes), enforced by pruning.
- Cache folder: `~/Library/Application Support/Elite Cockpit/cache/galaxy/`, overridden by `GALAXY_CACHE_DIR`.
- Retention: market rows ≤ 90 days; live events 10 minutes in memory; heat hourly cells 7 days; lanes half-life 14 days, pruned below weight 0.05.
- Trade defaults: market age 7 days (options 1, 3, 7, 30, 90); fleet carriers (market ID ≥ 3,700,000,000) excluded unless asked; results capped at 30.
- Every endpoint response under 1.5 MB. Gateway: GET only, explicit query rebuilding, explicit URL-length and timeout entries for new routes; `POST /cockpit/galaxy-feed` is not forwarded.
- Never store or expose EDDN `uploaderID`; never link events into per-commander paths.
- Live animation: tracer canvas only, ≤ 30 fps, stops when the tab is hidden, still markers under `prefers-reduced-motion`.
- Client code has no unit-test harness in this repo; client tasks are verified live in the browser. Server modules are test-driven with `node:test`. Full suite: `node --test tests/*.test.js` (37 passing before this plan).
- Client files deploy with `npm run build:client` (the service serves `build/client`).
- Restart the service: `pkill -f "src/service/main.js --port 3300"`, then relaunch with the same arguments (`--port 3300 --save-game-dir "<the Highball play bottle's Saved Games/Frontier Developments/Elite Dangerous path, as shown by ps before the kill>"`) under `nohup`, logging to `/tmp/elite-cockpit-service.log`.
- Before Task 1: create branch `galaxy-map` from `main`; check ListAgents and the Agent Log for another session on Elite Cockpit; add one Agent Log entry "IN PROGRESS: Living galaxy map" (Project: Elite Cockpit, Working Root: this repo).
- Match the terse style of the surrounding files; do not reformat existing code.

## Review Focus

- A market seen in `commodity/3` whose system has no known coordinates must not appear in trades with fake coordinates; it waits for a coordinate (index, EDDN journal, or rate-limited backfill).
- A seed run while the service is live must not overwrite fresher EDDN prices (newest market time wins).
- EDDN silence (weekly restart, network drop) must surface as "disconnected" in status and recover without a service restart.
- At galaxy scale in the default 3D view, lanes, stations, tracers and density must line up (orthographic blend), and the local band must look exactly as before.
- Disk use during the seed must stay near the final database size; no temporary file of dump size may appear.

---

### Task 1: Galaxy store

**Files:**
- Create: `src/service/galaxy-store.js`
- Test: `tests/galaxy-store.test.js`

**Interfaces:**
- Produces:
  - `resolveCacheDir(env = process.env, home = os.homedir()) -> string`
  - `openStore({dir, now = () => Date.now(), budgetBytes = 2 * 1024 ** 3}) -> store`, creating `dir` and `galaxy.sqlite` (WAL, `busy_timeout` 5000).
  - `store.upsertSystem({systemAddress, name, position})`
  - `store.upsertStation({marketId, systemAddress?, systemName?, stationName?, stationType?, pads?, arrivalLs?, economy?, secondEconomy?})` (merges non-null fields)
  - `store.upsertMarket({marketId, systemName, stationName, stationType, updatedAt, rows: [{commodity, buyPrice, sellPrice, stock, demand}]}) -> boolean` (false when stored market time ≥ incoming)
  - `store.offersFor({commodity, side: 'imports'|'exports', center, radiusLy, maxAgeDays, includeCarriers = false}) -> offer[]` in the `ardent.js` offer shape `{system, station, type, coordinates, distanceLy, arrivalLs, pad, price, volume, updatedAt}`; `imports` = station buys (`sellPrice`, `demand`, price descending), `exports` = station sells (`buyPrice`, `stock`, price ascending); at most 100; offers without coordinates are omitted.
  - `store.commoditiesNear({center, radiusLy, maxAgeDays}) -> string[]`
  - `store.stationsNear({center, radiusLy, limit}) -> [{name, system, position, pad, type, economy, updatedAt, carrier}]`
  - `store.addLane({from, to, neutron, at})`, `store.lanesNear({center, radiusLy, limit}) -> [{from, to, weight, neutron}]` (weight decayed with 14-day half-life to `now()`)
  - `store.addHeat({position, kind, at})`, `store.heatNear({center, radiusLy, cellLy}) -> [{position, count, kinds}]` (last 7 days)
  - `store.unresolvedSystemNames(limit) -> string[]` (markets whose system has no coordinates)
  - `store.getMeta(key)`, `store.setMeta(key, value)` (JSON values)
  - `store.status() -> {markets, rows, systems, stations, lanes, bytes, newestMarketAt, oldestMarketAt}`
  - `store.prune() -> {deletedMarkets, deletedLanes, deletedHeat, bytes}`
  - `store.close()`
- Pad rule: from `pads` when present (Large > 0 → 3, Medium > 0 → 2, Small > 0 → 1); else by station type: `Outpost` → 2; `Coriolis`, `Orbis`, `Ocellus`, `Bernal`, `AsteroidBase`, `MegaShip`, `FleetCarrier`, `CraterPort`, `CraterOutpost`, `Coriolis Starport`, `Orbis Starport`, `Ocellus Starport`, `Asteroid base`, `Mega ship`, `Fleet Carrier`, `Planetary Port`, `Planetary Outpost` → 3; anything else → `null`. A `null` pad needs no special handling: `null < requiredPad` is true in JavaScript, so `rankTradeCorridors` already skips it.
- Coordinates for a market: by the station's `systemAddress` in `systems`, else by case-insensitive system name in `systems`.

- [ ] **Step 1: Write the failing tests**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {openStore, resolveCacheDir} = require('../src/service/galaxy-store')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'galaxy-store-'))
const day = 86400000, T = Date.parse('2026-12-13T00:00:00Z')

test('cache dir honors GALAXY_CACHE_DIR, else Application Support', () => {
  assert.equal(resolveCacheDir({GALAXY_CACHE_DIR: '/x/y'}, '/home'), '/x/y')
  assert.equal(resolveCacheDir({}, '/home'), path.join('/home', 'Library', 'Application Support', 'Elite Cockpit', 'cache', 'galaxy'))
})

test('newest market wins and offers carry coordinates, pad and price in ardent shape', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertStation({marketId: 10, systemAddress: 1, stationName: 'A Port', stationType: 'Coriolis', arrivalLs: 300})
  assert.equal(s.upsertMarket({marketId: 10, systemName: 'Alpha', stationName: 'A Port', stationType: 'Coriolis', updatedAt: new Date(T - day).toISOString(), rows: [{commodity: 'gold', buyPrice: 9000, sellPrice: 8900, stock: 50, demand: 0}]}), true)
  assert.equal(s.upsertMarket({marketId: 10, systemName: 'Alpha', stationName: 'A Port', stationType: 'Coriolis', updatedAt: new Date(T - 2 * day).toISOString(), rows: [{commodity: 'gold', buyPrice: 1, sellPrice: 1, stock: 1, demand: 0}]}), false)
  const [o] = s.offersFor({commodity: 'gold', side: 'exports', center: [3, 4, 0], radiusLy: 50, maxAgeDays: 7})
  assert.deepEqual({system: o.system, station: o.station, coordinates: o.coordinates, distanceLy: o.distanceLy, pad: o.pad, price: o.price, volume: o.volume, arrivalLs: o.arrivalLs}, {system: 'Alpha', station: 'A Port', coordinates: [0, 0, 0], distanceLy: 5, pad: 3, price: 9000, volume: 50, arrivalLs: 300})
})

test('offers exclude stale markets, unknown coordinates and fleet carriers by default', () => {
  const s = openStore({dir: tmp(), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  const row = [{commodity: 'gold', buyPrice: 0, sellPrice: 9500, stock: 0, demand: 100}]
  s.upsertMarket({marketId: 11, systemName: 'Alpha', stationName: 'Old', stationType: 'Outpost', updatedAt: new Date(T - 10 * day).toISOString(), rows: row})
  s.upsertMarket({marketId: 12, systemName: 'Nowhere', stationName: 'Lost', stationType: 'Outpost', updatedAt: new Date(T).toISOString(), rows: row})
  s.upsertMarket({marketId: 3700000001, systemName: 'Alpha', stationName: 'X1Y-2ZZ', stationType: 'FleetCarrier', updatedAt: new Date(T).toISOString(), rows: row})
  assert.deepEqual(s.offersFor({commodity: 'gold', side: 'imports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7}), [])
  assert.equal(s.offersFor({commodity: 'gold', side: 'imports', center: [0, 0, 0], radiusLy: 50, maxAgeDays: 7, includeCarriers: true}).length, 1)
  assert.deepEqual(s.unresolvedSystemNames(10), ['Nowhere'])
})

test('lanes decay with a 14-day half-life; prune drops 90-day-old markets', () => {
  let now = T
  const s = openStore({dir: tmp(), now: () => now})
  s.addLane({from: [0, 0, 0], to: [10, 0, 0], neutron: true, at: T})
  now = T + 14 * day
  const [lane] = s.lanesNear({center: [0, 0, 0], radiusLy: 100, limit: 10})
  assert.ok(Math.abs(lane.weight - 0.5) < 0.01)
  assert.equal(lane.neutron, true)
  s.upsertMarket({marketId: 13, systemName: 'Alpha', stationName: 'P', stationType: 'Outpost', updatedAt: new Date(T - 91 * day).toISOString(), rows: [{commodity: 'gold', buyPrice: 1, sellPrice: 1, stock: 1, demand: 1}]})
  assert.equal(s.prune().deletedMarkets, 1)
  assert.ok(s.status().bytes > 0)
})
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/galaxy-store.test.js`
Expected: FAIL with `Cannot find module '../src/service/galaxy-store'`

- [ ] **Step 3: Implement `galaxy-store.js`**

Tables: `systems(address PRIMARY KEY, name, name_lc, x, y, z)` with an index on `name_lc`; `stations(market_id PRIMARY KEY, system_address, system_name, name, type, pad, arrival_ls, economy, second_economy)`; `markets(market_id PRIMARY KEY, system_name, station_name, station_type, updated_at INTEGER)`; `rows(market_id, commodity, buy, sell, stock, demand, PRIMARY KEY(market_id, commodity))`; `lanes(key PRIMARY KEY, fx, fy, fz, tx, ty, tz, weight, at, neutron)` where `key` quantizes both endpoints to 10 ly and adding to an existing lane first decays its weight to `at`, then adds 1; `heat(cell, hour, kind, count, x, y, z, PRIMARY KEY(cell, hour, kind))` with 10 ly cells; `meta(key PRIMARY KEY, value)`. Radius queries use a bounding-box `WHERE` then exact distance in JS. `upsertMarket` replaces all rows for the market inside one transaction. Budget: `prune()` deletes markets older than 90 days, heat older than 7 days and lanes whose decayed weight < 0.05, then, while the file size exceeds `budgetBytes`, deletes the oldest 1,000 markets and checkpoints (`PRAGMA wal_checkpoint(TRUNCATE)`); `bytes` is the size of the database plus its WAL.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/galaxy-store.test.js`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/service/galaxy-store.js tests/galaxy-store.test.js
git commit -m "Add SQLite galaxy store for markets, systems, lanes and heat"
```

---

### Task 2: EDDN normalizer with real fixtures

**Files:**
- Create: `src/service/eddn-normalize.js`
- Create: `tests/fixtures/eddn/` (real messages)
- Create: `scripts/capture-eddn-fixtures.js`
- Test: `tests/eddn-normalize.test.js`

**Interfaces:**
- Produces: `normalize(envelope) -> record[]`, pure, never reading `header.uploaderID`. Record kinds:
  - `{kind: 'market', marketId, systemName, stationName, stationType, updatedAt, rows}` from `commodity/3` (rows keep `name`→`commodity`, `buyPrice`, `sellPrice`, `stock`, `demand`; rows with both stock and demand ≤ 0 dropped)
  - `{kind: 'system', systemAddress, name, position}` from any `journal/1` with `StarPos` and from each `navroute/1` hop
  - `{kind: 'station', marketId, systemAddress, systemName, stationName, stationType, pads, arrivalLs, economy}` from `journal/1 Docked`
  - `{kind: 'event', type: 'jump'|'dock'|'scan'|'organic'|'codex', position, at}` from `FSDJump`/`CarrierJump`, `Docked`, `Scan`/`FSSDiscoveryScan`/`SAASignalsFound`/`fssdiscoveryscan/1`/`fssbodysignals/1`, `scanorganic/1`, `codexentry/1`, whenever a position is present
  - `{kind: 'lane', from, to, neutron, at}` for each consecutive hop pair in `navroute/1` (`neutron` when the `from` hop's `StarClass` is `N`)
- Malformed or unknown messages return `[]`; nothing throws.

- [ ] **Step 1: Write the fixture capture script and capture real messages**

First run `npm install zeromq@6` in the repo and confirm `node -e "require('zeromq')"` succeeds. `scripts/capture-eddn-fixtures.js` subscribes for up to 120 s and saves the first instance of each of: `commodity/3`, `journal/1` `Docked`, `FSDJump`, `Scan`, `navroute/1` (one with an `N` hop if seen, else any), `scanorganic/1`, `codexentry/1` to `tests/fixtures/eddn/<name>.json`, deleting `header.uploaderID` before writing and trimming `commodity/3` to its first 20 rows.

Run: `timeout 150 node scripts/capture-eddn-fixtures.js`
Expected: seven files written (a missing `N` hop falls back to an ordinary route, noted in the output), none containing `uploaderID` (`grep -r uploaderID tests/fixtures/eddn` prints nothing).

- [ ] **Step 2: Write the failing tests**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const {normalize} = require('../src/service/eddn-normalize')
const load = n => require(`./fixtures/eddn/${n}.json`)

test('commodity/3 becomes a market with normalized rows', () => {
  const [m] = normalize(load('commodity'))
  assert.equal(m.kind, 'market')
  assert.equal(typeof m.marketId, 'number')
  assert.ok(m.rows.every(r => typeof r.commodity === 'string' && (r.stock > 0 || r.demand > 0)))
})

test('Docked yields station, system and dock event, and never the uploader', () => {
  const out = normalize(load('docked'))
  assert.deepEqual(out.map(r => r.kind).sort(), ['event', 'station', 'system'])
  assert.ok(!JSON.stringify(out).includes('uploaderID'))
  const st = out.find(r => r.kind === 'station')
  assert.ok(st.pads && 'Large' in st.pads)
})

test('navroute yields one lane per hop pair and a system per hop', () => {
  const msg = load('navroute'), hops = msg.message.Route.length
  const out = normalize(msg)
  assert.equal(out.filter(r => r.kind === 'lane').length, hops - 1)
  assert.equal(out.filter(r => r.kind === 'system').length, hops)
})

test('jump and scan become positioned events; garbage returns []', () => {
  assert.equal(normalize(load('fsdjump')).find(r => r.kind === 'event').type, 'jump')
  assert.equal(normalize(load('scan')).find(r => r.kind === 'event').type, 'scan')
  assert.deepEqual(normalize({}), [])
  assert.deepEqual(normalize({$schemaRef: 'https://eddn.edcd.io/schemas/commodity/3', message: {commodities: 'x'}}), [])
})

test('a neutron start hop marks the lane neutron', () => {
  const msg = structuredClone(load('navroute'))
  msg.message.Route[0].StarClass = 'N'
  assert.equal(normalize(msg).find(r => r.kind === 'lane').neutron, true)
})
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/eddn-normalize.test.js`
Expected: FAIL with `Cannot find module '../src/service/eddn-normalize'`

- [ ] **Step 4: Implement `eddn-normalize.js`**

Schema name is the part of `$schemaRef` after `/schemas/`. Validate every position with the same `validPosition` rule as `edsm-neighborhood.js`. `at` is `Date.parse(message.timestamp)` falling back to `Date.parse(header.gatewayTimestamp)`.

- [ ] **Step 5: Run to verify pass, then commit**

Run: `node --test tests/eddn-normalize.test.js`
Expected: PASS (5 tests)

```bash
git add package.json package-lock.json src/service/eddn-normalize.js scripts/capture-eddn-fixtures.js tests/eddn-normalize.test.js tests/fixtures/eddn
git commit -m "Add EDDN normalizer with real anonymized fixtures"
```

---

### Task 3: Best trades across all commodities

**Files:**
- Modify: `src/service/trade-corridors.js` (export the ordering already used on line 31-35)
- Create: `src/service/galaxy-trades.js`
- Test: `tests/galaxy-trades.test.js`

**Interfaces:**
- Consumes: `store.offersFor`, `store.commoditiesNear` (Task 1); `rankTradeCorridors` and new `pairOrder(rank)` from `trade-corridors.js`.
- Produces: `bestTrades(store, {center, radiusLy, cargo, pad, maxAgeDays = 7, fill = 0, rank = 'gross', limit = 30, includeCarriers = false}) -> {pairs: [pair & {commodity}], commodities, candidatePairs, checkedAt}`.

- [ ] **Step 1: Export `pairOrder` from `trade-corridors.js`**

Move the comparator construction (lines 31-35) into `function pairOrder(rank)` returning `(a, b) => metric(a, b) || b.gross - a.gross || a.betweenLy - b.betweenLy`, use it inside `rankTradeCorridors`, and export it. No behavior change.

Run: `node --test tests/trade-corridors.test.js`
Expected: PASS (unchanged count)

- [ ] **Step 2: Write the failing test**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {openStore} = require('../src/service/galaxy-store')
const {bestTrades} = require('../src/service/galaxy-trades')
const T = Date.parse('2026-12-13T00:00:00Z'), iso = new Date(T).toISOString()

test('ranks trades across commodities and tags each pair with its commodity', () => {
  const s = openStore({dir: fs.mkdtempSync(path.join(os.tmpdir(), 'gt-')), now: () => T})
  s.upsertSystem({systemAddress: 1, name: 'Alpha', position: [0, 0, 0]})
  s.upsertSystem({systemAddress: 2, name: 'Beta', position: [10, 0, 0]})
  s.upsertStation({marketId: 1, systemAddress: 1, stationType: 'Coriolis'})
  s.upsertStation({marketId: 2, systemAddress: 2, stationType: 'Coriolis'})
  s.upsertMarket({marketId: 1, systemName: 'Alpha', stationName: 'A', stationType: 'Coriolis', updatedAt: iso, rows: [
    {commodity: 'gold', buyPrice: 9000, sellPrice: 0, stock: 500, demand: 0},
    {commodity: 'tea', buyPrice: 100, sellPrice: 0, stock: 500, demand: 0}]})
  s.upsertMarket({marketId: 2, systemName: 'Beta', stationName: 'B', stationType: 'Coriolis', updatedAt: iso, rows: [
    {commodity: 'gold', buyPrice: 0, sellPrice: 9600, stock: 0, demand: 500},
    {commodity: 'tea', buyPrice: 0, sellPrice: 300, stock: 0, demand: 500}]})
  const r = bestTrades(s, {center: [0, 0, 0], radiusLy: 50, cargo: 100, pad: 2})
  assert.deepEqual(r.pairs.map(p => [p.commodity, p.gross]), [['gold', 60000], ['tea', 20000]])
  assert.equal(r.pairs[0].seller.station, 'A')
  assert.equal(r.pairs[0].buyer.station, 'B')
})
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/galaxy-trades.test.js`
Expected: FAIL with `Cannot find module '../src/service/galaxy-trades'`

- [ ] **Step 4: Implement `bestTrades`**

For each commodity from `commoditiesNear`, call `offersFor` for both sides, then `rankTradeCorridors(imports, exports, cargo, pad, rank, fill)`, tag pairs with the commodity, merge, sort with `pairOrder(rank)`, slice to `limit`. Validation errors from `rankTradeCorridors` propagate with their `status`.

- [ ] **Step 5: Run to verify pass, run full suite, commit**

Run: `node --test tests/*.test.js`
Expected: all pass

```bash
git add src/service/trade-corridors.js src/service/galaxy-trades.js tests/galaxy-trades.test.js
git commit -m "Rank best trades across every commodity from the local price book"
```

---

### Task 4: Live event feed

**Files:**
- Create: `src/service/galaxy-live.js`
- Test: `tests/galaxy-live.test.js`

**Interfaces:**
- Produces: `createLiveFeed({capacity = 5000, windowMs = 600000, now = () => Date.now()}) -> {push(event), since(cursor = 0, limit = 500) -> {cursor, events: [{id, type, position, at}]}}`. Ids increase by 1; events older than `windowMs` are dropped on push and on read; the returned cursor is the last id returned (or the input cursor when none).

- [ ] **Step 1: Write the failing test**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const {createLiveFeed} = require('../src/service/galaxy-live')

test('cursor reads are incremental, bounded and age out', () => {
  let t = 1000000
  const f = createLiveFeed({capacity: 3, windowMs: 60000, now: () => t})
  for (let i = 0; i < 4; i++) f.push({type: 'jump', position: [i, 0, 0], at: t})
  const a = f.since(0, 10)
  assert.deepEqual(a.events.map(e => e.position[0]), [1, 2, 3])
  assert.deepEqual(f.since(a.cursor).events, [])
  f.push({type: 'scan', position: [9, 9, 9], at: t})
  assert.equal(f.since(a.cursor).events.length, 1)
  assert.equal(f.since(0, 2).events.length, 2)
  t += 60001
  assert.deepEqual(f.since(0).events, [])
})
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/galaxy-live.test.js`
Expected: FAIL with `Cannot find module '../src/service/galaxy-live'`

- [ ] **Step 3: Implement, run to verify pass, commit**

Run: `node --test tests/galaxy-live.test.js`
Expected: PASS

```bash
git add src/service/galaxy-live.js tests/galaxy-live.test.js
git commit -m "Add bounded live event ring with cursor reads"
```

---

### Task 5: Seed library (streaming parsers, density grid, PNG)

**Files:**
- Create: `src/service/galaxy-seed-lib.js`
- Test: `tests/galaxy-seed-lib.test.js`

**Interfaces:**
- Produces:
  - `async function* readLines(readable)` (handles chunk boundaries)
  - `parseSystemLine(line) -> {id64, name, position} | null` (EDSM `systemsWithCoordinates` record line, tolerant of the leading `[`, trailing `]` and trailing commas)
  - `parseStationLine(line, cutoffMs) -> {marketId, systemId64, systemName, stationName, type, economy, secondEconomy, arrivalLs, updatedAt, rows} | null` (null when no market or market time before `cutoffMs`; `updatedAt` parsed from `updateTime.market` as UTC; rows from `commodities` with `id` as `commodity`, dropping rows with stock and demand ≤ 0)
  - `createDensityGrid({minX, maxX, minZ, maxZ, width, height}) -> {add(x, z), count, toGray8() -> Uint8Array}` (log-scaled: `0` empty, `1..255` by `log1p(n)/log1p(max)`)
  - `encodePngGray8(width, height, bytes) -> Buffer` (8-bit grayscale, filter 0 per row, `zlib.deflateSync`, CRCs from `zlib.crc32`)
  - `tile(bytes, width, height, size) -> [{tx, ty, width, height, bytes}]`
  - `GRIDS = {galaxy: {minX: -50000, maxX: 50000, minZ: -24100, maxZ: 75900, width: 2048, height: 2048}, bubble: {minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000, width: 2048, height: 2048}}`

- [ ] **Step 1: Write the failing tests**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const zlib = require('node:zlib'), {Readable} = require('node:stream')
const L = require('../src/service/galaxy-seed-lib')

test('readLines survives chunk boundaries inside gzip streams', async () => {
  const text = '[\n{"id64":1,"name":"A","coords":{"x":1,"y":2,"z":3}},\n{"id64":2,"name":"B","coords":{"x":4,"y":5,"z":6}}\n]\n'
  const gz = zlib.gzipSync(text), parts = [gz.subarray(0, 7), gz.subarray(7, 19), gz.subarray(19)]
  const out = []
  for await (const line of L.readLines(Readable.from(parts).pipe(zlib.createGunzip()))) { const s = L.parseSystemLine(line); if (s) out.push(s) }
  assert.deepEqual(out, [{id64: 1, name: 'A', position: [1, 2, 3]}, {id64: 2, name: 'B', position: [4, 5, 6]}])
})

test('station lines keep fresh markets only, with positive rows', () => {
  const line = JSON.stringify({marketId: 7, systemId64: 9, systemName: 'S', name: 'P', type: 'Outpost', economy: 'Industrial', distanceToArrival: 12, updateTime: {market: '2026-12-10 08:00:00'}, commodities: [{id: 'gold', buyPrice: 9000, sellPrice: 8800, stock: 5, demand: 0}, {id: 'tea', buyPrice: 0, sellPrice: 0, stock: 0, demand: 0}]}) + ','
  const s = L.parseStationLine(line, Date.parse('2026-12-01T00:00:00Z'))
  assert.equal(s.updatedAt, '2026-12-10T08:00:00.000Z')
  assert.deepEqual(s.rows.map(r => r.commodity), ['gold'])
  assert.equal(L.parseStationLine(line, Date.parse('2026-12-11T00:00:00Z')), null)
})

test('density grid bins and encodes a valid grayscale PNG', () => {
  const g = L.createDensityGrid({minX: 0, maxX: 4, minZ: 0, maxZ: 4, width: 4, height: 4})
  g.add(0.5, 0.5); g.add(0.5, 0.5); g.add(3.5, 3.5); g.add(99, 99)
  const px = g.toGray8()
  assert.equal(g.count, 3)
  assert.equal(px.filter(v => v > 0).length, 2)
  const png = L.encodePngGray8(4, 4, px)
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  assert.equal(png.readUInt32BE(16), 4)
  assert.equal(png.readUInt32BE(20), 4)
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8)
  assert.equal(zlib.inflateSync(idat).length, 4 * (4 + 1))
})
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/galaxy-seed-lib.test.js`
Expected: FAIL with `Cannot find module '../src/service/galaxy-seed-lib'`

- [ ] **Step 3: Implement, run to verify pass, commit**

Image row 0 is the far edge (`maxZ`), so north is up in the top-down view; record this in the tile metadata as `{bounds, flipZ: true}`.

Run: `node --test tests/galaxy-seed-lib.test.js`
Expected: PASS (3 tests)

```bash
git add src/service/galaxy-seed-lib.js tests/galaxy-seed-lib.test.js
git commit -m "Add streaming dump parsers, density grid and PNG encoder"
```

---

### Task 6: Seed script and the real seed run

**Files:**
- Create: `scripts/galaxy-seed.js`

**Interfaces:**
- Consumes: Tasks 1 and 5.
- Produces: in the cache folder, populated `galaxy.sqlite` and `density/<grid>-<tx>-<ty>.png` plus `density/meta.json` (`{grids: {galaxy: {bounds, width, height, tile, flipZ}, bubble: {...}}, systems, generatedAt, dumpDates}`); meta keys `seed.stationsAt`, `seed.systemsAt`.

- [ ] **Step 1: Implement `scripts/galaxy-seed.js`**

Usage: `node scripts/galaxy-seed.js [--stations-only|--systems-only] [--max-age-days 90]`. Pass 1 streams `https://www.edsm.net/dump/stations.json.gz` (fetch → `Readable.fromWeb` → `createGunzip` → `readLines`), upserting stations and markets (newest wins) in transactions of 2,000 and collecting needed `systemId64` values. Pass 2 streams `https://www.edsm.net/dump/systemsWithCoordinates.json.gz` into both density grids and upserts systems whose `id64` is needed. Tiles of 512 × 512 are written to `density/` via temp file and rename after the pass. Progress (MB read, records, elapsed) prints every 15 s. The `Last-Modified` headers are stored as dump dates. Nothing else is written. Exit non-zero on any stream error without touching existing density tiles.

- [ ] **Step 2: Dry run on a cut-off stream**

Run: `GALAXY_CACHE_DIR=/private/tmp/claude-501/s/738924945486/scratchpad/seedtest timeout 120 node scripts/galaxy-seed.js --stations-only --max-age-days 90` and interrupt after the first progress line.
Expected: progress lines with growing counts; `du -sh` of the scratch cache stays in the tens of MB; no file larger than the database appears.

- [ ] **Step 3: Real run with a disk watch**

In the background, sample `du -sk` of the cache folder and `df -k` free space every 30 s into `/private/tmp/claude-501/s/738924945486/scratchpad/seed-disk.log`. Then run: `node scripts/galaxy-seed.js` (about 6.7 GB transferred; may take a long time on slow links; run in the background and wait for its exit).
Expected: exit 0; final cache folder well under 2 GB; the disk log never shows the cache folder above 2 GB or free space dropping by more than the cache folder's own growth; `density/meta.json` lists both grids; each PNG tile < 1.1 MB (so its base64 stays under the gateway's 1.5 MB working limit).

- [ ] **Step 4: Spot-check the data**

Run a short `node -e` against the store: `status()`, `offersFor({commodity: 'gold', side: 'imports', center: [0,0,0], radiusLy: 100, maxAgeDays: 90}).length`, and a station near Sol with coordinates.
Expected: tens of thousands of markets or more; gold buyers near Sol present with coordinates; numbers recorded in the commit message.

- [ ] **Step 5: Commit**

```bash
git add scripts/galaxy-seed.js
git commit -m "Add streamed EDSM seed for price book, station index and density tiles"
```

---

### Task 7: EDDN listener, service endpoints and iPad routes

**Files:**
- Create: `src/service/eddn-listener.js`
- Test: `tests/eddn-listener.test.js`
- Modify: `src/service/main.js`
- Modify: `src/service/ipad-gateway.js`

**Interfaces:**
- Consumes: Tasks 1, 2, 3, 4; `require('./edsm').createLookup()` (a new instance, for backfill only).
- Produces:
  - `startEddnListener({store, live, normalize, connect, now = () => Date.now(), silenceMs = 120000, paused = false}) -> {pause(), resume(), status() -> {connected, paused, lastMessageAt, perMinute, received}, stop()}`. `connect()` returns an async iterable of raw zlib buffers plus `close()`; the default uses `zeromq` `Subscriber` on `tcp://eddn.edcd.io:9500`. Records route to `store.upsertMarket/upsertStation/upsertSystem/addLane/addHeat` and `live.push` (events only). While paused, messages are drained and dropped. A silence of `silenceMs` closes and reconnects.
  - Endpoints in `main.js` (all `Cache-Control: no-store`, JSON, errors as `{error}` with status):
    - `GET /cockpit/galaxy-status` → listener status + `store.status()` + seed meta
    - `GET /cockpit/galaxy-density?grid=galaxy|bubble&tile=tx,ty` → `{grid, tx, ty, bounds, width, height, flipZ, png: 'data:image/png;base64,…'}`; `GET /cockpit/galaxy-density` alone → `meta.json`
    - `GET /cockpit/galaxy-live?since=N` → `live.since(N, 500)`
    - `GET /cockpit/galaxy-layers?x&y&z&radius` → `{lanes, heat, stations}` (radius clamped 10 to 25,000; lanes ≤ 2,000, heat cells ≤ 3,000 with `cellLy` grown so the count fits, stations ≤ 2,000)
    - `GET /cockpit/galaxy-trades?x&y&z&radius&cargo&pad&days&fill&rank&carriers` → `bestTrades(...)` (radius clamped 10 to 500)
    - `POST /cockpit/galaxy-feed` body `{paused: boolean}` → persists `store.setMeta('feed.paused', …)`, returns status
  - A backfill loop every 10 s resolves one `store.unresolvedSystemNames(1)` name through the backfill EDSM instance and `upsertSystem`s it.
  - `store.prune()` hourly. `SIGTERM`/`SIGINT` handler stops the listener, closes the store, then exits.

- [ ] **Step 1: Confirm `zeromq` (installed in Task 2) still loads**

Run: `node -e "require('zeromq'); console.log('ok')"`
Expected: `ok`

- [ ] **Step 2: Write the failing listener test**

```js
const test = require('node:test'), assert = require('node:assert/strict')
const zlib = require('node:zlib')
const {startEddnListener} = require('../src/service/eddn-listener')
const {normalize} = require('../src/service/eddn-normalize')
const {createLiveFeed} = require('../src/service/galaxy-live')

function fakeConnect(messages) {
  return () => { let closed = false; return {close() { closed = true }, async *[Symbol.asyncIterator]() { for (const m of messages) { if (closed) return; yield zlib.deflateSync(JSON.stringify(m)) } await new Promise(r => setTimeout(r, 5)) }} }
}

test('routes records to store and live feed, drops while paused', async () => {
  const calls = []
  const store = new Proxy({}, {get: (_, k) => (...a) => calls.push(k)})
  const live = createLiveFeed({})
  const msgs = [require('./fixtures/eddn/fsdjump.json'), require('./fixtures/eddn/commodity.json')]
  const l = startEddnListener({store, live, normalize, connect: fakeConnect(msgs)})
  await new Promise(r => setTimeout(r, 30))
  assert.ok(calls.includes('upsertSystem') && calls.includes('upsertMarket'))
  assert.equal(live.since(0).events.length, 1)
  assert.equal(l.status().received, 2)
  l.stop()
  calls.length = 0
  const p = startEddnListener({store, live: createLiveFeed({}), normalize, connect: fakeConnect(msgs), paused: true})
  await new Promise(r => setTimeout(r, 30))
  assert.deepEqual(calls, [])
  p.stop()
})
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/eddn-listener.test.js`
Expected: FAIL with `Cannot find module '../src/service/eddn-listener'`

- [ ] **Step 4: Implement `eddn-listener.js`, run to verify pass**

Inflate with `zlib.inflateSync`; ignore messages that fail to inflate or parse. `perMinute` is a rolling 60 s count.

Run: `node --test tests/eddn-listener.test.js`
Expected: PASS

- [ ] **Step 5: Wire `main.js`**

Open the store with `resolveCacheDir()`, start the listener with `paused: store.getMeta('feed.paused') === true`, add the handlers above (mirroring `neighborhoodHandler`'s structure), register them in the `connect()` chain before `marketHandler`, add the backfill loop, hourly prune and signal handler. Read POST bodies with a 1 KB cap.

- [ ] **Step 6: Add gateway routes**

Add `/api/galaxy-status`, `/api/galaxy-density`, `/api/galaxy-live`, `/api/galaxy-layers`, `/api/galaxy-trades` to `routes`, with explicit query rebuilding (only the listed parameters), URL-length allowance 500, timeouts 3000 ms (status, live, density) and 13000 ms (layers, trades). Do not forward `galaxy-feed`.

- [ ] **Step 7: Restart and verify live**

Restart the service (Global Constraints). Then:
- `curl -s localhost:3300/cockpit/galaxy-status` → `connected: true`, `perMinute` > 100 within two minutes
- `curl -s 'localhost:3300/cockpit/galaxy-live?since=0' | head -c 400` → events with positions
- `curl -s 'localhost:3300/cockpit/galaxy-trades?x=0&y=0&z=0&radius=60&cargo=100&pad=2&days=7&fill=0&rank=gross'` → pairs with `commodity` fields
- `curl -s 'localhost:3300/cockpit/galaxy-density?grid=galaxy&tile=1,1' | wc -c` → under 1,500,000
- `curl -s -X POST -d '{"paused":true}' localhost:3300/cockpit/galaxy-feed`, wait 10 s, status `paused: true` and `received` frozen; resume and confirm it moves again
- `grep -c "Error" /tmp/elite-cockpit-service.log` unchanged from before the restart

- [ ] **Step 8: Run full suite and commit**

Run: `node --test tests/*.test.js`
Expected: all pass

```bash
git add src/service/eddn-listener.js tests/eddn-listener.test.js src/service/main.js src/service/ipad-gateway.js
git commit -m "Run the EDDN listener in the service and expose galaxy endpoints"
```

---

### Task 8: Map bands, orthographic blend and density rendering

**Files:**
- Modify: `src/client/public/atlas.js`

**Interfaces:**
- Produces: `bandWeights() -> {local, regional, galaxy}` (each 0 to 1, summing to 1, smoothstep crossfades centered on `view.s` = 0.3 and 0.003), `galaxyCenter` (`[x,y,z]` or `null`, set by Task 10), `viewCenter3()` (absolute center of the current view), `viewRadiusLy()`.
- `screen()` multiplies its perspective factor toward 1 by `1 - bandWeights().local` (only in `plane === '3d'`).

- [ ] **Step 1: Bands and orthographic blend**

Add the helpers; change only the perspective expression in `screen()` to `1 + (clamped - 1) * bandWeights().local`.

- [ ] **Step 2: Density rendering**

On load, fetch `galaxy-density` metadata, then tiles lazily (galaxy grid when `galaxy > 0`, bubble grid when `regional > 0` and the view overlaps its bounds), colorize each into an offscreen canvas once (existing palette: transparent at 0 rising through the atlas's cyan to near-white), cache them, and draw them in `draw()` right after the existing background pass with `ctx.setTransform` from the projected origin, +x and +z unit vectors (orthographic when the local weight is 0), at opacity by band weight. Hide density when `plane` is `xy` or `yz`.

- [ ] **Step 3: Deploy and verify live**

Run: `npm run build:client`, reload `http://localhost:3300/atlas.html`.
Expected (screenshot each): opening view identical to before; zooming out crossfades into the bubble density then the whole-galaxy density; the ship marker sits on the density at its real position; rotating the 3D view tilts the density with the markers aligned; zooming back in restores the original view. Console has no errors.

- [ ] **Step 4: Commit**

```bash
git add src/client/public/atlas.js
git commit -m "Add galaxy bands, orthographic blend and charted-space density to the atlas"
```

---

### Task 9: Live tracer overlay

**Files:**
- Modify: `src/client/public/atlas.html` (a second `<canvas id="live">` stacked over `#map`, `pointer-events: none`)
- Modify: `src/client/public/atlas.css`
- Modify: `src/client/public/atlas.js`

**Interfaces:**
- Consumes: `remotePath('galaxy-live')`, `screen()`, band weights.

- [ ] **Step 1: Poll and animate**

Poll every 2 s with the last cursor. Each event becomes a tracer that blooms and fades over 3 s, starting at its own timestamp offset within the batch; jumps, docks, scans and organic/codex get distinct colors from the existing palette. The overlay matches the map canvas's size and device pixel ratio, animates with `requestAnimationFrame` only while tracers are alive, caps at 30 fps, clears and stops when `document.hidden`, and under `prefers-reduced-motion` draws still dots refreshed per poll. A `layerLive` checkbox (next to the existing layer checkboxes) turns it off and stops polling.

- [ ] **Step 2: Deploy and verify live**

Run: `npm run build:client`, reload.
Expected: tracers appear within seconds at galaxy scale; with the layer off, `read_network_requests` shows no further `galaxy-live` calls; in a hidden tab, no animation frames run (check with `javascript_tool` counting frames); reduced motion shows still dots.

- [ ] **Step 3: Commit**

```bash
git add src/client/public/atlas.html src/client/public/atlas.css src/client/public/atlas.js
git commit -m "Add live EDDN tracer overlay with a bounded animation budget"
```

---

### Task 10: Layers, best trades, center-on, feed status, landmarks

**Files:**
- Modify: `src/client/public/atlas.html`, `src/client/public/atlas.css`, `src/client/public/atlas.js`

**Interfaces:**
- Consumes: `galaxy-layers`, `galaxy-trades`, `galaxy-status`, `galaxy-feed`, the existing `/cockpit/edsm` lookup flow of `locateSystem()`, `copySystemName()`, the corridor card markup.
- Produces: `galaxyCenter` set and cleared.

- [ ] **Step 1: Layers**

Debounced 1 s after the view settles in the regional band (and every 60 s while it stays), fetch `galaxy-layers` around `galaxyCenter || data.position` (or `viewCenter3()` when panned away) with `viewRadiusLy()`. Draw lanes as glowing lines weighted by `weight` (neutron lanes in a distinct color), heat as soft cells, stations as small marks colored by market age, or by economy when a "Color stations by economy" toggle is on. Checkboxes `layerLanes`, `layerHeat`, `layerStations` alongside the existing ones.

- [ ] **Step 2: Best trades panel and arcs**

A new `<details>` "Best trades near here" after "Plot market reports", with cargo, pad, market age (1, 3, 7, 30, 90), cargo coverage and lens selects mirroring the corridor inputs, and a "Find best trades" button. Results render as the existing corridor cards plus the commodity name; selecting one highlights its arc. Arcs for the top results draw seller → buyer with width by gross and a freshness fade. The existing per-commodity tools are untouched.

- [ ] **Step 3: Center on, feed status, landmarks**

A `<details>` "Center on a system" after "Scout a destination", reusing `locateSystem()`'s lookup and error phrasing, setting `galaxyCenter`, with "Back to my ship". A status line (feed connected or not, messages per minute, markets known, seed date) from `galaxy-status` every 30 s, with a Pause/Resume button only when not on the touch surface. Landmarks Sol, Colonia, Sagittarius A* and the Bubble drawn at galaxy scale; before writing their coordinates into the file, look each up through `/cockpit/edsm?name=` and use the returned coordinates.

- [ ] **Step 4: Deploy and verify live, including the gateway**

Run: `npm run build:client`, restart the service, reload.
Expected: regional view shows lanes, heat and stations; "Find best trades" near Sol returns cross-commodity cards whose arcs line up with stations; centering on "Sol" moves the regional layers and leaves route/history/nearby/market modes on the ship; Pause stops `received` growing and the line says paused; landmarks sit on the density's matching features. Then exercise each new `/api/galaxy-*` route through the gateway's `serve()` logic with a local test request (start the gateway on 127.0.0.1 with a test token, pair with `/pair/<token>`, request each route) and confirm 200 responses under 2 MB.

- [ ] **Step 5: Final checks and commit**

Run: `node --test tests/*.test.js` (all pass) and `du -sh "$HOME/Library/Application Support/Elite Cockpit/cache/galaxy"` (well under 2 GB).

```bash
git add src/client/public/atlas.html src/client/public/atlas.css src/client/public/atlas.js
git commit -m "Add galaxy layers, best trades, center-on and feed status to the atlas"
```

Update the Agent Log entry to Done with what changed, the verification state and the seed numbers.
