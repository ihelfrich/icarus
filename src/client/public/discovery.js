// First-discovery page: nearby systems with no scan on record, and the directions where the least is scanned.
(() => {
  const base = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const say = (text, bad = false) => { el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : '' }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
  const jumps = n => n == null ? '' : `${n} jump${n === 1 ? '' : 's'}`
  let radius = 60, turn = 0

  // Copies text with the clipboard API where the page has it, and with a hidden text box where it does not
  // (a phone reaching the panel over the home network).
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true } } catch {}
    const box = document.createElement('textarea'); box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
    document.body.append(box); box.select(); box.setSelectionRange(0, text.length)
    let ok = false; try { ok = document.execCommand('copy') } catch {}
    box.remove(); return ok
  }
  function wireCopy(b, text, label) {
    b.type = 'button'; b.title = 'Copy this name'
    b.addEventListener('click', async () => { b.textContent = await copyText(text) ? 'Copied' : 'Copy failed'; setTimeout(() => { b.textContent = label }, 1500) })
    return b
  }
  const copyButton = name => wireCopy(make('button', 'copy', 'Copy name'), name, 'Copy name')

  function card(c) {
    const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div')
    rate.append(make('strong', '', c.kind === 'partial' ? `${c.unscanned} unscanned` : `${c.distanceLy} ly`), make('span', '', c.kind === 'partial' ? `of ${c.bodyCount} bodies` : jumps(c.jumps)))
    const head = make('div'); head.append(make('b', '', c.name), copyButton(c.name)); body.append(head)
    const tags = make('div', 'tags')
    if (c.kind === 'partial') tags.append(make('span', '', `${c.distanceLy} ly`), make('span', '', jumps(c.jumps)))
    tags.append(make('span', '', c.star || 'Star not on record'))
    if (c.kind === 'unsurveyed') tags.append(make('span', c.odds.level === 'good' || c.odds.level === 'notable' ? 'good' : c.odds.level === 'low' ? 'low' : '', c.odds.text))
    body.append(tags); li.append(rate, body); return li
  }

  function near(out) {
    const partial = out.candidates.filter(c => c.kind === 'partial'), open = out.candidates.filter(c => c.kind === 'unsurveyed'), n = out.counts, num = v => v.toLocaleString('en-US')
    el('summary').textContent = `Of the ${num(out.checked)} known systems within ${out.radiusLy} light years, ${num(n.surveyed)} are fully or partly surveyed and ${num(n.loneStars)} are lone stars with nothing to find. Those are left out.${out.truncated ? ' The area holds more systems than one search covers, so the outer edge is not listed.' : ''}`
    el('partial-summary').textContent = partial.length
      ? `${num(n.partial)} systems where someone counted the bodies and left without scanning them all. The planets are known to be there. Nearest first${n.partial > partial.length ? `, first ${partial.length} shown` : ''}.`
      : 'No system in range has a body count on record with bodies still unscanned.'
    el('open-summary').textContent = open.length
      ? `${num(n.unsurveyed)} systems where nobody recorded a body count. Each may hold planets or may be a lone star. Likeliest stars first${n.unsurveyed > open.length ? `, first ${open.length} shown` : ''}.`
      : 'Every system in range has a body count on record.'
    el('partial').replaceChildren(...partial.map(card)); el('open').replaceChildren(...open.map(card))
  }

  function far(out) {
    const list = el('regions'); list.replaceChildren()
    el('far-summary').textContent = 'Sixteen samples around you, 300 and 600 light years out in the galactic plane. Each shows what share of the known systems there has no scan on record. Plot a route to the named system and scan as you go.'
    for (const r of out.regions) {
      if (r.untouchedPct == null) continue
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div')
      rate.append(make('strong', '', `${r.untouchedPct}% untouched`), make('span', '', `${r.known} known systems in the sample`))
      const head = make('div'); head.append(make('b', '', `${r.distanceLy} ly ${r.heading}`)); body.append(head)
      const tags = make('div', 'tags')
      if (r.jumps != null) tags.append(make('span', '', jumps(r.jumps)))
      if (r.target) { const t = make('span', r.targetUntouched ? 'good' : '', `Plot to ${r.target}`); tags.append(t); head.append(copyButton(r.target)) }
      body.append(tags); li.append(rate, body); list.append(li)
    }
    el('notice').textContent = out.notice
  }

  // Your own record comes from the journal, so it loads at once and does not wait for the search.
  function record(log) {
    const t = log.tally, box = (n, label, extra) => { const d = make('div'); d.append(make('strong', '', String(n)), make('span', '', label)); if (extra) d.append(make('span', 'wait', extra)); return d }
    const waiting = k => t[k].pending ? `${t[k].pending} waiting to be sold` : t[k].lost ? `${t[k].lost} lost before selling` : ''
    el('tally').replaceChildren(box(t.discovered.claimed, 'First discoveries', waiting('discovered')), box(t.mapped.claimed, 'First mappings', waiting('mapped')), box(t.footfall, 'First footfalls', ''))
    el('mine-summary').textContent = log.scanned
      ? `From the ${log.scanned} stars and planets in your journal.${log.unsoldSystems ? ` You are carrying unsold first-discovery data from ${log.unsoldSystems} system${log.unsoldSystems === 1 ? '' : 's'}. Sell it at a station before taking risks.` : ''}${log.mine.length ? '' : ' Every one of them had already been discovered by someone else.'}`
      : 'No scans in your journal yet.'
    const word = {claimed: 'yours', pending: 'sell to claim', lost: 'lost'}
    el('mine').replaceChildren(...log.mine.map(b => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', b.type)); body.append(make('b', '', b.body))
      if (b.discovered) tags.append(make('span', b.discovered === 'lost' ? 'low' : 'good', `First discovered: ${word[b.discovered]}`))
      if (b.mapped) tags.append(make('span', b.mapped === 'lost' ? 'low' : 'good', `First mapped: ${word[b.mapped]}`))
      if (b.footfall) tags.append(make('span', 'good', 'First footfall'))
      body.append(tags); li.append(rate, body); return li
    }))
    el('openings-summary').textContent = log.openingCount
      ? `${log.openingCount} world${log.openingCount === 1 ? '' : 's'} you scanned had no mapping or no footfall on record when you were there. Someone else discovered them first, and these marks were still free. Most recent first.`
      : 'Nothing open. Scan planets and any that nobody has mapped or walked on will be listed here.'
    el('openings').replaceChildren(...log.openings.map(o => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags'), head = make('div')
      rate.append(make('strong', '', o.type), make('span', '', o.arrivalLs == null ? '' : `${o.arrivalLs.toLocaleString('en-US')} ls from arrival`))
      head.append(make('b', '', o.body), copyButton(o.system)); body.append(head)
      if (o.open.includes('map')) tags.append(make('span', 'good', 'First mapping open'))
      if (o.open.includes('footfall')) tags.append(make('span', 'good', 'First footfall open'))
      body.append(tags); li.append(rate, body); return li
    }))
  }
  fetch(`${base}/discovery-log`, {cache: 'no-store'}).then(r => r.ok ? r.json() : Promise.reject()).then(record).catch(() => { el('mine-summary').textContent = 'Your record is unavailable right now.' })

  // The naming-gap survey is the slow one, so it runs on its own and fills in when ready.
  let gapTurn = 0
  async function gaps() {
    const mine = ++gapTurn, status = el('gap-status')
    status.textContent = 'Surveying the cubes around you. This takes up to a minute…'; status.dataset.kind = ''; el('gaps').replaceChildren()
    try {
      const r = await fetch(`${base}/boxel-survey?radius=${radius}`, {cache: 'no-store'}), out = await r.json()
      if (mine !== gapTurn) return
      if (!r.ok) throw Error(out.error || 'The survey is unavailable')
      const cells = out.cells.filter(c => c.missing.length).sort((a, b) => b.missing.length - a.missing.length)
      status.textContent = `${out.totalMissing.toLocaleString('en-US')} systems that exist and appear in no database, across ${cells.length} of the ${out.cells.length} cubes surveyed.${out.failed ? ` ${out.failed} cube${out.failed === 1 ? '' : 's'} could not be checked and are left out.` : ''}`
      el('gaps').replaceChildren(...cells.map(c => {
        const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags'), names = make('div', 'names')
        rate.append(make('strong', '', `${c.missing.length} unseen`), make('span', '', `of ${c.highest + 1} or more systems`))
        body.append(make('b', '', c.aliases.map(a => `${a}…`).join('  or  ')))
        tags.append(make('span', 'good', c.stars), make('span', '', `${c.size} ly cube`), make('span', '', `center ${c.distanceLy} ly away`))
        if (c.jumps != null) tags.append(make('span', '', jumps(c.jumps)))
        if (!c.spanshComplete) tags.append(make('span', 'low', 'One database only partly checked'))
        for (const entry of c.names) for (const [i, name] of entry.names.entries()) {
          if (i) names.append(make('span', 'more', 'or'))
          names.append(wireCopy(make('button', '', name), name, name))
        }
        if (c.missing.length > c.names.length) names.append(make('span', 'more', `and ${c.missing.length - c.names.length} more`))
        body.append(tags, names); li.append(rate, body); return li
      }))
      el('gap-notice').textContent = out.notice
    } catch (e) { if (mine === gapTurn) { status.textContent = e.message; status.dataset.kind = 'bad' } }
  }

  async function load() {
    const mine = ++turn; say('Looking for systems nobody has scanned. This takes about 20 seconds…')
    try {
      const r = await fetch(`${base}/first-discovery?radius=${radius}`, {cache: 'no-store'}), out = await r.json()
      if (mine !== turn) return
      if (!r.ok) throw Error(out.error || 'The finder is unavailable')
      el('from').textContent = out.system; near(out); far(out)
      say(`${out.counts.partial} systems with known unscanned bodies and ${out.counts.unsurveyed} unsurveyed systems nearby.`)
    } catch (e) { if (mine === turn) say(e.message, true) }
  }
  for (const b of document.querySelectorAll('[data-radius]')) b.addEventListener('click', () => { radius = Number(b.dataset.radius); for (const x of document.querySelectorAll('[data-radius]')) x.setAttribute('aria-pressed', String(x === b)); load(); gaps() })
  load(); gaps()
})()
