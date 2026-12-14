// Terminal skin for the Stellar Atlas. The atlas was drawn in a cool "hologram" palette; the Icarus Terminal
// is amber with a cyan secondary. Rather than keep two sets of colors, one mapping turns the cool palette
// into the terminal's: cyans and blues become amber and rust, copper/gold accents become the cyan secondary,
// and status colors (green, red, violet) and grays stay as they are. The same function recolors the
// stylesheets (at build time, scripts/build-atlas-skin.js) and everything drawn on a canvas (at run time).
// Loaded as a plain script in the page and as a CommonJS module in node.
(function (root) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

  // -> [r, g, b, a] with r,g,b 0..255 and a 0..1, or null when the string is not a literal color.
  function parse (str) {
    if (typeof str !== 'string') return null
    const s = str.trim()
    let m = /^#([0-9a-f]{3,8})$/i.exec(s)
    if (m && [3, 4, 6, 8].includes(m[1].length)) {
      let h = m[1]
      if (h.length < 6) h = [...h].map(c => c + c).join('')
      const n = i => parseInt(h.slice(i, i + 2), 16)
      return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1]
    }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s)
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
    return null
  }

  function toHsl ([r, g, b]) {
    r /= 255; g /= 255; b /= 255
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
    if (!d) return [0, 0, l]
    const s = d / (1 - Math.abs(2 * l - 1))
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return [h * 60, s, l]
  }

  function fromHsl ([h, s, l]) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
    return [r, g, b].map(v => Math.round(clamp((v + m) * 255, 0, 255)))
  }

  // [r,g,b] -> [r,g,b] in the terminal palette.
  function mapRgb (rgb) {
    const [h, s, l] = toHsl(rgb)
    if (s < 0.08) return rgb.slice(0, 3)
    if (h >= 165 && h <= 245) {
      // Cyan lands on the terminal's amber, deeper blues slide toward rust. Dark navy turns into a warm
      // near-black; bright ice turns into a strong orange rather than a pale peach.
      const hue = 36 - (h - 165) / 80 * 18
      if (l < 0.16) return fromHsl([hue, s * 0.5, l * 0.8])
      return fromHsl([hue, Math.min(1, s * 1.25), l > 0.6 && s > 0.5 ? 0.6 + (l - 0.6) * 0.55 : l])
    }
    if (h >= 18 && h <= 55 && s > 0.3) return fromHsl([187, Math.min(1, s * 1.1), l])
    return rgb.slice(0, 3)
  }

  const cache = new Map()
  function mapColor (str) {
    if (cache.has(str)) return cache.get(str)
    const c = parse(str)
    let out = str
    if (c) {
      const mapped = mapRgb(c)
      if (mapped.some((v, i) => v !== Math.round(c[i]))) out = c[3] === 1 ? `rgb(${mapped.join(',')})` : `rgba(${mapped.join(',')},${+c[3].toFixed(3)})`
    }
    if (cache.size > 4000) cache.clear()
    cache.set(str, out)
    return out
  }

  // Recolor every literal color in a stylesheet. A hex token that is part of a selector (#fade{...}) is
  // told apart from a color by what follows it: a selector reaches "{" before any ";" or "}".
  function mapCss (css) {
    return css.replace(/#[0-9a-fA-F]{3,8}\b(?![\w-])|rgba?\([^()]*\)/g, (token, at) => {
      if (token[0] === '#') {
        const rest = css.slice(at + token.length), stop = rest.search(/[{;}]/)
        if (stop >= 0 && rest[stop] === '{') return token
      }
      return mapColor(token)
    })
  }

  const api = {parse, toHsl, fromHsl, mapRgb, mapColor, mapCss, terminal: false, rgb: v => v, color: v => v}

  if (typeof document !== 'undefined') {
    const q = new URLSearchParams(location.search)
    api.terminal = q.get('skin') !== 'holo'
    api.embed = q.get('embed') === '1'
    const css = api.terminal ? ['/atlas-terminal.css'] : ['/hologram.css', '/atlas.css']
    for (const href of css) document.write(`<link rel="stylesheet" href="${href}">`)
    document.documentElement.classList.toggle('skin-terminal', api.terminal)
    document.documentElement.classList.toggle('embed', api.embed)
    if (api.terminal) {
      // Set raw while drawing something whose color is data (a star's real color), not palette.
      api.raw = false
      api.rgb = mapRgb
      api.color = mapColor
      // Everything the atlas draws goes through these three properties and gradient stops.
      const proto = CanvasRenderingContext2D.prototype
      for (const prop of ['fillStyle', 'strokeStyle', 'shadowColor']) {
        const d = Object.getOwnPropertyDescriptor(proto, prop)
        Object.defineProperty(proto, prop, {...d, set (v) { d.set.call(this, typeof v === 'string' && !api.raw ? mapColor(v) : v) }})
      }
      const stop = CanvasGradient.prototype.addColorStop
      CanvasGradient.prototype.addColorStop = function (offset, color) { return stop.call(this, offset, mapColor(color)) }
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.AtlasSkin = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
