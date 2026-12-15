// Colony page: the rules, the commander's construction sites, and the empty systems in claim range.
(() => {
  const base = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const num = n => Number(n).toLocaleString('en-US')
  const say = (text, bad = false) => { el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : '' }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
  const days = iso => { const d = (Date.parse(iso) - Date.now()) / 864e5; return d < 0 ? 'passed' : d < 2 ? `${Math.round(d * 24)} hours left` : `${Math.floor(d)} days left` }

  function rules(r) {
    el('rules').replaceChildren(...[
      `The system must be empty and within ${r.claimRangeLy} light years of a populated system. You claim it at a colonisation contact in a starport.`,
      `After you pay, you have ${r.beaconHours} hours to fly there and deploy the beacon.`,
      `The first port must be finished within about ${r.primaryPortWeeks} weeks or the claim and everything delivered is lost. Later buildings have no deadline.`,
      `You can hold one unfinished claim at a time. ${r.claimCost}`,
    ].map(t => make('li', '', t)))
  }

  function building(plan) {
    const claims = el('claims'), depots = el('depots'); claims.replaceChildren(); depots.replaceChildren()
    if (!plan.claims.length && !plan.depots.length) {
      claims.append(make('p', 'empty', 'Your journal shows no claim yet. Once you claim a system and dock at its colonisation ship, this section lists every good it still needs, the nearest market that sells each one, and how many trips are left.'))
      return
    }
    for (const c of plan.claims) claims.append(make('p', 'lede', `${c.system}: claimed. ${c.beaconDeployedAt ? 'Beacon deployed.' : 'Beacon not deployed yet.'} First port deadline is about ${new Date(c.portDeadline).toLocaleDateString('en-US', {month: 'long', day: 'numeric'})} (${days(c.portDeadline)}).`))
    for (const d of plan.depots) {
      const box = make('div', 'depot')
      box.append(make('h3', '', `${d.station || 'Construction site'}${d.system ? ', ' + d.system : ''}`))
      const bar = make('progress'); bar.max = 100; bar.value = d.progressPct; bar.setAttribute('aria-label', 'Construction progress'); box.append(bar)
      box.append(make('p', 'lede', d.complete ? 'Construction is complete.' : d.failed ? 'Construction failed.' :
        `${d.progressPct}% built. ${num(d.remainingTonnes)} of ${num(d.requiredTonnes)} tons still to deliver: ${d.plan.trips} trip${d.plan.trips === 1 ? '' : 's'} in the ${plan.ship.name}, about ${num(d.plan.cost)} credits for quoted stock.${d.plan.unsourced ? ` ${d.plan.unsourced} good${d.plan.unsourced === 1 ? ' has' : 's have'} no known seller nearby.` : ''}`))
      if (d.plan.items.length) {
        const wrap = make('div', 'wrap'), table = make('table', 'needs'), head = make('tr')
        for (const h of ['Good', 'Tons left', 'Nearest seller', 'Price']) head.append(make('th', '', h))
        table.append(head)
        for (const i of d.plan.items) {
          const tr = make('tr')
          tr.append(make('td', '', i.name), make('td', 'n', num(i.remaining)),
            make('td', i.seller ? '' : 'warn', i.seller ? `${i.seller.station}, ${i.seller.system} · ${i.seller.distanceLy} ly · load ${i.load} t${i.unpriced?' · '+i.unpriced+' t unpriced':''}` : 'No seller in the price book'),
            make('td', 'n', i.seller ? num(i.seller.price) : ''))
          table.append(tr)
        }
        wrap.append(table); box.append(wrap)
      }
      depots.append(box)
    }
  }

  function candidates(plan) {
    const list = el('candidates'); list.replaceChildren()
    el('summary').textContent = plan.candidates.length ? `${plan.inRange} empty system${plan.inRange === 1 ? '' : 's'} within ${plan.rules.claimRangeLy} light years of ${plan.anchor}. Systems with more bodies come first, because each body is a place to build.`
      : `No empty system within ${plan.rules.claimRangeLy} light years of ${plan.anchor}. Try a system at the edge of settled space.`
    for (const c of plan.candidates) {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div')
      rate.append(make('strong', '', `${c.bodyCount} bod${c.bodyCount === 1 ? 'y' : 'ies'}`), make('span', '', `${c.distanceLy} ly from ${plan.anchor}`))
      const head = make('div', 'syshead'); head.append(make('b', '', c.name), Desk.copyButton(c.name)); body.append(head)
      const tags = make('div', 'tags')
      for (const h of c.highlights) tags.append(make('span', 'good', h))
      tags.append(make('span', '', `${c.stars} star${c.stars === 1 ? '' : 's'}, ${c.planets} planet${c.planets === 1 ? '' : 's'}`))
      if (c.primaryStar) tags.append(make('span', '', `${c.primaryStar}${c.scoopable ? ' · can refuel' : ' · no refueling'}`))
      tags.append(make('span', '', c.nearestSupplierLy == null ? 'No large-pad market within 60 ly' : `Large-pad market ${c.nearestSupplierLy} ly away in ${c.supplier}`))
      body.append(tags); li.append(rate, body); list.append(li)
    }
    el('notice').textContent = plan.notice
  }

  let turn = 0
  async function load(anchor) {
    const mine = ++turn; say('Looking for systems you can claim…')
    try {
      const q = new URLSearchParams(); if (anchor) q.set('anchor', anchor)
      const r = await fetch(`${base}/colony?${q}`, {cache: 'no-store'}), plan = await r.json()
      if (mine !== turn) return
      if (!r.ok) throw Error(plan.error || 'The colony planner is unavailable')
      el('credits').textContent = plan.credits == null ? 'unknown' : num(plan.credits)
      el('anchor').value = plan.anchor; rules(plan.rules); building(plan); candidates(plan)
      say(`${plan.candidates.length} claimable system${plan.candidates.length === 1 ? '' : 's'} listed.`)
    } catch (e) { if (mine === turn) say(e.message, true) }
  }
  el('anchor-form').addEventListener('submit', e => { e.preventDefault(); load(el('anchor').value.trim()) })
  el('here').addEventListener('click', () => load(''))
  Desk.views('where'); Desk.cap(el('candidates'), 10); Desk.selfRefresh(['/colony.html', '/colony.js', '/desk.js', '/desk.css'])
  load('')
})()
