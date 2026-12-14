const test = require('node:test'), assert = require('node:assert/strict')
const {SHIPS, fitFor, recommend, sizeLoops, tripSeconds} = require('../src/service/hauler')

test('a cargo fit fills every eligible slot with racks and prices hull, racks and an A-rated drive', () => {
  const t9 = fitFor('type9')
  assert.equal(t9.cargo, 790); assert.equal(t9.pad, 3)
  // Hull 76,555,842 + racks (2x class 8, 7, 6, 5, 2x class 4, 2x class 3, 2, 1) + 6A drive 16,179,531
  assert.equal(t9.cost, 76555842 + (2 * 3829866 + 1178420 + 362591 + 111566 + 2 * 34328 + 2 * 10563 + 3250 + 1000) + 16179531)
  assert.ok(t9.ladenJumpLy > 8 && t9.ladenJumpLy < 20, String(t9.ladenJumpLy))
  assert.equal(fitFor('type8').cargo, 406); assert.equal(fitFor('type8').pad, 2)
  assert.ok(SHIPS.length >= 8)
})

test('the recommendation is the biggest hold that leaves insurance and a full load of working cash', () => {
  const r = recommend({credits: 128589564})
  assert.equal(r.pick.id, 'type9')
  assert.ok(r.pick.cashAfter > 0 && r.pick.cashAfter === 128589564 - r.pick.cost)
  const cutter = r.ships.find(s => s.id === 'cutter'), panther = r.ships.find(s => s.id === 'panther')
  assert.equal(cutter.affordable, false); assert.match(cutter.why, /short|rank/i); assert.equal(panther.affordable, false)
  assert.equal(recommend({credits: 60e6}).pick.id, 'type8')
  assert.equal(recommend({credits: 100000}).pick, null)
})

test('loops are cut down to what the cash can buy and ranked by profit per hour', () => {
  const offer = (system, station, ls) => ({system, station, arrivalLs: ls, pad: 3})
  const loop = (a, b, ly, outSpread, outPrice, backSpread, backPrice, lsA, lsB) => ({betweenLy: ly,
    out: {commodity: 'gold', seller: offer(a, a + ' Port', lsA), buyer: offer(b, b + ' Port', lsB), spread: outSpread, tonnes: 790, capital: outPrice * 790, gross: outSpread * 790},
    back: {commodity: 'silver', seller: offer(b, b + ' Port', lsB), buyer: offer(a, a + ' Port', lsA), spread: backSpread, tonnes: 790, capital: backPrice * 790, gross: backSpread * 790}})
  const near = loop('A', 'B', 15, 10000, 5000, 5000, 5000, 100, 100), far = loop('C', 'D', 150, 12000, 5000, 6000, 5000, 100, 100)
  const sized = sizeLoops([far, near], {cash: 100e6, cargo: 790, jumpLy: 15})
  assert.equal(sized[0].out.seller.system, 'A', 'the short loop wins per hour although the long one pays more per trip')
  assert.equal(sized[0].profit, 15000 * 790); assert.equal(sized[0].jumpsEachWay, 1); assert.equal(sized[1].jumpsEachWay, 10)
  assert.ok(sized[0].perHour > sized[1].perHour)
  assert.equal(sized[0].out.name, 'Gold'); assert.equal(require('../src/service/hauler').commodityName('cmmcomposite'), 'CMM Composite')
  const poor = sizeLoops([near], {cash: 1e6, cargo: 790, jumpLy: 15})[0]
  assert.equal(poor.out.tonnes, 200, 'one million buys 200 tonnes at 5,000 each'); assert.equal(poor.limitedBy, 'cash')
})

test('a station far from its star costs time', () => {
  assert.ok(tripSeconds({ly: 15, jumpLy: 15, arrivalLs: 100000}) > tripSeconds({ly: 15, jumpLy: 15, arrivalLs: 100}) + 300)
})
