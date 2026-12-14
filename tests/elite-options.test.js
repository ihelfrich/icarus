const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {optionsDirs, liveOptionsDir} = require('../src/service/elite-options')

function bottle(root, name, files) {
  const dir = path.join(root, name, 'drive_c', 'users', 'cmdr', 'AppData', 'Local', 'Frontier Developments', 'Elite Dangerous', 'Options')
  for (const [rel, when] of Object.entries(files)) {
    const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, 'x')
    const t = new Date(when); fs.utimesSync(f, t, t)
  }
  return dir
}

test('the live options folder is the one the game wrote to last, whatever we edited ourselves', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bottles-'))
  const stale = bottle(root, 'play', {'Graphics/Settings.xml': '2026-12-12T03:00:00Z', 'Graphics/GraphicsConfigurationOverride.xml': '2026-12-14T05:00:00Z', 'Bindings/Custom.4.2.binds': '2026-12-14T05:00:00Z'})
  const live = bottle(root, 'z Elite Dangerous', {'Graphics/Settings.xml': '2026-12-13T15:55:00Z', 'Bindings/Custom.4.2.binds': '2026-12-12T02:45:00Z'})
  assert.deepEqual(optionsDirs(root).sort(), [stale, live].sort())
  assert.equal(liveOptionsDir({bottlesRoot: root}), live)
})

test('with no bottle to choose from, the fallback folder is used', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bottles-'))
  assert.equal(liveOptionsDir({bottlesRoot: root, fallback: '/some/Options'}), '/some/Options')
  assert.equal(liveOptionsDir({bottlesRoot: path.join(root, 'missing'), fallback: '/some/Options'}), '/some/Options')
})
