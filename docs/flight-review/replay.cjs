// Run with node docs/flight-review/replay.cjs from icarus. No writes or network.
// Prints observations from the installed source, without asserting today's bugs should persist.
const fs = require('node:fs')
const path = require('node:path')
const { readCopilot } = require('../../src/service/copilot')
const { nextStep } = require('../../src/service/guide')
const { tradeStep } = require('../../src/service/trade-guide')
const dir = path.join(
  require('node:os').homedir(),
  'Library/Application Support/Highball/bottles/play/drive_c/users/ian/Saved Games/Frontier Developments/Elite Dangerous',
)
const events = fs
  .readFileSync(
    process.argv[2] || path.join(dir, 'Journal.2026-12-14T002848.01.log'),
    'utf8',
  )
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line))
const prefix = []
for (const e of events) {
  prefix.push(e)
  if (
    ![
      'FSSAllBodiesFound',
      'SAASignalsFound',
      'SAAScanComplete',
      'Touchdown',
      'Shutdown',
    ].includes(e.event)
  )
    continue
  const s = readCopilot(prefix)
  if (!s.system) continue
  const guide = nextStep({ copilot: s })
  console.log(
    e.timestamp,
    e.event,
    s.system,
    guide.title,
    guide.notes[0]?.text || '',
  )
  if (e.Genuses)
    console.log(
      'Recorded',
      e.Genuses.map((g) => g.Genus_Localised),
    )
  if (e.ProbesUsed)
    console.log('Probes', e.ProbesUsed, 'target', e.EfficiencyTarget)
  for (const b of s.bodies.filter((b) => b.terraformable))
    console.log(
      b.name,
      'scan',
      b.value,
      'mapped',
      b.mapValue,
      'habitat leader by price',
      b.species[0]?.genus,
    )
  if (e.event === 'Shutdown')
    console.log(
      'Bio',
      s.bodies.filter((b) => b.bio).map((b) => b.name),
      'organic events in file so far',
      prefix.filter((x) => x.event === 'ScanOrganic').length,
    )
}
const state = {
  ship: 'mandalay',
  shipPad: 2,
  cargoCapacity: 12,
  cargo: [{ name: 'gold', label: 'Gold', count: 12 }],
  docked: null,
}
const imports = [1, 12].map((volume, i) => ({
  volume,
  marketId: i + 1,
  station: i ? 'B' : 'A',
  system: i ? 'B' : 'A',
  price: i ? 57000 : 60000,
  pad: 3,
  distanceLy: 10,
}))
console.log(
  'Synthetic loaded hold',
  tradeStep({ state, offers: new Map([['gold', { imports }]]) }).text,
)
console.log(
  'Receipts capped at quoted demand',
  imports.map((o) => Math.min(o.volume, 12) * o.price),
)
