#!/usr/bin/env node
'use strict'
// Give the fly-by-wire deck's unbound actions a keyboard key in Elite's active ship bindings.
//   node scripts/bind-deck-keys.js           show what would change
//   node scripts/bind-deck-keys.js --apply   write it (backs the file up first; refuses while Elite runs)
// Only actions with no keyboard key are touched, and only keys nothing else uses.
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process')
const {bindKeys, activePreset} = require('../src/service/flight-deck')
const {liveOptionsDir} = require('../src/service/elite-options')

const RC = ['Key_RightControl']
const PLAN = {
  PitchUpButton: {key: 'Key_K'}, PitchDownButton: {key: 'Key_I'}, RollLeftButton: {key: 'Key_Comma'}, RollRightButton: {key: 'Key_Period'},
  SetSpeed25: {key: 'Key_2', modifiers: RC}, SetSpeed50: {key: 'Key_5', modifiers: RC}, SetSpeed75: {key: 'Key_7', modifiers: RC}, SetSpeed100: {key: 'Key_9', modifiers: RC},
  GalaxyMapOpen: {key: 'Key_G', modifiers: RC}, SystemMapOpen: {key: 'Key_M', modifiers: RC}, NightVisionToggle: {key: 'Key_N', modifiers: RC}, PrimaryFire: {key: 'Key_F', modifiers: RC},
  ForwardThrustButton: {key: 'Key_W', modifiers: RC}, BackwardThrustButton: {key: 'Key_S', modifiers: RC},
}
const dir = process.env.ELITE_BINDINGS_DIR || path.join(liveOptionsDir() || '', 'Bindings')
const start = fs.readdirSync(dir).filter(n => /^StartPreset\..*start$/.test(n)).sort().pop()
const preset = start && activePreset(fs.readFileSync(path.join(dir, start), 'utf8'))
const name = preset && fs.readdirSync(dir).filter(n => n.startsWith(preset + '.') && n.endsWith('.binds')).sort().pop()
if (!name) { console.error(`No custom ship bindings in ${dir}. Save a custom control preset in Elite first.`); process.exit(2) }
const file = path.join(dir, name), before = fs.readFileSync(file, 'utf8'), r = bindKeys(before, PLAN)
console.log(file)
for (const id of r.bound) console.log(`  bind   ${id.padEnd(20)} ${[...(PLAN[id].modifiers || []), PLAN[id].key].map(k => k.replace('Key_', '')).join(' + ')}`)
for (const [id, why] of Object.entries(r.skipped)) console.log(`  skip   ${id.padEnd(20)} ${why}`)
if (!process.argv.includes('--apply')) { console.log('Preview only. Add --apply to write it.'); process.exit(0) }
if (!r.bound.length) { console.log('Nothing to change.'); process.exit(0) }
let running = false
try { running = execFileSync('pgrep', ['-f', 'EliteDangerous64'], {encoding: 'utf8'}).trim() !== '' } catch {}
if (running) { console.error('Elite is running. Quit the game first: it reads bindings at startup and rewrites them on exit.'); process.exit(3) }
const backups = path.join(__dirname, '..', '..', 'backups'); fs.mkdirSync(backups, {recursive: true})
const backup = path.join(backups, `${name}.${new Date().toISOString().replace(/[:.]/g, '-')}`)
fs.writeFileSync(backup, before); fs.writeFileSync(file, r.xml)
console.log(`Wrote ${r.bound.length} bindings. Backup of the previous file: ${backup}`)
