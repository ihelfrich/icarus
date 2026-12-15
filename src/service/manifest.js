'use strict'
const credits = (n) => Math.round(n).toLocaleString('en-US')
const time = (o, jump) =>
  4 +
  Math.ceil(o.distanceLy / (jump || 20)) +
  0.9 * Math.log1p(Math.max(0, o.arrivalLs ?? 1000) / 50)
const age = (o, now) =>
  o.updatedAt
    ? Math.max(0, Math.round((now - Date.parse(o.updatedAt)) / 60000)) +
      ' min old'
    : 'age unavailable'
function manifest({ s, myMarket, side, elsewhere, step, now }) {
  if (s.docked && !myMarket)
    return step(
      'open-market',
      'info',
      'Open the commodities market',
      'Check local demand and prices first.',
    )
  const ports = new Map(),
    total = s.cargo.reduce((a, c) => a + c.count, 0)
  function add(c, o, local = false) {
    if (!(o.volume > 0 && o.price > 0)) return
    const id = local ? 'here' : o.marketId
    if (!ports.has(id))
      ports.set(id, {
        o,
        local,
        items: [],
        gross: 0,
        filled: 0,
        minutes: local ? 1 : time(o, s.jumpRange),
      })
    const p = ports.get(id),
      qty = Math.min(c.count, o.volume)
    if (p.items.some((i) => i.name === c.name)) return
    p.items.push({ name: c.name, label: c.label, qty, price: o.price })
    p.gross += qty * o.price
    p.filled += qty
  }
  for (const c of s.cargo) {
    const here = myMarket?.items[c.name]
    if (here) add(c, { price: here.sell, volume: here.demand }, true)
    for (const o of side(c.name, 'imports').filter(elsewhere)) add(c, o)
  }
  const here = ports.get('here'),
    away = [...ports.values()]
      .filter((p) => !p.local)
      .sort((a, b) => b.gross / b.minutes - a.gross / a.minutes)
  const best = away[0],
    gain = (best?.gross || 0) - (here?.gross || 0)
  const p =
    here && !(gain >= 50000 && best.gross > here.gross * 1.05) ? here : best
  if (!p)
    return step(
      'nomarket',
      'idle',
      'No confirmed demand nearby',
      total + ' t remain unpriced. Check a station market.',
    )
  const c = p.items[0],
    what = p.items.length === 1 ? c.label : 'mixed cargo'
  const receipt = (x) =>
    credits(x.gross) +
    ' CR · ' +
    x.filled +
    ' of ' +
    total +
    ' t · ' +
    credits(x.gross / x.minutes) +
    ' CR/min est'
  const detail =
    p.items
      .map((x) => x.qty + ' t of ' + x.label + ' at ' + credits(x.price))
      .join(', ') +
    '. ' +
    receipt(p) +
    '. ' +
    (p.filled < total ? total - p.filled + ' t still unpriced. ' : '')
  const items = away
    .filter((x) => x !== p)
    .slice(0, 3)
    .map((x) => ({
      name: x.o.station,
      copy: x.o.system,
      detail: receipt(x) + ' · ' + age(x.o, now),
    }))
  if (p.local)
    return step(
      'sell',
      'go',
      'Sell ' +
        (p.items.length === 1 ? c.qty + ' t of ' + what : 'the listed cargo') +
        ' here',
      detail,
      { items },
    )
  const kind = s.docked ? 'carry' : 'deliver'
  const reason = s.docked
    ? here
      ? credits(gain) + ' more in quoted receipts than here. '
      : 'This station does not buy ' + what + ' at a confirmed volume. '
    : ''
  return step(
    kind,
    'info',
    s.docked
      ? 'Keep the ' + what + ' for ' + p.o.station
      : 'Take the ' + what + ' to ' + p.o.station,
    reason +
      detail +
      p.o.system +
      ', ' +
      p.o.distanceLy +
      ' ly · ' +
      age(p.o, now) +
      '. Confirm demand.',
    { items, copy: p.o.system },
  )
}
module.exports = { manifest, time, age }
