const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path')
const skin = require('../src/client/public/atlas-skin.js')
const {buildTerminalCss} = require('../scripts/build-atlas-skin.js')

const hue = color => skin.toHsl(skin.parse(color))[0]

test('cool interface colors become the terminal amber', () => {
  for (const cyan of ['#6eeee9', '#73e9e0', 'rgba(47,216,255,.27)', '#2fd8ff44']) {
    const h = hue(skin.mapColor(cyan))
    assert.ok(h >= 18 && h <= 40, `${cyan} mapped to hue ${h}`)
  }
})

test('deep navy backgrounds become a dark warm near-black', () => {
  const [h, s, l] = skin.toHsl(skin.parse(skin.mapColor('#050d19')))
  assert.ok(h >= 10 && h <= 40 && l < 0.08 && s < 0.6)
})

test('copper and gold accents become the terminal cyan secondary', () => {
  for (const warm of ['#ffbe76', '#f3bd85', 'rgba(255,190,118,0.1)']) {
    const h = hue(skin.mapColor(warm))
    assert.ok(h >= 175 && h <= 200, `${warm} mapped to hue ${h}`)
  }
})

test('alpha survives, in hex and rgba form', () => {
  assert.equal(skin.parse(skin.mapColor('#2fd8ff44'))[3].toFixed(2), (0x44 / 255).toFixed(2))
  assert.equal(skin.parse(skin.mapColor('rgba(255,190,118,0.25)'))[3], 0.25)
})

test('status colors, violet, grays and non-colors pass through unchanged', () => {
  for (const keep of ['#8af0b3', '#ffa9a1', '#c6abff', '#ffffff', '#808080', 'transparent', 'var(--x)', 'rgba(var(--r),1,2,.5)'])
    assert.equal(skin.mapColor(keep), keep)
})

test('css mapping rewrites colors but leaves selectors and other text alone', () => {
  const out = skin.mapCss('#fade,#live{color:#6eeee9;border:1px solid rgba(47,216,255,.5)}')
  assert.ok(out.startsWith('#fade,#live{color:rgb('))
  assert.ok(!out.includes('6eeee9') && !out.includes('47,216,255'))
})

test('the generated terminal stylesheet is up to date with its sources', () => {
  const file = path.join(__dirname, '../src/client/public/atlas-terminal.css')
  assert.equal(fs.readFileSync(file, 'utf8'), buildTerminalCss())
})
