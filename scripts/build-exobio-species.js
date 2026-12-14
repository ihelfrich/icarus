// Builds src/service/data/exobio-species.json from Canonn's public codex tables.
// Usage: node scripts/build-exobio-species.js biostats.json codex-ref.json
// Sources: https://us-central1-canonn-api-236217.cloudfunctions.net/query/biostats and .../query/codex/ref?hud_category=Biology
const fs = require('fs'), path = require('path')
const [statsFile, refFile] = process.argv.slice(2)
if (!statsFile || !refFile) { console.error('Give the biostats and codex reference files'); process.exit(1) }
const stats = JSON.parse(fs.readFileSync(statsFile, 'utf8')), ref = JSON.parse(fs.readFileSync(refFile, 'utf8'))

// Keep the values that cover nearly every sighting, so one mislabeled report does not widen a habitat.
const common = (histogram, share) => {
  const entries = Object.entries(histogram || {}).filter(([k]) => k && k !== 'null'), total = entries.reduce((n, [, v]) => n + v, 0)
  return entries.filter(([, v]) => v / total >= share)
}
const span = (bins, trim = 0.005) => {
  const live = (bins || []).filter(b => b.value > 0), total = live.reduce((n, b) => n + b.value, 0)
  if (!total) return null
  let low = 0, high = live.length - 1, cut = total * trim, acc = 0
  while (low < high && acc + live[low].value <= cut) acc += live[low++].value
  acc = 0
  while (high > low && acc + live[high].value <= cut) acc += live[high--].value
  return [live[low].min, live[high].max]
}
const merge = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.max(a[1], b[1])]
const round = (pair, digits) => pair && pair.map(v => Number(v.toFixed(digits)))

const species = new Map()
for (const [entryId, s] of Object.entries(stats)) {
  const info = ref[entryId]
  if (s.hud_category !== 'Biology' || !info || !info.reward || !s.count) continue
  const name = String(s.name).split(' - ')[0], genus = /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(name) && !/Brain Tree|Bark Mound|Amphora Plant|Crystalline Shard|Sinuous Tuber|Anemone/.test(name) ? name.split(' ')[0] : info.sub_class
  const row = species.get(name) || {name, genus, value: info.reward, count: 0, bodies: {}, atmos: {}, stars: new Set(), gravity: null, temperature: null}
  row.count += s.count
  for (const [b, n] of common(s.histograms.body_types, 0.01)) row.bodies[b] = (row.bodies[b] || 0) + n
  for (const [a, n] of common(s.histograms.atmos_types, 0.005)) row.atmos[a] = (row.atmos[a] || 0) + n
  for (const [st] of common(s.histograms.local_stars, 0.01)) row.stars.add(st)
  row.gravity = merge(row.gravity, span(s.histograms.gravity)); row.temperature = merge(row.temperature, span(s.histograms.temperature))
  species.set(name, row)
}
const out = [...species.values()].filter(s => Object.keys(s.bodies).length && s.gravity && s.temperature).sort((a, b) => a.name.localeCompare(b.name))
  .map(s => ({...s, stars: [...s.stars].sort(), gravity: round(s.gravity, 3), temperature: round(s.temperature, 1)}))
const file = path.join(__dirname, '..', 'src', 'service', 'data', 'exobio-species.json')
fs.writeFileSync(file, JSON.stringify({source: 'Canonn codex statistics (canonn.science), habitats trimmed to the common range', builtAt: new Date().toISOString().slice(0, 10), species: out}))
console.log(out.length, 'species written,', fs.statSync(file).size, 'bytes')
