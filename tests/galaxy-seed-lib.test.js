const test = require('node:test'), assert = require('node:assert/strict')
const zlib = require('node:zlib'), {Readable} = require('node:stream')
const L = require('../src/service/galaxy-seed-lib')

test('readLines survives chunk boundaries inside gzip streams', async () => {
  const text = '[\n{"id64":1,"name":"A","coords":{"x":1,"y":2,"z":3}},\n{"id64":2,"name":"B","coords":{"x":4,"y":5,"z":6}}\n]\n'
  const gz = zlib.gzipSync(text), parts = [gz.subarray(0, 7), gz.subarray(7, 19), gz.subarray(19)]
  const out = []
  for await (const line of L.readLines(Readable.from(parts).pipe(zlib.createGunzip()))) { const s = L.parseSystemLine(line); if (s) out.push(s) }
  assert.deepEqual(out, [{id64: 1, name: 'A', position: [1, 2, 3]}, {id64: 2, name: 'B', position: [4, 5, 6]}])
})

test('readLines keeps multi-byte characters split across chunks', async () => {
  const buf = Buffer.from('{"id64":3,"name":"Ünïcode","coords":{"x":0,"y":0,"z":0}}\n')
  const at = buf.indexOf(0xc3) + 1
  const out = []
  for await (const line of L.readLines(Readable.from([buf.subarray(0, at), buf.subarray(at)]))) out.push(L.parseSystemLine(line))
  assert.equal(out[0].name, 'Ünïcode')
})

test('station lines keep fresh markets only, with positive rows', () => {
  const line = JSON.stringify({marketId: 7, systemId64: 9, systemName: 'S', name: 'P', type: 'Outpost', economy: 'Industrial', distanceToArrival: 12, updateTime: {market: '2026-12-10 08:00:00'}, commodities: [{id: 'gold', buyPrice: 9000, sellPrice: 8800, stock: 5, demand: 0}, {id: 'tea', buyPrice: 0, sellPrice: 0, stock: 0, demand: 0}]}) + ','
  const s = L.parseStationLine(line, Date.parse('2026-12-01T00:00:00Z'))
  assert.equal(s.updatedAt, '2026-12-10T08:00:00.000Z')
  assert.deepEqual(s.rows.map(r => r.commodity), ['gold'])
  assert.equal(s.arrivalLs, 12)
  assert.equal(L.parseStationLine(line, Date.parse('2026-12-11T00:00:00Z')), null)
  assert.equal(L.parseStationLine('[', 0), null)
  assert.equal(L.parseStationLine('{broken', 0), null)
})

test('density grid bins and encodes a valid grayscale PNG', () => {
  const g = L.createDensityGrid({minX: 0, maxX: 4, minZ: 0, maxZ: 4, width: 4, height: 4})
  g.add(0.5, 0.5); g.add(0.5, 0.5); g.add(3.5, 3.5); g.add(99, 99)
  const px = g.toGray8()
  assert.equal(g.count, 3)
  assert.equal(px.filter(v => v > 0).length, 2)
  assert.equal(px[3 * 4 + 0], 255) // two systems at low z land in the bottom row (north up)
  const png = L.encodePngGray8(4, 4, px)
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  assert.equal(png.readUInt32BE(16), 4)
  assert.equal(png.readUInt32BE(20), 4)
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8)
  assert.equal(zlib.inflateSync(idat).length, 4 * (4 + 1))
})

test('tile splits an image into square pieces covering every pixel', () => {
  const bytes = Uint8Array.from({length: 6 * 4}, (_, i) => i)
  const tiles = L.tile(bytes, 6, 4, 4)
  assert.deepEqual(tiles.map(t => [t.tx, t.ty, t.width, t.height]), [[0, 0, 4, 4], [1, 0, 2, 4]])
  assert.equal(tiles[1].bytes[0], 4)
})
