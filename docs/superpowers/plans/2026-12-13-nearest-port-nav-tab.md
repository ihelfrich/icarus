# Nearest Port Nav Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface the existing, tested `nearest-port.js` lookup (nearest station offering a chosen service, at a chosen minimum pad size) as a new "Port" tab on the native "05 NAVIGATION" page, so it's usable while actually flying instead of buried behind the bespoke REST-only `/cockpit/nearest-port` endpoint.

**Architecture:** Same pattern already proven by the Nearby tab (commit `e662632`): a new WebSocket event handler in `src/service/lib/events.js` wraps the existing `createLookup()` from `src/service/nearest-port.js` (no changes to that file — it's already correct and tested), a new Next.js page under `src/client/pages/nav/`, and a new panel component under `src/client/components/panels/nav/`, registered as a 5th nav tab in `navigation-items.js`.

**Tech Stack:** Next.js (pages router), existing `lib/socket.js` WebSocket client (`useSocket`, `sendEvent`), existing `lib/animate-table-effect`, existing holographic theme (`hologram-overlay.css` — no new CSS needed, existing `.layout__full-width`/button/table rules already apply).

**Spec:** This plan's own Architecture/Interfaces sections (no separate spec doc — scope was fixed in conversation: port the existing `nearest-port.js` engine to a native tab, nothing new in the lookup logic itself).

## Global Constraints

- Do not modify `src/service/nearest-port.js` — its lookup, validation, and caching are already correct and covered by `tests/nearest-port.test.js`.
- Do not touch `body::before`/`body::after` or add any new always-on full-viewport animation in CSS (per the earlier starfield black-screen bug and the scanline-removal decision this session) — this task needs no new CSS at all.
- Follow the exact file/path conventions the Nearby tab established (`src/client/pages/nav/<name>.js`, `src/client/components/panels/nav/navigation-<name>-panel.js`).
- Every change must be verified live against the actual running game service on port 3300 before commit (per this session's standing practice), not just by the existing unit tests.

## Review Focus

- **No recorded current system** (just launched, no journal position yet): the handler must return a typed error, not throw/hang the socket (the WebSocket dispatcher swallows thrown errors silently — this exact failure mode hit the Nearby tab earlier this session).
- **Upstream port-source failure or timeout** (`nearest-port.js` throws `{status:502}` or `{status:429}` on cooldown): the handler must catch and return a typed error, never let it propagate as an uncaught throw inside the socket handler.
- **User picks a service/pad combination with zero results** (e.g. `black-market` with `pad:3` in a backwater system): the panel must render an explicit empty state, not a blank table.
- **Rapid tab-switch / repeated service changes** (user taps between services or pad sizes quickly): must not spawn overlapping in-flight requests that race and show stale data — `nearest-port.js`'s own 3s cooldown/pending-dedup already handles this server-side; the client just needs to show a loading state and not double-fire while a request is in flight.
- **Click-through to a result system**: must go directly to `/system-atlas.html?system=NAME` (a plain `<a>`, not `next/link`/`/nav/map`) — `/nav/map` is server-redirected and drops query params, which is the exact bug fixed when building the Nearby tab.

---

### Task 1: Nearest Port native nav tab

**Files:**
- Modify: `src/service/lib/events.js` (add `eventHandlers.getNearestPort` handler, in the same "Extend game logic related event handlers" section as `getNearbySystems`)
- Modify: `src/client/lib/navigation-items.js:NavPanelNavItems` (add a 6th entry after `Nearby`)
- Create: `src/client/pages/nav/port.js`
- Create: `src/client/components/panels/nav/navigation-nearest-port-panel.js`

**Interfaces:**
- Consumes: `require('../nearest-port').createLookup()` → `lookup({system, service, pad})` returning, on success, `{source, checkedAt, system, service, minLandingPadSize, ports: [{system, station, type, distanceLy, arrivalLs, pad, updatedAt, coordinates}], notice, cache}`, and throwing `Error` with `.status` (400/429/502) on failure. `eventHandlers.getSystem({})` → `{name, position, ...}` (same call already used by `getNearbySystems`).
- Produces: socket event `getNearestPort({service, pad})` → `{...lookup result, origin}` on success, or `{error: 'POSITION_UNKNOWN' | 'LOOKUP_FAILED', status?}` on failure. Nav item `{name:'Port', icon:'coriolis-starport', url:{pathname:'/nav/port', query}}`.

- [ ] **Step 1: Add the `getNearestPort` socket handler**

In `src/service/lib/events.js`, right after the existing `eventHandlers.getNearbySystems` block, add:

```js
const nearestPortLookup = require('../nearest-port').createLookup()
eventHandlers.getNearestPort = async ({ service = 'refuel', pad = 2 } = {}) => {
  try {
    const system = await eventHandlers.getSystem({})
    if (!system?.name) return { error: 'POSITION_UNKNOWN' }
    const result = await nearestPortLookup({ system: system.name, service, pad })
    return { ...result, origin: system.name }
  } catch (e) {
    console.error('ERROR_GET_NEAREST_PORT', e)
    return { error: 'LOOKUP_FAILED', status: e.status || 500 }
  }
}
```

Use the exact require path `'../nearest-port'` (this file lives in `src/service/lib/`, the module in `src/service/`) — the Nearby tab hit a `MODULE_NOT_FOUND` crash earlier this session from getting this path wrong.

- [ ] **Step 2: Restart the Node service and verify the handler loads without crashing**

Run: `pkill -f "src/service/main.js --port 3300"`, then restart with the same args, redirecting to `/tmp/elite-cockpit-service.log`.
Expected: log shows `"Listening on port 3300…"` with no `MODULE_NOT_FOUND` or other startup error.

- [ ] **Step 3: Register the nav tab**

In `src/client/lib/navigation-items.js`, add after the `Nearby` entry in `NavPanelNavItems`:

```js
{
  name: 'Port',
  icon: 'coriolis-starport',
  url: {
    pathname: '/nav/port',
    query
  }
}
```

- [ ] **Step 4: Create `src/client/pages/nav/port.js`**

Mirror `src/client/pages/nav/nearby.js`'s structure exactly (same `Layout`/`Panel`/`useSocket`/`router.isReady` pattern), with local state `service` (default `'refuel'`) and `pad` (default `2`) instead of `selection`, calling `sendEvent('getNearestPort', { service, pad })` on mount and whenever either changes. Include `useEffect(animateTableEffect, [data])` (the Nearby tab's table rows were invisible without this call).

- [ ] **Step 5: Create `src/client/components/panels/nav/navigation-nearest-port-panel.js`**

Mirror `navigation-nearby-panel.js`'s structure: a row of buttons for the 10 services from `nearest-port.js`'s `services` set (`refuel, repair, universal-cartographics, shipyard, outfitting, search-and-rescue, interstellar-factors, material-trader, technology-broker, black-market`), a row of 3 pad-size buttons (`1, 2, 3`), an origin/notice line, and a `table--animated table--interactive` listing `result.ports` (columns: Station — `station` + `type` icon, System — `system`, link via plain `<a href="/system-atlas.html?system=...">` per the Review Focus item above, Pad — `pad`, Distance — `distanceLy` + `arrivalLs`). Render `POSITION_UNKNOWN` / `LOOKUP_FAILED` errors and a "No stations found" empty state when `ports.length === 0`.

- [ ] **Step 6: Rebuild the native client**

Run: `npm run build:client`
Expected: build succeeds, no errors.

- [ ] **Step 7: Verify live against the real running game session**

Navigate to `http://localhost:3300/nav/port`, confirm the Port tab appears in the secondary nav bar, confirm a real result list renders for the default `refuel`/pad `2`, switch service and pad and confirm the list updates, click a result system and confirm it opens `/system-atlas.html?system=...` with the correct system. Screenshot as evidence.

- [ ] **Step 8: Run the full test suite**

Run: `for f in tests/*.test.js; do node "$f"; done`
Expected: all 7 files report `fail 0` (38 tests total — unchanged from before this task, since no new unit-testable logic was added; this task is pure wiring of already-tested logic).

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "Add native Nearest Port nav tab"
git push origin HEAD
```
