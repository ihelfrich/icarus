// Galaxy layer for the Stellar Atlas: charted-space density, traffic and neutron lanes, exploration heat,
// stations, best trades across all commodities, live EDDN tracers and "center on any system".
// atlas.js owns the camera and calls drawBackground / drawLayers / afterDraw from its draw().
window.AtlasGalaxy = function (api) {
'use strict';
const {el, set, put, format, reportAge} = api;
const n = v => typeof v === 'number' && Number.isFinite(v);
const pos = p => Array.isArray(p) && p.length === 3 && p.every(n) ? p : null;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const LANDMARKS = [
  {name: 'Sol', p: [0, 0, 0]},
  {name: 'Colonia', p: [-9530.5, -910.28125, 19808.125]},
  {name: 'Sagittarius A*', p: [25.21875, -20.90625, 25899.96875]},
  {name: 'Beagle Point', p: [-1111.5625, -134.21875, 65269.75]},
];
const GALACTIC_CENTER = LANDMARKS[2].p;
const TRACE = {jump: '#6eeee9', dock: '#8af0b3', scan: '#ffbe76', organic: '#acd992', codex: '#c6abff'};
const ECONOMY = {Agriculture: '#acd992', Extraction: '#ffbe76', Refinery: '#f3a26b', Industrial: '#88b6e4', 'High Tech': '#6eeee9', HighTech: '#6eeee9', Military: '#ffa9a1', Tourism: '#ffdf8d', Service: '#c6abff', Colony: '#d7c8a8', Terraforming: '#9fe3b9'};
const layer = id => !el(id) || el(id).checked;

let meta = null, metaTried = 0;
const tiles = {galaxy: new Map(), bubble: new Map()}, loading = new Set();
let layers = null, layersKey = '', layersBusy = false, layersTimer = 0;
let trades = [], loops = [], selectedTrade = null, selectedLoop = null, tradesBusy = false;
const alerted = new Set(); let watchTimer = null;
let galaxyCenter = null, galaxyCenterName = '';
let travels = null;
let planned = null, planBusy = false, selectedStop = null, planReached = -1, planSystem;
let status = null;

// ---------- bands and geometry ----------
function viewCenter3() {
  const v = api.view(), plane = api.plane();
  if (plane === 'xz') return [v.cx, galaxyCenter ? galaxyCenter[1] : 0, v.cy];
  if (plane !== '3d') return galaxyCenter || v.center3;
  const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  const x = v.cx, y = v.cy, dy = y * cp, z1 = -y * sp;
  return [v.center3[0] + x * cy + z1 * sy, v.center3[1] + dy, v.center3[2] - x * sy + z1 * cy];
}
function viewRadiusLy() { const [w, h] = api.size(); return Math.max(10, Math.min(25000, Math.max(w, h) / 2 / api.view().s)); }

// ---------- density ----------
async function loadMeta() {
  if (meta || Date.now() - metaTried < 60000) return;
  metaTried = Date.now();
  try {
    const r = await fetch(api.remotePath('galaxy-density'), {cache: 'no-store', signal: AbortSignal.timeout(5000)});
    if (r.ok) { meta = await r.json(); api.drawSoon(); }
  } catch {}
}
// A regional grid fades out toward its own border so it blends into the coarser galaxy grid instead of
// ending in a hard rectangle. `edge` is {gx0, gy0, width, height}: the tile's origin within the grid and the grid size.
function edgeFade(edge, px, py) {
  if (!edge) return 1;
  const gx = edge.gx0 + px, gy = edge.gy0 + py, feather = .18 * Math.min(edge.width, edge.height);
  const dist = Math.min(gx, edge.width - 1 - gx, gy, edge.height - 1 - gy), t = Math.max(0, Math.min(1, dist / feather));
  return t * t * (3 - 2 * t);
}
// Density ramp, low to high. The terminal skin recolors it along with everything else.
const DENSITY_RAMP = [[30, 70, 130], [90, 205, 210], [205, 240, 250]].map(c => window.AtlasSkin ? window.AtlasSkin.rgb(c) : c);
function colorize(img, edge) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = p[i] / 255;
    if (!v) { p[i + 3] = 0; continue; }
    const px = (i / 4) % c.width, py = Math.floor(i / 4 / c.width), fade = edgeFade(edge, px, py);
    if (!fade) { p[i + 3] = 0; continue; }
    const t = Math.pow(v, 1.35);
    const [lo, mid, hi] = DENSITY_RAMP;
    const [a, b, k] = t < .6 ? [lo, mid, t / .6] : [mid, hi, (t - .6) / .4];
    p[i] = a[0] + (b[0] - a[0]) * k; p[i + 1] = a[1] + (b[1] - a[1]) * k; p[i + 2] = a[2] + (b[2] - a[2]) * k;
    p[i + 3] = Math.min(220, 30 + 190 * Math.pow(v, .8)) * fade;
  }
  g.putImageData(d, 0, 0);
  return c;
}
function loadTile(grid, tx, ty) {
  const key = `${grid}:${tx},${ty}`;
  if (tiles[grid].has(key) || loading.has(key) || loading.size > 6) return;
  loading.add(key);
  fetch(`${api.remotePath('galaxy-density')}?grid=${grid}&tile=${tx},${ty}`, {cache: 'force-cache', signal: AbortSignal.timeout(8000)})
    .then(r => r.ok ? r.json() : Promise.reject(Error('tile')))
    .then(t => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = t.png; }))
    .then(img => {
      const g = meta.grids[grid], edge = grid === 'bubble' ? {gx0: tx * g.tile, gy0: ty * g.tile, width: g.width, height: g.height} : null;
      tiles[grid].set(key, {tx, ty, canvas: colorize(img, edge)}); api.drawSoon();
    })
    .catch(() => {})
    .finally(() => { loading.delete(key); });
}
function drawGrid(ctx, d, grid, alpha) {
  const g = meta.grids[grid]; if (!g || alpha <= .01) return;
  const {minX, maxX, minZ, maxZ} = g.bounds, ux = (maxX - minX) / g.width, uz = (maxZ - minZ) / g.height;
  const [w, h] = api.size(), cols = Math.ceil(g.width / g.tile), rows = Math.ceil(g.height / g.tile);
  const world = (px, py) => [minX + px * ux, 0, maxZ - py * uz];
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingEnabled = true;
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const x0 = tx * g.tile, y0 = ty * g.tile, tw = Math.min(g.tile, g.width - x0), th = Math.min(g.tile, g.height - y0);
    const P0 = api.screen(world(x0, y0)), P1 = api.screen(world(x0 + tw, y0)), P2 = api.screen(world(x0, y0 + th)), P3 = api.screen(world(x0 + tw, y0 + th));
    const xs = [P0[0], P1[0], P2[0], P3[0]], ys = [P0[1], P1[1], P2[1], P3[1]];
    if (Math.max(...xs) < 0 || Math.min(...xs) > w || Math.max(...ys) < 0 || Math.min(...ys) > h) continue;
    const t = tiles[grid].get(`${grid}:${tx},${ty}`);
    if (!t) { loadTile(grid, tx, ty); continue; }
    const a = (P1[0] - P0[0]) / tw, b = (P1[1] - P0[1]) / tw, c = (P2[0] - P0[0]) / th, e = (P2[1] - P0[1]) / th;
    ctx.setTransform(d * a, d * b, d * c, d * e, d * P0[0], d * P0[1]);
    ctx.drawImage(t.canvas, 0, 0);
  }
  ctx.restore();
  ctx.setTransform(d, 0, 0, d, 0, 0);
}

// ---------- layers (lanes, heat, stations) ----------
function wantLayers() { return api.bands().local < .9 && (layer('layerLanes') || layer('layerHeat') || layer('layerStations')); }
function scheduleLayers() {
  clearTimeout(layersTimer);
  if (!wantLayers()) return;
  layersTimer = setTimeout(fetchLayers, 1000);
}
async function fetchLayers() {
  if (layersBusy || !wantLayers()) return;
  const c = galaxyCenter && api.bands().galaxy < .5 ? galaxyCenter : viewCenter3(), radius = Math.round(viewRadiusLy());
  const key = [...c.map(v => Math.round(v / Math.max(10, radius / 4))), Math.round(Math.log(radius) / Math.log(1.5))].join(',');
  if (key === layersKey && layers && Date.now() - layers.at < 60000) return;
  layersBusy = true;
  try {
    const q = new URLSearchParams({x: c[0].toFixed(2), y: c[1].toFixed(2), z: c[2].toFixed(2), radius: String(radius)});
    const r = await fetch(`${api.remotePath('galaxy-layers')}?${q}`, {cache: 'no-store', signal: AbortSignal.timeout(12000)});
    const body = await r.json(); if (!r.ok) throw Error(body.error || 'Layers unavailable');
    layers = {...body, at: Date.now()}; layersKey = key; api.drawSoon();
  } catch {} finally { layersBusy = false; }
}
setInterval(() => { if (!document.hidden) scheduleLayers(); }, 60000);

function marketAgeColor(iso) {
  const hours = (Date.now() - Date.parse(iso || '')) / 3600000;
  return !n(hours) ? '#6f8797' : hours < 24 ? '#8af0b3' : hours < 24 * 7 ? '#d6e88f' : hours < 24 * 30 ? '#ffbe76' : '#7d8d99';
}
function drawLayersOn(ctx, alpha) {
  if (!layers) return;
  ctx.save();
  if (layer('layerHeat') && layers.heat.length) {
    const max = Math.max(...layers.heat.map(c => c.count));
    ctx.globalCompositeOperation = 'lighter';
    for (const cell of layers.heat) {
      const [x, y] = api.screen(cell.position), k = Math.log1p(cell.count) / Math.log1p(max);
      // Glows reach well past their cell so neighbours overlap into haze; a gaussian-like falloff and lower
      // peak keep the summed brightness close to the old, non-overlapping dots.
      const r = Math.max(6, Math.max(10, Math.ceil(layers.radius * 2 / 14)) * api.view().s * 1.25);
      const a0 = (.008 + .07 * k) * alpha, g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,190,118,${a0})`); g.addColorStop(.35, `rgba(255,190,118,${a0 * .55})`);
      g.addColorStop(.7, `rgba(255,190,118,${a0 * .15})`); g.addColorStop(1, 'rgba(255,190,118,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (layer('layerLanes') && layers.lanes.length) {
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const lane of layers.lanes) {
      const a = api.screen(lane.from), b = api.screen(lane.to), k = Math.min(1, Math.log1p(lane.weight) / Math.log(8));
      ctx.strokeStyle = lane.neutron ? `rgba(198,171,255,${(.25 + .6 * k) * alpha})` : `rgba(110,238,233,${(.12 + .5 * k) * alpha})`;
      ctx.lineWidth = .7 + 2.2 * k; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (layer('layerStations') && layers.stations.length) {
    const byEconomy = layer('stationEconomy');
    ctx.globalAlpha = alpha;
    for (const s of layers.stations) {
      if (s.carrier) continue;
      const [x, y] = api.screen(s.position);
      ctx.fillStyle = byEconomy ? (ECONOMY[s.economy] || '#6f8797') : marketAgeColor(s.updatedAt);
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ---------- my travels ----------
// Every system the commander has visited, from all journals on disk, and the paths flown between them.
async function fetchTravels() {
  if (!layer('layerTravels') || document.hidden) return;
  try {
    const r = await fetch(api.remotePath('travel-history'), {cache: 'no-store', signal: AbortSignal.timeout(8000)});
    const body = await r.json(); if (!r.ok) throw Error(body.error);
    travels = body; api.drawSoon();
    const t = body.totals, int = v => Intl.NumberFormat().format(Math.round(v));
    put('travel-stats', t.systems ? `Your travels: ${int(t.jumps)} jumps · ${int(t.systems)} systems · ${int(t.distanceLy)} ly flown · farthest ${int(t.farthestFromSolLy)} ly from Sol${t.firstDiscoveries ? ` · ${int(t.firstDiscoveries)} first discoveries` : ''} · since ${new Date(t.since).toLocaleDateString()}` : 'No travels recorded in the journals yet.');
  } catch {}
}
function drawTravels(ctx) {
  if (!travels || !layer('layerTravels')) return;
  const b = api.bands(), [w, h] = api.size(), wide = 1 - b.local;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(255,223,141,${.35 + .45 * wide})`; ctx.shadowColor = 'rgba(255,223,141,.9)'; ctx.shadowBlur = 6; ctx.lineWidth = 1.2 + wide;
  for (const path of travels.paths) {
    ctx.beginPath();
    path.forEach((p, i) => { const [x, y] = api.screen(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  // Visited systems: a dot each once zoomed out of the local band, where the local map already marks them.
  if (wide > .05) for (const s of travels.systems) {
    const [x, y] = api.screen(s.position); if (x < -5 || y < -5 || x > w + 5 || y > h + 5) continue;
    ctx.fillStyle = s.firstDiscoveries ? `rgba(255,255,255,${wide})` : `rgba(255,223,141,${.8 * wide})`;
    const r = s.firstDiscoveries ? 2.6 : 1.6; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------- planned route (Spansh) ----------
const credits = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M cr` : `${Math.round(v / 1000)}k cr`;
function planTypeChanged() {
  const riches = el('gplan-type').value === 'riches';
  el('gplan-radius-label').hidden = !riches;
  el('gplan-to-label').firstChild.textContent = riches ? 'Destination (optional)' : 'Destination';
}
async function planRoute() {
  if (planBusy) return;
  const type = el('gplan-type').value, to = el('gplan-to').value.trim();
  if (type === 'neutron' && !to) { put('gplan-status', 'Enter a destination system.'); return; }
  const q = new URLSearchParams({type});
  if (to) q.set('to', to);
  if (el('gplan-range').value) q.set('range', el('gplan-range').value);
  if (type === 'riches') q.set('radius', el('gplan-radius').value);
  planBusy = true; el('gplan-load').disabled = true;
  put('gplan-status', `Asking Spansh for a ${type === 'riches' ? 'road to riches' : 'neutron route'} from ${api.data().system || 'your recorded system'}… this can take up to a minute.`);
  try {
    const r = await fetch(`${api.remotePath('spansh-route')}?${q}`, {cache: 'no-store', signal: AbortSignal.timeout(65000)});
    const body = await r.json(); if (!r.ok) throw Error(body.error || 'Route planning unavailable');
    planned = body; selectedStop = null; planReached = -1; planReached = planProgress().at; savePlan(); renderPlan(); showPlan();
  } catch (e) { put('gplan-status', e.name === 'TimeoutError' ? 'Spansh did not answer in time. Try again.' : e.message); }
  finally { planBusy = false; el('gplan-load').disabled = false; }
}
const PLAN_KEY = 'atlas.plan';
function savePlan() { try { if (planned) localStorage.setItem(PLAN_KEY, JSON.stringify({plan: planned, reached: planReached})); else localStorage.removeItem(PLAN_KEY); } catch {} }
function planProgress() { return window.AtlasPlan.progress(planned.stops, api.data().system, planReached); }
// The journal moved the ship: remember the furthest stop reached and refresh the list.
function syncPlan() {
  planSystem = api.data().system || null;
  if (!planned) return;
  const p = planProgress();
  if (p.at !== planReached) { planReached = p.at; savePlan(); }
  renderPlan();
}
async function copyStop(s) {
  const ok = await api.copySystemName(s.system);
  put('gplan-status', ok ? `Copied ${s.system}. Paste it into Elite’s Galaxy Map and plot the route there.` : `Copy unavailable. Enter ${s.system} in Elite’s Galaxy Map.`);
}
function renderPlan() {
  const box = el('gplan-results'); box.replaceChildren();
  el('gplan-clear').disabled = !planned; el('gplan-next').disabled = true; el('gplan-show').disabled = !planned;
  if (!planned) { put('gplan-status', 'Starts from your recorded system.'); return; }
  const p = planProgress(), neutrons = planned.stops.filter(s => s.neutron).length, next = p.next == null ? null : planned.stops[p.next];
  el('gplan-next').disabled = !next;
  const summary = planned.type === 'riches'
    ? `${planned.stops.filter(s => s.bodies.length).length} systems · about ${credits(planned.totalValue)} to map · ${planned.totalJumps} jumps.`
    : `${planned.from} to ${planned.to}: ${planned.totalJumps} jumps · ${format(planned.distanceLy)} ly · ${neutrons} neutron boosts.`;
  const where = p.done ? 'Route complete.' : p.at < 0 ? `First stop: ${next.system}.` : `Next stop: ${next.system}, ${next.jumps} jump${next.jumps === 1 ? '' : 's'} on · ${p.jumpsLeft} jumps left.`;
  put('gplan-status', `${where} ${summary} ${planned.notice}`);
  if (p.at >= 0) { const behind = set('p', `${p.at + 1} stop${p.at ? 's' : ''} behind you.`); behind.className = 'gplan-behind'; box.append(behind); }
  planned.stops.forEach((s, i) => {
    if (i <= p.at) return;
    const b = set('button'); b.type = 'button'; b.className = 'gplan-stop' + (s.neutron ? ' neutron' : '') + (i === p.next ? ' next' : '');
    b.append(set('b', String(i + 1).padStart(2, '0')), set('strong', s.system), set('em', `${s.jumps} jump${s.jumps === 1 ? '' : 's'}${s.neutron ? ' · neutron' : ''}${s.value ? ' · ' + credits(s.value) : ''}`));
    if (s.bodies.length) { const d = set('span', s.bodies.map(x => `${x.short} ${x.terraformable ? 'terraformable ' : ''}${(x.class || '').toLowerCase()}`).join(' · ')); d.className = 'bodies'; b.append(d); }
    b.addEventListener('click', () => { selectedStop = s; api.drawSoon(); copyStop(s); });
    box.append(b);
  });
}
function showPlan() {
  if (!planned) return;
  const pts = planned.stops.map(s => s.position), mid = [0, 1, 2].map(i => (Math.min(...pts.map(q => q[i])) + Math.max(...pts.map(q => q[i]))) / 2);
  lookAt(mid, Math.max(30, Math.max(...pts.map(q => Math.hypot(...q.map((v, i) => v - mid[i])))) * 1.25));
}
function drawPlan(ctx) {
  if ((api.data().system || null) !== planSystem) syncPlan();
  if (!planned) return;
  const pts = planned.stops.map(s => api.screen(s.position)), at = planReached, next = at + 1 < pts.length ? at + 1 : -1;
  // Dots shrink when the stops crowd together, so a long route reads as a line and not a smear.
  let span = 0; for (let i = 1; i < pts.length; i++) span += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const crowd = Math.max(.35, Math.min(1, span / Math.max(1, pts.length - 1) / 14));
  const line = (from, to, alpha) => {
    if (to <= from) return;
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`; ctx.beginPath();
    for (let i = from; i <= to; i++) i === from ? ctx.moveTo(pts[i][0], pts[i][1]) : ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  };
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.6; ctx.setLineDash([7, 5]);
  line(0, Math.max(0, at), .28);
  ctx.shadowColor = 'rgba(255,255,255,.8)'; ctx.shadowBlur = 8; line(Math.max(0, at), pts.length - 1, .85);
  ctx.setLineDash([]); ctx.shadowBlur = 0;
  const landmark = name => LANDMARKS.some(l => l.name.toLowerCase() === name.toLowerCase());
  planned.stops.forEach((s, i) => {
    const [x, y] = pts[i], end = i === 0 || i === pts.length - 1, marked = s === selectedStop || i === next;
    const r = marked ? 5.5 : end ? 4.5 : (s.neutron || s.value ? 3.2 : 2) * crowd;
    ctx.globalAlpha = i <= at && !marked ? .35 : 1;
    ctx.fillStyle = s.neutron ? '#c6abff' : s.value ? '#8af0b3' : '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (i === next) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke(); }
    if ((marked || end) && !landmark(s.system) && !(i === 0 && at >= 0 && next !== 0)) {
      ctx.globalAlpha = 1; ctx.font = '700 10px ui-monospace,SFMono-Regular,monospace'; ctx.fillStyle = '#ffffff';
      ctx.fillText((i === next ? 'NEXT · ' : '') + s.system.toUpperCase(), x + 13, y - 9);
    }
  });
  ctx.restore();
}

// ---------- trades ----------
function drawTrades(ctx) {
  if ((!trades.length && !selectedTrade) || !layer('layerTrades')) return;
  const top = trades.slice(0, 10); for (const extra of [selectedTrade, selectedLoop?.back]) if (extra && !top.includes(extra)) top.push(extra);
  const maxGross = Math.max(...top.map(t => t.gross));
  ctx.save(); ctx.lineCap = 'round';
  for (const t of [...top].reverse()) {
    const a = api.screen(t.seller.coordinates), b = api.screen(t.buyer.coordinates), chosen = t === selectedTrade || t === selectedLoop?.back;
    const age = (Date.now() - Date.parse(t.olderQuoteAt || '')) / 86400000, fresh = n(age) ? Math.max(.35, 1 - age / 14) : .5;
    const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * .18, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * .18;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(mx, my, b[0], b[1]);
    ctx.strokeStyle = chosen ? '#cbffe4' : `rgba(138,240,179,${.55 * fresh})`; ctx.lineWidth = chosen ? 3 : 1 + 3 * t.gross / maxGross;
    ctx.shadowColor = '#8af0b3'; ctx.shadowBlur = chosen ? 16 : 6; ctx.stroke(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffa9a1'; ctx.beginPath(); ctx.arc(a[0], a[1], chosen ? 4.5 : 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8af0b3'; ctx.beginPath(); ctx.arc(b[0], b[1], chosen ? 4.5 : 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
const commodityLabel = id => String(id || '').toUpperCase();
const money = v => v >= 1e6 ? `${(v / 1e6).toFixed(2)}M cr` : `${format(v)} cr`;
function renderLoops() {
  const box = el('gloop-results'); box.replaceChildren();
  if (!loops.length) return;
  const head = set('p', `Round trips: ${loops.length} station pair${loops.length === 1 ? '' : 's'} with cargo both ways.`); head.className = 'gplan-behind'; box.append(head);
  for (const l of loops.slice(0, 5)) {
    const card = set('section'); card.className = 'corridor-card gloop-card'; card.setAttribute('aria-current', String(l === selectedLoop));
    const pick = set('button'); pick.type = 'button'; pick.setAttribute('aria-label', `Show the round trip between ${l.out.seller.station} and ${l.out.buyer.station}`);
    const title = set('span', `ROUND TRIP · ${money(l.gross)} PER LOOP`); title.className = 'gtrade-commodity';
    const route = set('span'); route.className = 'corridor-route'; route.append(set('span', l.out.seller.station), set('i', '⇄'), set('span', l.out.buyer.station));
    const legs = set('span'); legs.className = 'gloop-legs';
    legs.append(set('span', `Out: ${commodityLabel(l.out.commodity)} · ${money(l.out.gross)} · ${format(l.out.tonnes)} t`), set('span', `Back: ${commodityLabel(l.back.commodity)} · ${money(l.back.gross)} · ${format(l.back.tonnes)} t`));
    const note = set('span', `${l.out.seller.system} ⇄ ${l.out.buyer.system} · ${format(l.betweenLy)} ly apart · oldest quote ${reportAge(l.olderQuoteAt)}`); note.className = 'corridor-note';
    pick.append(title, route, legs, note);
    pick.addEventListener('click', () => { selectedLoop = l; selectedTrade = l.out; for (const c of box.children) c.setAttribute?.('aria-current', String(c === card)); for (const c of el('gtrade-results').children) c.setAttribute('aria-current', 'false'); api.drawSoon(); });
    const actions = set('div'); actions.className = 'corridor-actions';
    for (const [label, offer] of [['Copy first stop', l.out.seller], ['Copy second stop', l.out.buyer]]) {
      const b = set('button', label); b.type = 'button';
      b.addEventListener('click', async () => { const ok = await api.copySystemName(offer.system); put('gtrade-status', ok ? `Copied ${offer.system}. Paste it into Elite’s Galaxy Map and plot the route there.` : `Copy unavailable. Enter ${offer.system} in Elite’s Galaxy Map.`); });
      actions.append(b);
    }
    card.append(pick, actions); box.append(card);
  }
}
// ---------- trade alerts ----------
// While the box is ticked the ranking reruns every five minutes with the panel's own settings; a trade that
// clears the threshold is announced once on the map.
function announce(found) {
  if (!found.length) return;
  const body = el('galert-body'); body.replaceChildren();
  for (const t of found.slice(0, 3)) {
    const b = set('button'); b.type = 'button'; b.className = 'galert-row';
    b.append(set('strong', `${commodityLabel(t.commodity)} · ${money(t.gross)}`), set('span', `${t.seller.station} → ${t.buyer.station} · ${format(t.betweenLy)} ly apart`));
    b.addEventListener('click', () => { selectedLoop = null; selectedTrade = t; api.drawSoon(); lookAt([0, 1, 2].map(i => (t.seller.coordinates[i] + t.buyer.coordinates[i]) / 2), Math.max(20, t.betweenLy)); });
    body.append(b);
  }
  if (found.length > 3) body.append(set('p', `and ${found.length - 3} more in the list.`));
  el('galert').hidden = false;
}
function watchChanged() {
  const on = el('gwatch-on').checked;
  try { localStorage.setItem('atlas.watch', JSON.stringify({on, min: Number(el('gwatch-min').value)})); } catch {}
  clearInterval(watchTimer); watchTimer = null; alerted.clear();
  if (!on) { el('galert').hidden = true; return; }
  watchTimer = setInterval(() => { if (!document.hidden) findTrades(true); }, 300000);
  findTrades(true);
}
function renderTrades(result) {
  const box = el('gtrade-results'); box.replaceChildren();
  if (!trades.length) { box.append(set('p', 'No positive spread among reported markets within this radius and age. Widen the radius or allow older reports.')); return; }
  const padName = p => ['?', 'S', 'M', 'L'][p] || '?';
  for (const t of trades.slice(0, 20)) {
    const card = set('section'); card.className = 'corridor-card'; card.setAttribute('aria-current', String(t === selectedTrade));
    const pick = set('button'); pick.type = 'button'; pick.setAttribute('aria-label', `Show ${t.commodity} from ${t.seller.station} to ${t.buyer.station}`);
    const head = set('span', commodityLabel(t.commodity)); head.className = 'gtrade-commodity';
    const route = set('span'); route.className = 'corridor-route';
    const sell = set('span', t.seller.station); sell.className = 'sell'; const buy = set('span', t.buyer.station); buy.className = 'buy'; route.append(sell, set('i', '→'), buy);
    const math = set('span'); math.className = 'corridor-math';
    math.append(set('span', `${format(t.spread)} cr/t`), set('strong', `${format(t.gross)} cr gross`), set('span', `${format(t.tonnes)} t`), set('span', t.directPathLy == null ? `${format(t.betweenLy)} ly apart` : `${format(t.directPathLy)} ly path`), set('span', `${format(t.returnPct)}% return`));
    const note = set('span', `${t.seller.system} → ${t.buyer.system} · pads ${padName(t.seller.pad)} / ${padName(t.buyer.pad)} · ${reportAge(t.seller.updatedAt)} / ${reportAge(t.buyer.updatedAt)}`); note.className = 'corridor-note';
    pick.append(head, route, math, note);
    pick.addEventListener('click', () => { selectedLoop = null; selectedTrade = t; for (const c of el('gloop-results').children) c.setAttribute?.('aria-current', 'false'); for (const c of box.children) c.setAttribute('aria-current', String(c === card)); api.drawSoon(); });
    const actions = set('div'); actions.className = 'corridor-actions';
    for (const [label, offer] of [['Copy buy stop', t.seller], ['Copy sell stop', t.buyer]]) {
      const b = set('button', label); b.type = 'button';
      b.addEventListener('click', async () => { const ok = await api.copySystemName(offer.system); put('gtrade-status', ok ? `Copied ${offer.system}. Paste it into Elite’s Galaxy Map and plot the route there.` : `Copy unavailable. Enter ${offer.system} in Elite’s Galaxy Map.`); });
      actions.append(b);
    }
    card.append(pick, actions); box.append(card);
  }
}
async function findTrades(quiet = false) {
  if (tradesBusy) return;
  const c = galaxyCenter || pos(api.data().position);
  if (!c) { if (!quiet) put('gtrade-status', 'No recorded ship position. Center on a system first.'); return; }
  tradesBusy = true; el('gtrade-find').disabled = true;
  if (!quiet) put('gtrade-status', `Ranking every reported commodity within ${el('gtrade-radius').value} ly of ${galaxyCenterName || api.data().system || 'your ship'}…`);
  try {
    const q = new URLSearchParams({x: c[0].toFixed(3), y: c[1].toFixed(3), z: c[2].toFixed(3), radius: el('gtrade-radius').value, cargo: el('gtrade-cargo').value, pad: el('gtrade-pad').value,
      days: el('gtrade-days').value, fill: el('gtrade-fill').value, rank: el('gtrade-rank').value, carriers: el('gtrade-carriers').checked ? '1' : '0'});
    const r = await fetch(`${api.remotePath('galaxy-trades')}?${q}`, {cache: 'no-store', signal: AbortSignal.timeout(12000)});
    const body = await r.json(); if (!r.ok) throw Error(body.error || 'Trades unavailable');
    trades = body.pairs || []; loops = body.loops || []; selectedLoop = null; selectedTrade = trades[0] || null;
    if (el('gwatch-on').checked) announce(window.AtlasPlan.tradeAlerts(trades, Number(el('gwatch-min').value) || 0, alerted));
    put('gtrade-status', `${trades.length ? trades.length + ' best' : 'No'} trades across ${body.commodities.length} commodities with reports in the last ${body.maxAgeDays} day${body.maxAgeDays === 1 ? '' : 's'} · ${body.candidatePairs.toLocaleString()} positive spreads considered · ${new Date(body.checkedAt).toLocaleTimeString()}. Reported prices, not guaranteed profit.`);
    renderLoops(); renderTrades(body); api.drawSoon();
  } catch (e) { if (!quiet) put('gtrade-status', `Trade ranking unavailable: ${e.message}.`); }
  finally { tradesBusy = false; el('gtrade-find').disabled = false; }
}

// ---------- camera presets and center-on ----------
function lookAt(p, radiusLy) {
  const v = api.view(), [w, h] = api.size(), plane = api.plane();
  if (plane === '3d') { v.center3 = p.slice(); v.cx = 0; v.cy = 0; }
  else { const [a, b] = plane === 'xz' ? [0, 2] : plane === 'xy' ? [0, 1] : [1, 2]; v.cx = p[a]; v.cy = p[b]; }
  v.s = Math.max(.001, Math.min(240, Math.min(w, h) / 2 / radiusLy));
  api.holdView(); scheduleLayers(); api.drawSoon();
}
// Keep the current zoom and move the view onto p. Used when the ship jumps; does nothing while the commander
// has centered the galaxy layers on a system of their own choosing.
function follow(p) {
  if (galaxyCenter) return false;
  const v = api.view(), plane = api.plane();
  if (plane === '3d') { v.center3 = p.slice(); v.cx = 0; v.cy = 0; }
  else { const [a, b] = plane === 'xz' ? [0, 2] : plane === 'xy' ? [0, 1] : [1, 2]; v.cx = p[a]; v.cy = p[b]; }
  api.holdView(); scheduleLayers(); api.drawSoon();
  return true;
}
async function centerOn() {
  const name = el('gcenter-name').value.trim();
  if (!name) { put('gcenter-status', 'Enter a system name.'); return; }
  el('gcenter-go').disabled = true; put('gcenter-status', `Locating ${name}…`);
  try {
    const r = await fetch(`${api.remotePath('edsm')}?name=${encodeURIComponent(name)}`, {cache: 'no-store', signal: AbortSignal.timeout(7500)});
    const body = await r.json(); if (!r.ok) throw Error(body.error || 'Lookup unavailable');
    const c = body.coordinates; if (!c) throw Error(`${name} has no reported coordinates in EDSM`);
    galaxyCenter = [c.x, c.y, c.z]; galaxyCenterName = body.name;
    put('gcenter-status', `Centered on ${body.name}. Layers and best trades now use this point; route, history and nearby modes stay on your ship.`);
    el('gcenter-ship').disabled = false; layers = null; lookAt(galaxyCenter, 500);
  } catch (e) { put('gcenter-status', e.message); }
  finally { el('gcenter-go').disabled = false; }
}
function backToShip() {
  galaxyCenter = null; galaxyCenterName = ''; el('gcenter-ship').disabled = true; layers = null;
  const p = pos(api.data().position);
  put('gcenter-status', p ? 'Back on your ship.' : 'No recorded ship position yet.');
  if (p) lookAt(p, 500);
}

// ---------- feed status ----------
async function refreshStatus() {
  try {
    const r = await fetch(api.remotePath('galaxy-status'), {cache: 'no-store', signal: AbortSignal.timeout(5000)});
    status = await r.json(); if (!r.ok) throw Error(status.error);
    const f = status.feed, s = status.store, seeded = status.seed && status.seed.stations && status.seed.stations.at;
    put('gfeed-status', `${f.paused ? 'Live feed paused' : f.connected ? 'Live feed connected' : 'Live feed reconnecting'} · ${f.perMinute.toLocaleString()} messages a minute · ${s.markets.toLocaleString()} markets · ${s.lanes.toLocaleString()} lanes${seeded ? ' · seeded ' + new Date(seeded).toLocaleDateString() : ' · not seeded yet'}`);
    el('gfeed-dot').className = f.paused ? 'paused' : f.connected ? 'live' : '';
    if (el('gfeed-toggle')) el('gfeed-toggle').textContent = f.paused ? 'Resume live feed' : 'Pause live feed';
  } catch { put('gfeed-status', 'Galaxy data unavailable.'); }
}
async function toggleFeed() {
  if (!status) return;
  el('gfeed-toggle').disabled = true;
  try { await fetch('/cockpit/galaxy-feed', {method: 'POST', body: JSON.stringify({paused: !status.feed.paused}), signal: AbortSignal.timeout(5000)}); await refreshStatus(); }
  catch {} finally { el('gfeed-toggle').disabled = false; }
}

// ---------- live tracers ----------
const live = el('live'), lctx = live.getContext('2d');
let cursor = 0, tracers = [], liveTimer = 0, rafId = 0, lastFrame = 0, primed = false;
function syncOverlay(d) {
  const [w, h] = api.size();
  if (live.width !== Math.round(w * d) || live.height !== Math.round(h * d)) { live.width = Math.round(w * d); live.height = Math.round(h * d); }
  live.dataset.d = d;
}
async function pollLive() {
  clearTimeout(liveTimer);
  if (!layer('layerLive') || document.hidden) { liveTimer = setTimeout(pollLive, 4000); return; }
  try {
    const r = await fetch(`${api.remotePath('galaxy-live')}?since=${cursor}`, {cache: 'no-store', signal: AbortSignal.timeout(4000)});
    const body = await r.json();
    if (r.ok) {
      const now = performance.now(), wall = Date.now(), fresh = body.events.filter(e => pos(e.position) && (primed || wall - e.at < 15000));
      const first = fresh.length ? Math.min(...fresh.map(e => e.at)) : 0;
      for (const e of fresh) tracers.push({p: e.position, type: e.type, start: now + Math.min(1900, Math.max(0, e.at - first))});
      if (tracers.length > 600) tracers = tracers.slice(-600);
      cursor = body.cursor; primed = true;
      if (fresh.length) animate();
    }
  } catch {}
  liveTimer = setTimeout(pollLive, 2000);
}
function drawTracers(now) {
  const d = Number(live.dataset.d) || 1, [w, h] = api.size();
  lctx.setTransform(d, 0, 0, d, 0, 0); lctx.clearRect(0, 0, w, h);
  const still = reduced.matches, span = 3000;
  tracers = tracers.filter(t => still ? now - t.start < 12000 : now - t.start < span);
  lctx.globalCompositeOperation = 'lighter';
  for (const t of tracers) {
    const age = now - t.start; if (age < 0) continue;
    const [x, y] = api.screen(t.p); if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
    const color = TRACE[t.type] || '#ffffff';
    if (still) { lctx.globalAlpha = .8; lctx.fillStyle = color; lctx.beginPath(); lctx.arc(x, y, 2.2, 0, Math.PI * 2); lctx.fill(); continue; }
    const k = age / span;
    lctx.globalAlpha = (1 - k) * .9; lctx.strokeStyle = color; lctx.lineWidth = 1.2;
    lctx.beginPath(); lctx.arc(x, y, 2 + 16 * Math.sqrt(k), 0, Math.PI * 2); lctx.stroke();
    lctx.globalAlpha = (1 - k); lctx.fillStyle = color; lctx.beginPath(); lctx.arc(x, y, 2.4 * (1 - k) + .6, 0, Math.PI * 2); lctx.fill();
  }
  lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';
}
function animate() {
  if (rafId || document.hidden) return;
  if (reduced.matches) { drawTracers(performance.now()); return; }
  const step = now => {
    rafId = 0;
    if (document.hidden || !tracers.length || !layer('layerLive')) { drawTracers(now); return; }
    if (now - lastFrame >= 33) { lastFrame = now; drawTracers(now); }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(rafId); rafId = 0; tracers = []; drawTracers(performance.now()); } else { pollLive(); } });

// ---------- hooks from atlas.js ----------
function drawBackground(ctx, d) {
  syncOverlay(d);
  if (!layer('layerDensity')) return;
  const b = api.bands(), plane = api.plane();
  if (plane === 'xy' || plane === 'yz' || b.local >= .999) return;
  loadMeta(); if (!meta) return;
  drawGrid(ctx, d, 'galaxy', (1 - b.local) * (1 - b.regional * .6) * .8);
  if (b.regional > .01) drawGrid(ctx, d, 'bubble', b.regional * .5);
}
function drawLayers(ctx) {
  const b = api.bands();
  if (b.local < .999) drawLayersOn(ctx, 1 - b.local);
  drawTravels(ctx);
  drawPlan(ctx);
  drawTrades(ctx);
  if (b.local < .95) {
    ctx.save(); ctx.font = '700 10px ui-monospace,SFMono-Regular,monospace'; ctx.textAlign = 'left';
    const marks = [...LANDMARKS, ...(galaxyCenter ? [{name: galaxyCenterName, p: galaxyCenter, chosen: true}] : [])];
    for (const m of marks) {
      const [x, y] = api.screen(m.p);
      ctx.globalAlpha = 1 - b.local; ctx.strokeStyle = m.chosen ? '#ffdf8d' : '#e8f5ffaa'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, m.chosen ? 6 : 4, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = m.chosen ? '#ffdf8d' : '#d6ecf7'; ctx.fillText(m.name.toUpperCase(), x + 9, y + 3);
    }
    ctx.restore();
  }
}
function afterDraw() { scheduleLayers(); if (!rafId) drawTracers(performance.now()); }

// ---------- wiring ----------
el('gtrade-find').addEventListener('click', () => findTrades());
el('gcenter-go').addEventListener('click', centerOn);
el('gcenter-name').addEventListener('keydown', e => { if (e.key === 'Enter') centerOn(); });
el('gcenter-ship').addEventListener('click', backToShip);
el('zoomBubble').addEventListener('click', () => lookAt(galaxyCenter || pos(api.data().position) || [0, 0, 0], 2000));
el('zoomGalaxy').addEventListener('click', () => lookAt(GALACTIC_CENTER, 42000));
if (api.touch) el('gfeed-toggle').remove(); else el('gfeed-toggle').addEventListener('click', toggleFeed);
for (const id of ['layerDensity', 'layerLanes', 'layerHeat', 'layerStations', 'stationEconomy', 'layerTrades', 'layerLive']) el(id).addEventListener('change', () => {
  if (id === 'layerLive') { if (!layer('layerLive')) { tracers = []; drawTracers(performance.now()); } else pollLive(); }
  scheduleLayers(); api.drawSoon();
});
el('gwatch-on').addEventListener('change', watchChanged);
el('gwatch-min').addEventListener('change', () => { if (el('gwatch-on').checked) watchChanged(); });
el('galert-close').addEventListener('click', () => { el('galert').hidden = true; });
try { const w = JSON.parse(localStorage.getItem('atlas.watch') || 'null'); if (w && Number.isFinite(w.min)) { el('gwatch-min').value = w.min; if (w.on) { el('gwatch-on').checked = true; setTimeout(watchChanged, 4000); } } } catch {}
el('gplan-type').addEventListener('change', planTypeChanged);
document.querySelector('.route-plan').addEventListener('toggle', () => { const r = api.data().routeProfile?.maxJumpRange; if (!el('gplan-range').value && r) el('gplan-range').value = (Math.floor(r * 10) / 10).toFixed(1); });
el('gplan-load').addEventListener('click', planRoute);
el('gplan-to').addEventListener('keydown', e => { if (e.key === 'Enter') planRoute(); });
el('gplan-clear').addEventListener('click', () => { planned = null; selectedStop = null; planReached = -1; savePlan(); renderPlan(); api.drawSoon(); });
el('gplan-next').addEventListener('click', () => { const p = planProgress(); if (p.next != null) { selectedStop = planned.stops[p.next]; api.drawSoon(); copyStop(selectedStop); } });
el('gplan-show').addEventListener('click', showPlan);
el('gplan-radius').addEventListener('keydown', e => { if (e.key === 'Enter') planRoute(); });
{ let saved = null; try { saved = window.AtlasPlan.restore(localStorage.getItem(PLAN_KEY)); } catch {} if (saved) { planned = saved.plan; planReached = saved.reached; document.querySelector('.route-plan').open = true; } }
el('layerTravels').addEventListener('change', () => { if (layer('layerTravels') && !travels) fetchTravels(); api.drawSoon(); });
fetchTravels(); setInterval(fetchTravels, 60000);
refreshStatus(); setInterval(() => { if (!document.hidden) refreshStatus(); }, 30000);
pollLive();

return {drawBackground, drawLayers, afterDraw, follow, hasDensity: () => Boolean(meta) && layer('layerDensity') && api.plane() !== 'xy' && api.plane() !== 'yz'};
};
