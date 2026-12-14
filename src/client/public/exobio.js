// Exobiology planner page: reads /api/exobio (through the touch gateway) or /cockpit/exobio (on the Mac) and lists the systems worth a landing.
const $ = id => document.getElementById(id)
const api = location.port === '3300' ? '/cockpit/exobio' : '/api/exobio'
const credits = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' billion' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : Math.round(n).toLocaleString('en-US')
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node }
let radius = Number(localStorage.getItem('exobio.radius')) || 60, serial = 0

function bodyRow(system, body) {
  const row = el('div', 'body')
  row.append(el('b', '', body.name.startsWith(system) && body.name.length > system.length ? 'Body ' + body.name.slice(system.length).trim() : body.name))
  row.append(el('span', 'where', [body.type, body.atmosphere, body.gravity != null ? body.gravity + ' g' : null, body.temperature != null ? body.temperature + ' K' : null, body.arrivalLs.toLocaleString('en-US') + ' ls from arrival'].filter(Boolean).join(' · ')))
  const life = el('ul', 'life')
  for (const k of body.known) { const li = el('li', 'known'); li.append(el('span', '', k.name), el('span', '', credits(k.value))); life.append(li) }
  const open = body.signals - body.known.length
  if (open > 0) {
    for (const g of body.likely.slice(0, Math.max(3, open))) { const li = el('li', 'guess'); li.append(el('span', '', 'Possible: ' + g.species.slice(0, 3).join(' or ')), el('span', '', credits(g.value))); life.append(li) }
    if (!body.likely.length) life.append(el('li', 'guess', 'No habitat match in the table for the unexplained signal'))
  }
  row.append(life)
  row.append(el('span', 'range', `${body.signals} biological ${body.signals === 1 ? 'signal' : 'signals'}` + (open > 0 ? ` · ${open} not yet identified · between ${credits(body.floor)} and ${credits(body.best)}` : ' · all identified')))
  return row
}

function render(data) {
  $('from').textContent = data.system || 'your ship'
  const systems = data.systems, total = systems.reduce((n, s) => n + s.typical, 0), bodies = systems.reduce((n, s) => n + s.bodies.length, 0)
  $('summary').textContent = systems.length
    ? `${bodies} landable ${bodies === 1 ? 'body' : 'bodies'} with reported life in ${systems.length} systems within ${data.radiusLy} light-years, worth about ${credits(total)} at base value. Ranked by credits per hour of your time.`
    : `Nobody has reported a landable body with life within ${data.radiusLy} light-years. Widen the radius, or scan the systems around you yourself.`
  const list = $('systems'); list.replaceChildren()
  for (const s of systems.slice(0, 40)) {
    const item = el('li', 'loop'), rate = el('div', 'rate'), legs = el('div')
    rate.append(el('strong', '', credits(s.perHour)), el('span', '', 'per hour, estimated'), el('span', '', `${credits(s.typical)} likely`))
    const head = el('div', 'syshead'); head.append(el('b', '', s.system), Desk.copyButton(s.system)); legs.append(head)
    for (const b of s.bodies) legs.append(bodyRow(s.system, b))
    item.append(rate, legs, el('div', 'meta', `${s.distanceLy} ly away · ${s.jumps} ${s.jumps === 1 ? 'jump' : 'jumps'} · about ${Math.round(s.minutes)} minutes for ${s.signals} ${s.signals === 1 ? 'sample set' : 'sample sets'}` + (s.best > s.typical ? ` · up to ${credits(s.best)}` : '')))
    list.append(item)
  }
  $('notice').textContent = `${data.assumptions.note} ${data.notice} ${data.truncated ? `Showing the nearest ${data.fetched} of ${data.known} reported bodies. ` : ''}Jump range used: ${data.jumpRange ? data.jumpRange.toFixed(1) + ' ly' : '30 ly (no ship reading)'}. ${data.source}.`
}

async function load() {
  const mine = ++serial, status = $('status')
  status.dataset.kind = ''; status.textContent = 'Looking for reported life near your ship…'
  for (const b of document.querySelectorAll('[data-radius]')) b.setAttribute('aria-pressed', String(Number(b.dataset.radius) === radius))
  try {
    const response = await fetch(`${api}?radius=${radius}`, {cache: 'no-store'})
    if (mine !== serial) return
    if (response.status === 401) throw Error('Pairing ended. Scan the QR code on the Mac again.')
    const data = await response.json().catch(() => null)
    if (!response.ok || !data) throw Error((data && data.error) || 'The planner did not answer')
    render(data); status.textContent = `Read ${new Date(data.fetchedAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}.`
  } catch (e) { if (mine === serial) { status.dataset.kind = 'bad'; status.textContent = e.message } }
}
for (const b of document.querySelectorAll('[data-radius]')) b.addEventListener('click', () => { radius = Number(b.dataset.radius); localStorage.setItem('exobio.radius', radius); load() })
if (![30, 60, 100, 200].includes(radius)) radius = 60
Desk.cap($('systems'), 8); Desk.selfRefresh(['exobio.html', 'exobio.js', 'desk.js', 'desk.css'])
load()
