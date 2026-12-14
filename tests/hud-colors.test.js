const test = require('node:test'), assert = require('node:assert/strict')
const {PRESETS, transform, matrixFor, applyOverride, preview} = require('../src/service/hud-colors')
const ORANGE = [1, 0.44, 0], near = (a, b, tol = 0.02) => a.every((v, i) => Math.abs(v - b[i]) <= tol)

test('the stock matrix leaves every color alone', () => {
  assert.deepEqual(transform(PRESETS.stock.matrix, ORANGE), ORANGE)
})

test('a matrix built for a target turns the stock HUD orange into it and keeps hostile red red', () => {
  const cyan = [0.43, 0.93, 0.91], m = matrixFor(cyan)
  assert.ok(near(transform(m, ORANGE), cyan), JSON.stringify(transform(m, ORANGE)))
  assert.deepEqual(transform(m, [1, 0, 0]), [1, 0, 0])
  assert.deepEqual(transform(m, [0, 0, 1]), [0, 0, 1])
})

test('transformed colors are clamped to what a screen can show', () => {
  for (const c of transform(matrixFor([0.43, 0.93, 0.91]), [0, 1, 0])) assert.ok(c >= 0 && c <= 1)
})

test('the amber preset lands on the terminal amber', () => {
  assert.ok(near(transform(PRESETS.amber.matrix, ORANGE), [250 / 255, 150 / 255, 0]))
})

test('applying a matrix fills an empty override and replaces an earlier one, keeping other settings', () => {
  const empty = '<?xml version="1.0" encoding="UTF-8" ?>\n<GraphicsConfig />\n'
  const first = applyOverride(empty, PRESETS.amber.matrix)
  assert.match(first, /<GraphicsConfig>\s*<GUIColour>\s*<Default>\s*<LocalisationName>Standard<\/LocalisationName>\s*<MatrixRed>\s*1, 0, 0\s*<\/MatrixRed>/)
  assert.match(first, /<\/GUIColour>\s*<\/GraphicsConfig>\s*$/)
  const other = first.replace('<GraphicsConfig>', '<GraphicsConfig>\n\t<HUD><Brightness>1</Brightness></HUD>')
  const second = applyOverride(other, matrixFor([0.43, 0.93, 0.91]))
  assert.equal(second.match(/<GUIColour>/g).length, 1)
  assert.match(second, /<HUD><Brightness>1<\/Brightness><\/HUD>/)
  assert.doesNotMatch(second, /<MatrixGreen>\s*0, 1\.34/)
})

test('going back to stock removes the color block and nothing else', () => {
  const withColor = applyOverride('<?xml version="1.0" encoding="UTF-8" ?>\n<GraphicsConfig>\n\t<HUD><Brightness>1</Brightness></HUD>\n</GraphicsConfig>\n', PRESETS.amber.matrix)
  const back = applyOverride(withColor, null)
  assert.doesNotMatch(back, /GUIColour/)
  assert.match(back, /<HUD><Brightness>1<\/Brightness><\/HUD>/)
})

test('a file that is not a graphics override is refused', () => {
  assert.throws(() => applyOverride('<Root></Root>', PRESETS.amber.matrix), /GraphicsConfig/)
})

test('the preview names what each kind of HUD element becomes', () => {
  const p = preview(PRESETS.stock.matrix)
  assert.deepEqual(p.map(x => x.name), ['Panels and text', 'Hostile contacts', 'Friendly contacts', 'Wanted and warnings', 'Shields', 'White text'])
  assert.equal(p[0].after, 'rgb(255,112,0)')
})

test('the cyan preset turns the panels cyan while white text stays white and hostile red stays red', () => {
  const m = PRESETS.cyan.matrix
  assert.ok(near(transform(m, ORANGE), [0.43, 0.93, 0.91]))
  assert.ok(near(transform(m, [1, 1, 1]), [1, 1, 1]))
  assert.deepEqual(transform(m, [1, 0, 0]), [1, 0, 0])
})
