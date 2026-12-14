// Hauler page: which cargo ship the commander can afford, and the trade loops that pay it best per hour.
(() => {
  const base = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const millions = n => `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} million`
  const credits = n => Number(n).toLocaleString('en-US')
  const say = (text, bad = false) => { el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : '' }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
  const state = {ship: '', where: 'bubble', days: 3, owned: false}
  const age = iso => { const h = (Date.now() - Date.parse(iso)) / 36e5; return !Number.isFinite(h) ? 'unknown age' : h < 1 ? 'under an hour old' : h < 48 ? `${Math.round(h)} hours old` : `${Math.round(h / 24)} days old` }
  const place = o => `${o.station}, ${o.system}`
  const stop = (text, system) => { const span = make('span', '', text); span.append(Desk.copyButton(system, 'Copy system')); return span }

  function ships(plan) {
    const box = el('ships'); box.replaceChildren()
    for (const s of plan.recommendation.ships) {
      const b = make('button', 'ship'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(s.id === plan.ship.id)); b.dataset.afford = String(s.affordable)
      if (plan.recommendation.pick && s.id === plan.recommendation.pick.id) b.append(make('span', 'tag', 'Best you can afford'))
      b.append(make('strong', '', s.name), make('small', '', `${s.cargo} tons · ${s.pad === 3 ? 'large' : 'medium'} pad · about ${s.ladenJumpLy} ly loaded`),
        make('small', '', `${millions(s.cost)} fitted for cargo`))
      if (s.why) b.append(make('small', 'why', s.why)); else if (s.note) b.append(make('small', '', s.note))
      b.addEventListener('click', () => { state.ship = s.id; load(); Desk.show('loops') })
      box.append(b)
    }
    const p = plan.recommendation.pick
    el('pick').textContent = p ? `With ${credits(plan.credits)} credits, the biggest hold you can buy and still keep insurance and a full load of working cash is the ${p.name}: ${p.cargo} tons for about ${millions(p.cost)}, leaving ${millions(p.cashAfter)}.`
      : plan.credits == null ? 'Your credit balance could not be read. Start Elite so its status file is written.' : 'No cargo ship fits your credits yet with insurance and working cash kept back.'
  }

  function loops(plan) {
    const list = el('loops'); list.replaceChildren()
    el('cash').textContent = `${plan.ship.name}, ${plan.ship.cargo} tons, with ${millions(plan.cash)} credits of trading cash${state.owned ? '' : ' after buying it'}.`
    if (!plan.loops.length) list.append(make('li', 'loop', state.where === 'here' ? 'No two-way loops with recent prices within 250 light years of your ship. Try the Bubble.' : 'No two-way loops with prices this recent. Try a longer price age.'))
    for (const l of plan.loops) {
      const li = make('li', 'loop'), rate = make('div', 'rate')
      rate.append(make('strong', '', `${(l.perHour / 1e6).toFixed(1)} M / hour`), make('span', '', `${(l.profit / 1e6).toFixed(1)} M per round trip`), make('span', '', `about ${l.minutes} minutes, ${l.jumpsEachWay} jump${l.jumpsEachWay === 1 ? '' : 's'} each way`))
      const legs = make('div')
      for (const [label, g] of [['Out', l.out], ['Back', l.back]]) {
        const d = make('div', 'leg')
        d.append(make('i', '', label), make('b', '', `${g.tonnes} t of ${g.name}`), make('i', '', 'Buy'), stop(`${place(g.seller)} at ${credits(g.seller.price)}`, g.seller.system),
          make('i', '', 'Sell'), stop(`${place(g.buyer)} at ${credits(g.buyer.price)}, ${Math.round(g.buyer.arrivalLs ?? 0).toLocaleString('en-US')} ls from the star`, g.buyer.system))
        legs.append(d)
      }
      const limit = l.limitedBy === 'cash' ? 'Your cash limits the load.' : l.limitedBy === 'market' ? 'Stock or demand limits one leg.' : 'Full hold both ways.'
      li.append(rate, legs, make('div', 'meta', `${l.betweenLy} ly apart · needs ${millions(l.capital)} to fill · ${limit} Oldest price is ${age(l.olderQuoteAt)}.`))
      list.append(li)
    }
    el('notice').textContent = plan.notice
  }

  let turn = 0
  async function load() {
    const mine = ++turn; say('Ranking loops…')
    try {
      const q = new URLSearchParams({where: state.where, days: String(state.days)}); if (state.ship) q.set('ship', state.ship); if (state.owned) q.set('owned', '1')
      const r = await fetch(`${base}/hauler?${q}`, {cache: 'no-store'}), plan = await r.json()
      if (mine !== turn) return
      if (!r.ok) throw Error(plan.error || 'The trade desk is unavailable')
      el('credits').textContent = plan.credits == null ? 'unknown' : credits(plan.credits)
      state.ship = plan.ship.id; ships(plan); loops(plan); say(`${plan.loops.length} loop${plan.loops.length === 1 ? '' : 's'} ranked by profit per hour.`)
    } catch (e) { if (mine === turn) say(e.message, true) }
  }
  for (const b of document.querySelectorAll('[data-where]')) b.addEventListener('click', () => { state.where = b.dataset.where; for (const x of document.querySelectorAll('[data-where]')) x.setAttribute('aria-pressed', String(x === b)); load() })
  for (const b of document.querySelectorAll('[data-days]')) b.addEventListener('click', () => { state.days = Number(b.dataset.days); for (const x of document.querySelectorAll('[data-days]')) x.setAttribute('aria-pressed', String(x === b)); load() })
  el('owned').addEventListener('change', e => { state.owned = e.target.checked; load() })
  el('change-ship').addEventListener('click', () => Desk.show('ship'))
  // The first visit after this view was added opens on it, so it is not missed behind a remembered choice.
  try { if (!localStorage.getItem('hauler-now-seen')) { localStorage.setItem('hauler-now-seen', '1'); localStorage.removeItem('desk-view' + location.pathname) } } catch {}
  Desk.guide({url: `${base}/trade-guide`, box: el('guide'), voiceKey: 'hauler-voice',
    heads: {land: 'Cleared to dock', denied: 'Docking', request: 'At the station', sell: 'Docked. Do this next', buy: 'Docked. Do this next', carry: 'Docked. Do this next', leave: 'Docked', 'open-market': 'Docked. Do this next'}})
  async function nowShip() { try { const r = await fetch(`${base}/trade-guide`, {cache: 'no-store'}); if (!r.ok) return; const g = await r.json(); el('now-ship').textContent = g.ship == null ? 'No ship on record yet.' : `Flying a ship with ${g.cargoCapacity} t of cargo space${g.docked ? `, docked at ${g.docked.station}` : `, in ${g.system}`}${g.cargo.length ? `, carrying ${g.cargo.map(c => `${c.count} t of ${c.label}`).join(', ')}` : ', hold empty'}.` } catch {} }
  nowShip(); setInterval(() => { if (!document.hidden) nowShip() }, 6000)
  Desk.views('now'); Desk.cap(el('loops'), 6); Desk.selfRefresh(['/hauler.html', '/hauler.js', '/desk.js', '/desk.css'])
  load()
})()
