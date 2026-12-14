'use strict'
// Finds Elite's Options folder (bindings, graphics). There can be several game installs: one per Highball
// bottle. The live one is where the game itself last wrote its settings.
const fs = require('fs'), path = require('path'), os = require('os')
const BOTTLES = path.join(os.homedir(), 'Library', 'Application Support', 'Highball', 'bottles')
const TAIL = ['AppData', 'Local', 'Frontier Developments', 'Elite Dangerous', 'Options']
const list = dir => { try { return fs.readdirSync(dir, {withFileTypes: true}) } catch { return [] } }

function optionsDirs(bottlesRoot = BOTTLES) {
  const out = []
  for (const bottle of list(bottlesRoot)) for (const user of list(path.join(bottlesRoot, bottle.name, 'drive_c', 'users'))) {
    const dir = path.join(bottlesRoot, bottle.name, 'drive_c', 'users', user.name, ...TAIL)
    if (fs.existsSync(dir)) out.push(dir)
  }
  return out
}

// Files these tools edit do not count as the game's own activity.
const OURS = /(GraphicsConfigurationOverride\.xml|\.binds|\.start)$/i
function lastGameWrite(dir) {
  let newest = 0
  for (const sub of list(dir)) for (const f of sub.isDirectory() ? list(path.join(dir, sub.name)) : []) {
    if (!f.isFile() || OURS.test(f.name)) continue
    try { newest = Math.max(newest, fs.statSync(path.join(dir, sub.name, f.name)).mtimeMs) } catch {}
  }
  return newest
}

function liveOptionsDir({bottlesRoot = BOTTLES, fallback = null} = {}) {
  const ranked = optionsDirs(bottlesRoot).map(dir => [lastGameWrite(dir), dir]).sort((a, b) => b[0] - a[0])
  return ranked.length ? ranked[0][1] : fallback
}

module.exports = {optionsDirs, liveOptionsDir, lastGameWrite}
