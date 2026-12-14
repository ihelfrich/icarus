const test = require('node:test'), assert = require('node:assert/strict')
const {starStyle} = require('../src/client/public/atlas-stars')

test('main-sequence classes get their real colors, hot to cool', () => {
  const cls = t => starStyle(t).class
  assert.deepEqual(['O (Blue-White) Star', 'B (Blue-White) Star', 'A (Blue-White) Star', 'F (White) Star', 'G (White-Yellow) Star', 'K (Yellow-Orange) Star', 'M (Red dwarf) Star'].map(cls), ['O', 'B', 'A', 'F', 'G', 'K', 'M'])
  const rgb = t => starStyle(t).rgb
  assert.ok(rgb('O (Blue-White) Star')[2] > rgb('O (Blue-White) Star')[0], 'O stars are blue')
  assert.ok(rgb('M (Red dwarf) Star')[0] > rgb('M (Red dwarf) Star')[2] * 1.5, 'M stars are red')
  assert.ok(starStyle('O (Blue-White) Star').size > starStyle('M (Red dwarf) Star').size)
})

test('giants are drawn larger than dwarfs of the same class', () => {
  assert.ok(starStyle('M (Red giant) Star').size > starStyle('M (Red dwarf) Star').size)
  assert.ok(starStyle('A (Blue-White super giant) Star').size > starStyle('M (Red giant) Star').size)
})

test('compact and odd objects are recognized before the letter classes', () => {
  assert.deepEqual(['Neutron Star', 'White Dwarf (DA) Star', 'Black Hole', 'Supermassive Black Hole', 'T Tauri Star', 'T (Brown dwarf) Star', 'Wolf-Rayet NC Star', 'MS-type Star', 'C Star', 'Herbig Ae/Be Star'].map(t => starStyle(t).class),
    ['N', 'D', 'H', 'H', 'TTS', 'T', 'W', 'S', 'C', 'AeBe'])
  assert.equal(starStyle('Neutron Star').scoopable, false)
  assert.equal(starStyle('K (Yellow-Orange) Star').scoopable, true)
})

test('an unknown or missing type has no style', () => {
  assert.equal(starStyle(null), null)
  assert.equal(starStyle('Something new'), null)
})
