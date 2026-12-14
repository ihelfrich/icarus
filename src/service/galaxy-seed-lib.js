'use strict'
// Streaming helpers for the one-time EDSM seed: line reader, dump parsers, density grid and PNG encoder.
const zlib = require('zlib')
const {StringDecoder} = require('string_decoder')

const GRIDS = {
  galaxy: {minX: -50000, maxX: 50000, minZ: -24100, maxZ: 75900, width: 2048, height: 2048},
  bubble: {minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000, width: 2048, height: 2048},
}

async function* readLines(readable) {
  const decoder = new StringDecoder('utf8')
  let rest = ''
  for await (const chunk of readable) {
    const text = rest + (typeof chunk === 'string' ? chunk : decoder.write(chunk))
    let start = 0, nl
    while ((nl = text.indexOf('\n', start)) !== -1) { yield text.slice(start, nl); start = nl + 1 }
    rest = text.slice(start)
  }
  rest += decoder.end()
  if (rest) yield rest
}

function parseRecord(line) {
  let s = line.trim()
  if (s.endsWith(',')) s = s.slice(0, -1)
  if (!s.startsWith('{')) return null
  try { return JSON.parse(s) } catch { return null }
}

function parseSystemLine(line) {
  const r = parseRecord(line)
  if (!r || !r.coords || !Number.isFinite(r.id64)) return null
  const position = [r.coords.x, r.coords.y, r.coords.z]
  if (!position.every(Number.isFinite)) return null
  return {id64: r.id64, name: r.name, position}
}

const edsmTime = v => typeof v === 'string' ? Date.parse(v.replace(' ', 'T') + 'Z') : NaN

function parseStationLine(line, cutoffMs) {
  const r = parseRecord(line)
  if (!r || !Number.isFinite(r.marketId) || !Array.isArray(r.commodities) || !r.commodities.length) return null
  const t = edsmTime(r.updateTime && r.updateTime.market)
  if (!Number.isFinite(t) || t < cutoffMs) return null
  const n = v => Number.isFinite(v) ? v : 0
  const rows = r.commodities.filter(c => c && typeof c.id === 'string' && (n(c.stock) > 0 || n(c.demand) > 0))
    .map(c => ({commodity: c.id.toLowerCase(), buyPrice: n(c.buyPrice), sellPrice: n(c.sellPrice), stock: n(c.stock), demand: n(c.demand)}))
  return {marketId: r.marketId, systemId64: Number.isFinite(r.systemId64) ? r.systemId64 : null, systemName: r.systemName || null, stationName: r.name || null,
    type: r.type || null, economy: r.economy || null, secondEconomy: r.secondEconomy || null, arrivalLs: Number.isFinite(r.distanceToArrival) ? r.distanceToArrival : null,
    updatedAt: new Date(t).toISOString(), rows}
}

// Top-down x/z histogram. Row 0 is the far edge (maxZ), so north is up.
function createDensityGrid({minX, maxX, minZ, maxZ, width, height}) {
  const counts = new Uint32Array(width * height)
  const sx = width / (maxX - minX), sz = height / (maxZ - minZ)
  const grid = {
    count: 0,
    add(x, z) {
      if (!(x >= minX && x < maxX && z >= minZ && z < maxZ)) return
      const col = Math.floor((x - minX) * sx), row = height - 1 - Math.floor((z - minZ) * sz)
      counts[row * width + col]++
      grid.count++
    },
    toGray8() {
      let max = 0
      for (const c of counts) if (c > max) max = c
      const out = new Uint8Array(counts.length)
      if (!max) return out
      const scale = 254 / Math.log1p(max)
      for (let i = 0; i < counts.length; i++) if (counts[i]) out[i] = 1 + Math.round(Math.log1p(counts[i]) * scale)
      return out
    },
  }
  return grid
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0)
  return Buffer.concat([head, data, crc])
}

function encodePngGray8(width, height, bytes) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // grayscale
  const raw = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) Buffer.from(bytes.buffer, bytes.byteOffset + y * width, width).copy(raw, y * (width + 1) + 1)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, {level: 9})), chunk('IEND', Buffer.alloc(0))])
}

function tile(bytes, width, height, size) {
  const out = []
  for (let ty = 0; ty * size < height; ty++) for (let tx = 0; tx * size < width; tx++) {
    const w = Math.min(size, width - tx * size), h = Math.min(size, height - ty * size), part = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) part.set(bytes.subarray((ty * size + y) * width + tx * size, (ty * size + y) * width + tx * size + w), y * w)
    out.push({tx, ty, width: w, height: h, bytes: part})
  }
  return out
}

module.exports = {GRIDS, readLines, parseSystemLine, parseStationLine, createDensityGrid, encodePngGray8, tile}
