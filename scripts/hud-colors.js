#!/usr/bin/env node
'use strict'
// Recolor Elite's HUD through its GraphicsConfigurationOverride.xml.
//   node scripts/hud-colors.js              list presets and show what each does
//   node scripts/hud-colors.js amber        preview one preset
//   node scripts/hud-colors.js amber --apply   write it (backs the file up first; refuses while Elite runs)
// The game reads this file at startup, so a change shows on the next launch.
const fs = require('fs'), path = require('path'), os = require('os'), {execFileSync} = require('child_process')
const {PRESETS, applyOverride, preview} = require('../src/service/hud-colors')

// The live game install is found by where Elite last wrote its own settings; there can be several bottles.
const FILE = process.env.ELITE_GRAPHICS_OVERRIDE || path.join(require('../src/service/elite-options').liveOptionsDir() || '', 'Graphics', 'GraphicsConfigurationOverride.xml')
const BACKUPS = path.join(__dirname, '..', '..', 'backups')

const show = name => {
  const p = PRESETS[name]
  console.log(`\n${name}: ${p.label}`)
  for (const row of p.matrix) console.log('   ' + row.join(', '))
  for (const s of preview(p.matrix)) console.log(`   ${s.name.padEnd(20)} ${s.before.padEnd(18)} -> ${s.after}`)
}
const [name, flag] = process.argv.slice(2)
if (!name) { Object.keys(PRESETS).forEach(show); process.exit(0) }
if (!PRESETS[name]) { console.error(`Unknown preset "${name}". Choose one of: ${Object.keys(PRESETS).join(', ')}`); process.exit(2) }
show(name)
if (flag !== '--apply') { console.log('\nPreview only. Add --apply to write it.'); process.exit(0) }

let running = false
try { running = execFileSync('pgrep', ['-f', 'EliteDangerous64'], {encoding: 'utf8'}).trim() !== '' } catch {}
if (running) { console.error('\nElite is running. Quit the game first: it reads this file at startup and may overwrite it on exit.'); process.exit(3) }
const before = fs.readFileSync(FILE, 'utf8')
const after = applyOverride(before, name === 'stock' ? null : PRESETS[name].matrix)
fs.mkdirSync(BACKUPS, {recursive: true})
const backup = path.join(BACKUPS, `GraphicsConfigurationOverride.${new Date().toISOString().replace(/[:.]/g, '-')}.xml`)
fs.writeFileSync(backup, before)
fs.writeFileSync(FILE, after)
console.log(`\nWrote ${FILE}\nBackup of the previous file: ${backup}\nThe change shows the next time Elite starts.`)
