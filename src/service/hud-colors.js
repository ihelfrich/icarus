'use strict'
// In-game HUD colors through Elite's own GraphicsConfigurationOverride.xml. The game multiplies every HUD
// color by a 3x3 matrix: out = r * MatrixRed + g * MatrixGreen + b * MatrixBlue. Editing this file is the
// supported way to recolor the HUD; it touches no game code.
const ORANGE = [1, 0.44, 0] // the stock HUD orange, as a fraction of full red, green, blue

const clamp = v => Math.max(0, Math.min(1, v))
const round = v => Math.round(v * 100) / 100 || 0

function transform(m, [r, g, b]) {
  return [0, 1, 2].map(i => clamp(r * m[0][i] + g * m[1][i] + b * m[2][i]))
}

// Red and blue inputs stay as they are, so hostile contacts stay red and shields stay blue. Only the green
// row is solved, so that the stock orange lands on the target.
function matrixFor(target, {keepWhite = false} = {}) {
  const green = target.map((t, i) => round((t - ORANGE[0] * (i === 0 ? 1 : 0)) / ORANGE[1]))
  // keepWhite solves the blue row so white stays white. A strong shift otherwise tints all text; the price
  // is that pure blue elements move toward red.
  return [[1, 0, 0], green, keepWhite ? green.map((g, i) => round(1 - (i === 0 ? 1 : 0) - g)) : [0, 0, 1]]
}

const PRESETS = {
  stock: {label: 'Stock orange', matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]]},
  amber: {label: 'Icarus Terminal amber', matrix: matrixFor([250 / 255, 150 / 255, 0])},
  cyan: {label: 'Hologram cyan (white text kept; blue elements turn red)', matrix: matrixFor([0.43, 0.93, 0.91], {keepWhite: true})},
}

const SAMPLES = [['Panels and text', ORANGE], ['Hostile contacts', [1, 0, 0]], ['Friendly contacts', [0, 1, 0]], ['Wanted and warnings', [1, 1, 0]], ['Shields', [0.2, 0.6, 1]], ['White text', [1, 1, 1]]]
const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`
function preview(matrix) {
  return SAMPLES.map(([name, c]) => ({name, before: css(c), after: css(transform(matrix, c))}))
}

const BLOCK = /[ \t]*<GUIColour>[\s\S]*?<\/GUIColour>[ \t]*\r?\n?/
function block(m) {
  const row = r => r.map(round).join(', ')
  return `\t<GUIColour>\n\t\t<Default>\n\t\t\t<LocalisationName>Standard</LocalisationName>\n\t\t\t<MatrixRed> ${row(m[0])} </MatrixRed>\n\t\t\t<MatrixGreen> ${row(m[1])} </MatrixGreen>\n\t\t\t<MatrixBlue> ${row(m[2])} </MatrixBlue>\n\t\t</Default>\n\t</GUIColour>\n`
}

// matrix null removes the color block (back to stock). Everything else in the file is kept.
function applyOverride(xml, matrix) {
  if (!/<GraphicsConfig[\s/>]/.test(xml)) throw new Error('Not a GraphicsConfig override file')
  let out = xml.replace(/<GraphicsConfig\s*\/>/, '<GraphicsConfig>\n</GraphicsConfig>').replace(BLOCK, '')
  if (!/<\/GraphicsConfig>/.test(out)) throw new Error('GraphicsConfig override is not closed')
  if (matrix) out = out.replace(/<\/GraphicsConfig>/, block(matrix) + '</GraphicsConfig>')
  return out
}

module.exports = {PRESETS, ORANGE, transform, matrixFor, applyOverride, preview}
