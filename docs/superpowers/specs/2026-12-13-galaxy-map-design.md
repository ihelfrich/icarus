# Living Galaxy Map: Design

**Status:** Rework of the first galaxy-map design (same date), which built a
tiled cache of EDSM star positions. Measurement showed that approach was slow
and carried no information about trade, traffic or exploration; this design
replaces it.

## Intent

Dr. Helfrich wants a map that does what Elite's own galaxy map cannot: show
where profit flows, where commanders travel, where exploration is happening,
and where neutron lanes run, all live, beautiful at every scale, and centered
on his ship or on any system he chooses. He asked for it to scale to the whole
galaxy, or at least a 2000 ly bubble. The map extends the existing Stellar
Atlas page (`atlas.html` / `atlas.js`) rather than replacing it.

## Measured facts this design rests on (Dec 13 2026)

- **EDDN live feed** (`tcp://eddn.edcd.io:9500`, ZeroMQ, zlib-compressed
  JSON) carried about 12 messages a second. In a 30 s sample: 7 full market
  snapshots (1,963 price rows), 31 hyperspace jumps with coordinates, 151
  exploration scans, 80 distinct systems. In a 45 s sample: 30 plotted routes
  whose every hop has `StarSystem`, `SystemAddress`, `StarPos` and
  `StarClass` (2 of 89 hops were neutron stars). Bandwidth about 12.9 KB/s
  compressed, roughly 1.1 GB a day. Messages arrive compressed, so the whole
  stream must be received; there is no partial subscription.
- Every `journal/1` message carries `StarPos`. `Docked` carries `MarketID`,
  `StationType`, `DistFromStarLS`, `LandingPads {Small, Medium, Large}` and
  `SystemAddress`. `commodity/3` carries `marketId`, `systemName`,
  `stationName`, `stationType` and per-commodity `buyPrice`, `sellPrice`,
  `stock`, `demand`, but no coordinates. Headers carry an `uploaderID`.
- **EDSM nightly dumps** (sizes as of Dec 13 2026, gzipped):
  `systemsWithCoordinates` 3.72 GB, `stations` 3.02 GB, `systemsPopulated`
  545 MB, `systemsWithCoordinates7days` 5.5 MB. Both large dumps are one JSON
  record per line. Systems records hold `id64`, `name`, `coords`. Station
  records hold `marketId`, `systemId64`, `type`, `economy`, `secondEconomy`,
  `distanceToArrival`, `updateTime.market` and full `commodities` rows; they
  hold no coordinates, and many markets are years old.
- **EDSM sphere API** for one 100 ly sphere at Sol: 8,338 systems, 1.78 MB,
  10.6 s. This is why the tiled-cache design was dropped.
- **Node `zeromq` 6.8.0** installs from a prebuilt binary on this Mac (40 MB)
  and received 197 EDDN messages in 15 s.
- **iPad gateway** (`src/service/ipad-gateway.js`) is GET-only, whitelists
  routes, rebuilds each route's query string explicitly, buffers every
  response with a 2 MB cap and 3 to 20 s timeouts, and sets a CSP of
  `img-src 'self' data:`. It cannot carry a streaming connection.
- Disk: 160 GB free of 1.8 TB. The Elite Cockpit folder uses 370 MB.

## Goals

1. **Real galaxy, not decoration.** At galaxy scale, the backdrop is the
   actual density of charted systems, built from EDSM's full systems dump.
   A finer density image covers 2000 ly around Sol at a few ly per pixel.
2. **Profit corridors across every commodity.** A local price book, seeded
   from EDSM's stations dump and kept fresh by EDDN, answers "best trades
   near here" for all commodities at once, with no rate limit. Arcs on the
   map and a ranked list beside it.
3. **Traffic lanes and neutron lanes.** Plotted routes from EDDN accumulate
   into lanes weighted by use and decaying with age; hops starting at a
   neutron star are drawn as neutron lanes.
4. **Exploration activity.** Scans with coordinates accumulate into a heat
   layer of where exploring is happening now and recently.
5. **Live.** Jumps, dockings and scans appear on the map within seconds as
   brief tracers. The service reports whether the feed is connected and how
   fast messages arrive.
6. **Center anywhere.** Regional layers center on the ship by default or on
   any typed system.
7. **Economy view.** Stations colored by primary economy, so complementary
   economies (the reason trade routes exist) are visible.

## Non-goals (this plan)

- Multi-hop route chaining (the next feature, built on goal 2).
- A neutron route planner. Neutron lanes here show traffic; Spansh's plotter
  remains the planning tool.
- A native (Next.js) port of the map.
- Packaging the `zeromq` native module into the `nexe` standalone build. The
  service runs from source (`node src/service/main.js`), which is what this
  supports.

## Anti-goals

- **Never above 10 GB on disk at any moment** (Dr. Helfrich's hard cap). Raw
  dumps are never written to disk; they are streamed straight into compact
  summaries.
- No continuous full-scene repainting. The scanline effect was removed for
  exactly this cost; live animation must be bounded.
- No implied completeness. Market ages, feed status and data coverage are
  always visible; empty areas are labeled as unreported, not empty.
- No commander tracking. `uploaderID` is never stored or exposed; only
  aggregated positions, prices and lanes are kept.
- No widening of the iPad gateway's security model (no POST, no streaming,
  no unbounded responses).

## Approaches considered

- **A. Tiled EDSM star cache** (first design). Measured at about 10 s and
  1.8 MB per 100 ly tile, positions only. Rejected.
- **B. Live EDDN feed plus streamed dump seed (chosen).** Every layer asked
  for has a source, data starts full, and nothing is rate limited.
- **C. EDDN only, no dump seed.** Avoids a one-time 6.7 GB download, but the
  price book starts empty and fills unevenly over days, and there is no real
  galaxy backdrop. Rejected, because the first week would look broken.

## Design

### Storage and budget

All data lives in `~/Library/Application Support/Elite Cockpit/cache/galaxy/`,
overridable with `GALAXY_CACHE_DIR` (mirroring the existing `LOG_DIR`
override). The service enforces an internal ceiling of 2 GB on this folder,
well inside the 10 GB cap, pruning oldest market rows first, then the oldest
lane and heat history. Writes are atomic (temp file then rename). With the
40 MB `zeromq` module and no raw dumps ever on disk, peak usage stays far
below 10 GB, including during seeding.

Retention: market rows up to 90 days old; live events in a 10 minute
in-memory ring; exploration heat as hourly cells for 7 days; traffic lanes
with a 14 day half-life, pruned below a minimum weight.

### Seed job (one-time, rerunnable)

`node scripts/galaxy-seed.js` streams two dumps over HTTPS through gunzip and
a line parser, writing nothing raw to disk:

1. **Stations pass** (3.02 GB transfer): keep stations whose market updated
   within 90 days, with rows where stock or demand is positive; keep type,
   economy, second economy, arrival distance and market time; collect the set
   of `systemId64` values needed.
2. **Systems pass** (3.72 GB transfer): bin every system into a galaxy
   density grid (top-down x/z, about 50 ly per pixel over the whole galaxy)
   and a fine grid (about 2 ly per pixel over 2000 ly around Sol); record
   coordinates for the needed `systemId64` values.

Outputs: price-book seed, systems coordinate index, density images as PNG
tiles each small enough to pass the gateway's 2 MB limit after base64
encoding, and a metadata file (bounds, dump dates, counts). The job prints
progress, can be rerun to refresh, and writes outputs only after a pass
completes. It does not run automatically.

### EDDN listener (in the service process)

A `zeromq` subscriber decodes each message and hands it to pure normalizer
functions:

- `commodity/3` updates the price book by `marketId` (prices, stock, demand,
  time, station type).
- `journal/1 Docked` records station pads, type, arrival distance and system
  coordinates; `FSDJump`, `Location` and `CarrierJump` record system
  coordinates and emit live events; `Scan`, `FSSDiscoveryScan`, `SAASignalsFound`
  and `scanorganic/1`, `codexentry/1` feed exploration heat and live events.
- `navroute/1` hops become lane segments, flagged neutron when the start hop's
  `StarClass` is `N`.

Coordinates for markets come from the seeded index, then from EDDN's own
journal messages, then (rate limited, cached) from the existing single-system
EDSM lookup. Pad size comes from a `Docked` sighting, else from station type.
Fleet carriers (market IDs of 3,700,000,000 and above) are kept but excluded
from trade results by default because they move.

A watchdog recreates the socket if nothing arrives for two minutes (EDDN
restarts every Thursday at 07:06 UTC). Writes go straight to the SQLite
database; shutdown closes it cleanly. The feed can be paused from the desktop page; the
choice persists. Status (connected, messages per minute, last message time,
markets known, seed date) is always available.

### Trades engine

For a center, radius, cargo, pad, maximum market age, fill rule and ranking
lens, it builds per-commodity buyer and seller offer lists from the price
book in exactly the shape the existing `rankTradeCorridors` consumes, ranks
each commodity with it unchanged, merges, and returns the top results. Per
commodity it considers only the best-priced sellers and buyers (bounded) so a
request stays fast.

### Endpoints

All read-only GETs except the pause toggle, all under 1.5 MB, all added to
the iPad gateway with explicit query rebuilding (the toggle is not):

- `/cockpit/galaxy-status`: feed and data status.
- `/cockpit/galaxy-density?level=&tile=`: one PNG tile as a data URL plus
  bounds.
- `/cockpit/galaxy-live?since=`: events after a cursor (bounded count) plus
  the new cursor.
- `/cockpit/galaxy-layers?x=&y=&z=&radius=`: lanes, heat cells and station
  points inside the view (bounded, coarsened when the view is wide).
- `/cockpit/galaxy-trades?x=&y=&z=&radius=&cargo=&pad=&days=&fill=&rank=`:
  best trades across all commodities.
- `POST /cockpit/galaxy-feed` (desktop only): pause or resume the feed.

### Map (client, `atlas.js`)

**Bands by camera scale** (`view.s`, px/ly), using the existing camera, with
perspective blending to orthographic outside the local band (see "Resolved
after builder check"): *galaxy* (whole-galaxy density, live tracers,
landmarks, ship and chosen-center markers), *regional* (fine density where
available, lanes, heat, stations, trade arcs, tracers), *local* (today's
atlas unchanged, with tracers and trade arcs as optional overlays). Bands
crossfade.

**Density rendering.** Tiles are colorized once into offscreen canvases in
the atlas's existing palette and drawn with an affine transform of the
galactic plane through the current rotation, which is exact for the
top-down view and a faithful tilt otherwise. In edge-on planes the density
is hidden.

**Performance.** A second canvas sits over the map for live tracers only.
The main canvas redraws on view or data change, as today. The tracer canvas
animates only while tracers are fading, at no more than 30 frames a second,
stops when the tab is hidden, and shows still markers instead of animation
under reduced motion.

**Live data** arrives by polling `galaxy-live` every 2 s (which works through
the gateway). Events animate at their own timestamps, so the effect is
continuous even though delivery is batched.

**Controls**, matching the existing panels and layer checkboxes: layers for
density, live, lanes, exploration, stations (colored by market age or by
economy), trades; a "Best trades near here" list (cards like the existing
corridor cards, with copy buttons); a "Center on" system field with "Back to
my ship"; a feed status line with the pause switch on the desktop. The
existing per-commodity market and corridor tools stay as they are.

**Landmarks** (Sol, Colonia, Sagittarius A*, the Bubble) are labeled at
galaxy scale using coordinates checked against EDSM at build time.

## Decisions made without asking (check these)

- The seed uses both large dumps (about 6.7 GB transferred once, nothing
  stored). Without the stations dump the price book would start empty.
- Market rows older than 90 days are dropped; the trade list defaults to
  markets reported within 7 days, with options for 1, 3, 7, 30 and 90.
- Internal disk ceiling of 2 GB, far below the 10 GB cap.
- Fleet carriers are excluded from trade results by default.
- The live feed runs whenever the service runs, with a persisted pause
  switch on the desktop page.
- The fine density image covers 2000 ly around Sol. Elsewhere the regional
  backdrop is the coarse galaxy image (about 50 ly per pixel), while EDDN
  layers work everywhere.

## Resolved after builder check

A fresh reviewer read this design against the code. One claim was wrong; the
rest were questions with clear engineering answers, settled here.

- **Projection (correction).** The design said the camera's projection would
  not change. That cannot hold: in the default 3D view, `screen()` scales each
  point by `1/(1+z/view.depth)` clamped to 0.65 to 1.5, and `view.depth` is set
  by `fit()` from the spread of nearby points (at least 80 ly) and never
  changes on zoom. At regional and galaxy scale nearly every point saturates
  the clamp, so lanes, stations and density would not line up. Decision: the
  perspective factor blends to 1 (orthographic) as the view leaves the local
  band, using the same crossfade as the bands. Rotation and tilt still work;
  under orthographic projection the density image's affine transform is exact.
  The local band keeps today's perspective.
- **Storage engine.** Node 24's built-in `node:sqlite` (SQLite 3.53.4 on this
  Mac, no flag, no new dependency) holds the price book, station and system
  index, lanes, heat and metadata in one database file under the cache
  folder. Writes are immediate upserts in WAL mode; pruning is a delete by
  time. "Snapshot every few minutes" is no longer needed; shutdown closes the
  database cleanly.
- **Seed versus live data.** The seed may run while the service runs (WAL with
  a busy timeout). Newest wins per market: a seeded market replaces stored
  rows only when its market time is newer. Density tiles and metadata are
  written atomically after each pass.
- **Live events and privacy.** Every EDDN message is already public to anyone
  who subscribes. The map stores no identifiers, never links one event to
  another, and shows events as system-level points that fade; it does not
  draw per-commander paths. The anti-goal means no identifiers and no linked
  movement.
- **Old plan.** The tiled-cache plan file is replaced.
- **Builder notes adopted:** coordinate backfill uses its own EDSM lookup
  instance so it never blocks the user's own lookups; client files are
  deployed with `npm run build:client`, because the service serves
  `build/client`; `main.js` gets a SIGTERM/SIGINT handler that stops the
  listener and closes the database; new gateway routes get explicit URL-length
  and timeout exceptions.

## Left to the builder

Exact band thresholds and crossfade curve; tile sizes and resolutions within
the gateway limit; colors within the existing palette; snapshot cadence;
per-commodity offer bounds in the trades engine; lane cell size.
