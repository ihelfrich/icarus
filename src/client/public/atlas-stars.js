// Real star appearance from an EDSM primary-star type: spectral class, color, relative size, scoopability.
// Colors are approximate blackbody tints, the kind a star chart uses. Loaded as a plain script and in node.
(function (root) {
  // class: [r, g, b], base size, scoopable
  const CLASSES = {
    O: [[146, 181, 255], 1.7, true], B: [[170, 198, 255], 1.5, true], A: [[213, 224, 255], 1.3, true], F: [[249, 245, 255], 1.15, true],
    G: [[255, 237, 190], 1.05, true], K: [[255, 196, 124], .95, true], M: [[255, 132, 84], .8, true],
    L: [[204, 82, 64], .62, false], T: [[160, 62, 94], .56, false], Y: [[112, 58, 110], .5, false],
    TTS: [[255, 176, 120], .75, false], AeBe: [[190, 210, 255], 1.2, false], W: [[150, 200, 255], 1.6, false],
    C: [[230, 70, 50], 1.2, false], S: [[240, 120, 70], 1.2, false],
    D: [[235, 240, 255], .55, false], N: [[190, 170, 255], .6, false], H: [[26, 18, 40], .9, false]
  }
  const NAMES = {O: 'O, blue', B: 'B, blue-white', A: 'A, white', F: 'F, yellow-white', G: 'G, yellow', K: 'K, orange', M: 'M, red', L: 'L brown dwarf', T: 'T brown dwarf', Y: 'Y brown dwarf',
    TTS: 'T Tauri', AeBe: 'Herbig Ae/Be', W: 'Wolf-Rayet', C: 'carbon star', S: 'S-type', D: 'white dwarf', N: 'neutron star', H: 'black hole'}

  function classOf (type) {
    const t = type.toLowerCase()
    if (t.includes('black hole')) return 'H'
    if (t.includes('neutron')) return 'N'
    if (t.includes('white dwarf')) return 'D'
    if (t.includes('wolf-rayet')) return 'W'
    if (t.includes('t tauri')) return 'TTS'
    if (t.includes('herbig')) return 'AeBe'
    if (/^m?s-type/.test(t)) return 'S'
    if (/^c[njhs]?( |-)?star|^c[njhs]? /.test(t) || t.startsWith('c star')) return 'C'
    const m = /^([OBAFGKMLTY]) \(/.exec(type)
    return m ? m[1] : null
  }

  function starStyle (type) {
    if (typeof type !== 'string') return null
    const cls = classOf(type.trim()); if (!cls) return null
    const [rgb, base, scoopable] = CLASSES[cls], t = type.toLowerCase()
    const size = base * (t.includes('super giant') ? 2.2 : t.includes('giant') ? 1.6 : 1)
    return {class: cls, name: NAMES[cls], rgb, color: `rgb(${rgb.join(',')})`, size, scoopable}
  }

  const api = {starStyle, CLASSES, NAMES}
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.AtlasStars = api
})(typeof self !== 'undefined' ? self : this)
