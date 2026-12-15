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
    let sent = false
    const remote = !['localhost', '127.0.0.1'].includes(location.hostname)
    if (remote) { try { const r = await fetch('/api/clipboard', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text})}); if (r.ok) sent = true } catch {} }
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return sent ? 'mac' : true } } catch {}
    const box = document.createElement('textarea'); box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
    document.body.append(box); box.select(); box.setSelectionRange(0, text.length)
    let ok = false; try { ok = document.execCommand('copy') } catch {}
    box.remove(); return sent ? 'mac' : ok
  }
  function wireCopy(b, text, label) {
    b.type = 'button'; b.title = 'Copy this name'
    b.addEventListener('click', async () => { const done = await copyText(text); b.textContent = done === 'mac' ? 'On the Mac clipboard' : done ? 'Copied' : 'Copy failed'; setTimeout(() => { b.textContent = label }, 1500) })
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
  // The live copilot: what the system you are in holds, refreshed from the journal every few seconds.
  const credits = n => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M cr` : n >= 1000 ? `${Math.round(n / 1000)}k cr` : `${n} cr`
  let liveKey = ''
  function drawLive(s) {
    const key = JSON.stringify(s); if (key === liveKey) return; liveKey = key
    const status = el('live-status')
    if (!s.system) { status.textContent = 'No system recorded yet. Start Elite and the copilot follows along.'; return }
    const verdict = s.verdict === 'untouched' ? 'Arrival star untagged at scan. Confirm each candidate at sale.' : s.verdict === 'visited' ? 'Arrival star previously tagged.' : 'Arrival star not scanned yet.'
    const scans = s.bodyCount == null ? 'Fire the discovery scanner to count the bodies.' : s.remaining ? `${s.remaining} of ${s.bodyCount} bodies still to resolve in the full spectrum scanner.` : `All ${s.bodyCount} bodies scanned.`
    status.textContent = `${s.system}. ${verdict} ${scans}`; status.dataset.kind = s.verdict === 'untouched' ? 'good' : ''
    const box = (value, label) => { const d = make('div', 'box'); d.append(make('strong', '', value), make('span', '', label)); return d }
    el('live-tally').replaceChildren(
      box(credits(s.carrying.value), `unsold data, ${s.carrying.bodies} bodies in ${s.carrying.systems} systems`),
      box(String(s.carrying.firsts), 'scan-time candidates'),
      box(`${s.record.untouched} of ${s.record.tested}`, 'forecast visits with an untagged arrival star'),
      box(s.next ? s.next.name : 'None', s.next ? `next target, ${s.next.starClass || '?'} star${s.next.jumpsLeft ? `, ${jumps(s.next.jumpsLeft)}` : ''}` : 'next target'))
    if (s.next) el('live-tally').lastElementChild.append(copyButton(s.next.name))
    el('from').textContent = s.system
    const todo = s.bodies.filter(b => b.worthMapping || b.bio || b.footfallOpen || !b.isStar)
    el('live-bodies').replaceChildren(...(todo.length ? todo : s.bodies).slice(0, 40).map(b => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), head = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', credits(b.mapValue??b.value)), make('span', '', b.isStar ? 'scanned' : b.mapped ? 'mapped' : 'if mapped'))
      head.append(make('b', '', b.name)); body.append(head)
      tags.append(make('span', '', b.kind + (b.terraformable ? ', terraformable' : '')))
      if (b.first) tags.append(make('span', 'good', 'Discovery candidate'))
      if (b.worthMapping) tags.append(make('span', 'good', 'Worth mapping'))
      if (b.bio) tags.append(make('span', 'good', `${b.bio} biological signal${b.bio === 1 ? '' : 's'}${b.bioValue ? `, about ${credits(b.bioValue)}` : ''}`))
      if(b.genera.length)tags.append(make('span','good',b.genera.join(', ')))
      if(b.conflict)tags.append(make('span','low','Check conflicting signals'))
      if(b.probes)tags.append(make('span','',b.probes.used+' probes · target '+(b.probes.target??'?')))
      if (b.footfallOpen) tags.append(make('span', 'good', 'No prior footfall at scan'))
      else if (b.landable) tags.append(make('span', '', 'Landable'))
      if (!b.isStar) tags.append(make('span', '', `${b.arrivalLs.toLocaleString('en-US')} ls`))
      for (const g of b.species) tags.append(make('span', '', `${g.genus} ${credits(g.value)}`))
      body.append(tags); li.append(rate, body); return li
    }))
  }
  async function live() {
    try { const r = await fetch(`${base}/copilot`, {cache: 'no-store'}); if (r.ok) drawLive(await r.json()) } catch {}
  }
  live(); setInterval(() => { if (!document.hidden) live() }, 4000)

  let gapTurn = 0, scope = 'census'
  const reachTag = s => s.reach === 'certain' ? make('span', 'good', 'Certainly within one jump') : s.reach === 'possible' ? make('span', '', `${s.nearestLy} to ${s.farthestLy} ly, may be one jump`) : make('span', '', `${s.nearestLy} to ${s.farthestLy} ly away`)
  function nameButtons(names) {
    const box = make('div', 'names')
    for (const [i, name] of names.entries()) { if (i) box.append(make('span', 'more', 'or')); box.append(wireCopy(make('button', '', name), name, name)) }
    return box
  }
  // The census: every unseen system within 100 ly, in the order to fly them.
  async function census(mine) {
    const status = el('gap-status')
    status.textContent = 'Asking both databases for every system within 100 light years…'
    const r = await fetch(`${base}/unseen-census`, {cache: 'no-store'}), out = await r.json()
    if (mine !== gapTurn) return
    if (!r.ok) throw Error(out.error || 'The census is unavailable')
    status.textContent = `${out.unseen.toLocaleString('en-US')} systems within ${out.radiusLy} ly that neither database holds, beside ${out.known.toLocaleString('en-US')} known ones. About ${Math.round(out.expectedUntouched)} of them are likely to be truly untouched, because most of the space around you is already on record. ${out.certainOneJump} are certainly one jump from here.`
    const ordered = el('odds-first').checked ? out.run.slice().sort((a, b) => b.odds - a.odds || a.step - b.step) : out.run
    const shown = ordered.slice(0, 120), all = make('li', 'loop cand'), allBody = make('div')
    const copyAll = wireCopy(make('button', 'copy', 'Copy the whole run'), ordered.map(s => s.names.join(' or ')).join('\n'), 'Copy the whole run')
    allBody.append(make('b', '', out.byMass.map(m => `${m.unseen} ${m.stars.toLowerCase()}`).join(', ')), copyAll)
    all.append(make('div', 'rate'), allBody)
    el('gaps').replaceChildren(all, ...shown.map(s => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', `Stop ${s.step}`), make('span', '', s.hopLy ? `about ${s.hopLy} ly on` : 'same cube'))
      tags.append(make('span', s.odds >= 25 ? 'good' : s.odds < 8 ? 'low' : '', `${s.odds}% chance untouched`), make('span', '', s.stars), reachTag(s), make('span', '', `${Math.round(s.knownShare * 100)}% of its cube on record`))
      body.append(nameButtons(s.names), tags); li.append(rate, body); return li
    }))
    if (out.run.length > shown.length) el('gaps').append(make('li', 'empty', `${out.run.length - shown.length} more in the copied run.`))
    el('longshots').replaceChildren(...out.longShots.map(l => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', `${l.known} known`), make('span', '', 'in this cube'))
      tags.append(make('span', '', l.stars), reachTag(l)); body.append(nameButtons(l.names), tags); li.append(rate, body); return li
    }))
    el('longshot-block').hidden = false
    el('gap-notice').textContent = out.notice
  }
  async function gaps() {
    const mine = ++gapTurn, status = el('gap-status')
    el('longshot-block').hidden = true
    el('odds-first-wrap').hidden = scope !== 'census'
    if (scope === 'census') { status.dataset.kind = ''; el('gaps').replaceChildren(); try { await census(mine) } catch (e) { if (mine === gapTurn) { status.textContent = e.message; status.dataset.kind = 'bad' } } return }
    status.textContent = 'Surveying the cubes around you. This takes up to a minute…'; status.dataset.kind = ''; el('gaps').replaceChildren()
    try {
      const r = await fetch(`${base}/boxel-survey?radius=${radius}&scope=${scope}`, {cache: 'no-store'}), out = await r.json()
      if (mine !== gapTurn) return
      if (!r.ok) throw Error(out.error || 'The survey is unavailable')
      const cells = out.cells.filter(c => c.missing.length).sort((a, b) => b.missing.length - a.missing.length)
      const sure = cells.filter(c => c.reach === 'certain').reduce((n, c) => n + c.missing.length, 0)
      status.textContent = (sure ? `${sure} of them certainly within one jump. ` : '') + `${out.totalMissing.toLocaleString('en-US')} systems that exist and appear in no database, across ${cells.length} of the ${out.cells.length} cubes surveyed.${out.failed ? ` ${out.failed} cube${out.failed === 1 ? '' : 's'} could not be checked and are left out.` : ''}`
      el('gaps').replaceChildren(...cells.map(c => {
        const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), tags = make('div', 'tags'), names = make('div', 'names')
        rate.append(make('strong', '', `${c.missing.length} unseen`), make('span', '', `of ${c.highest + 1} or more systems`))
        body.append(make('b', '', c.aliases.map(a => `${a}…`).join('  or  ')))
        tags.append(make('span', 'good', c.stars), make('span', '', `${c.size} ly cube`), make('span', '', c.nearestLy ? `${c.nearestLy} to ${c.farthestLy} ly away` : `you are inside it, far corner ${c.farthestLy} ly`))
        if (c.reach === 'certain') tags.append(make('span', 'good', 'Certainly within one jump'))
        else if (c.reach === 'possible') tags.append(make('span', '', `${c.shareInRange}% of the cube is within one jump`))
        else if (c.jumps != null) tags.append(make('span', '', `about ${jumps(c.jumps)}`))
        if (c.unchecked) tags.append(make('span', 'low', `${c.unchecked} more candidates not yet checked`))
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

  el('odds-first').addEventListener('change', gaps)

  // The guide: one best next step, read from the journal and the unseen census. It advises and never flies.
  let guideKey = '', guideVoice = false, lastSpoken = ''
  try { guideVoice = localStorage.getItem('discovery-voice') === 'on' } catch {}
  function speak(text) { if (!guideVoice || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u) }
  function showVoice() { const b = el('g-voice'); b.textContent = guideVoice ? 'Voice on' : 'Voice off'; b.setAttribute('aria-pressed', String(guideVoice)) }
  el('g-voice').addEventListener('click', () => { guideVoice = !guideVoice; try { localStorage.setItem('discovery-voice', guideVoice ? 'on' : 'off') } catch {}; showVoice(); if (guideVoice) speak('Voice on.'); else if ('speechSynthesis' in window) speechSynthesis.cancel() })
  showVoice()
  function drawGuide(g) {
    const s = g.step, key = JSON.stringify([g.system, s]); if (key === guideKey) return
    guideKey = key
    const box = el('guide'); box.dataset.level = s.level; box.dataset.kind = s.kind
    el('g-eyebrow').textContent = s.level === 'untouched' ? 'Untagged arrival star at scan' : s.kind === 'wait' ? 'Guide' : 'Do this next'
    el('g-title').textContent = s.title; el('g-text').textContent = s.text
    const copy = el('g-copy'); copy.hidden = !s.copy
    if (s.copy) { const fresh = wireCopy(make('button', 'copy big', 'Copy name'), s.copy, 'Copy name'); fresh.id = 'g-copy'; copy.replaceWith(fresh) }
    el('g-items').replaceChildren(...s.items.map(i => { const li = make('li'); li.append(make('b', '', i.name), make('span', '', i.detail)); if (i.copy) li.append(copyButton(i.copy)); return li }))
    el('g-items-head').hidden = !s.items.length; el('g-items-head').textContent = s.kind === 'map' ? 'Worth mapping here' : 'Or try'
    el('g-notes').replaceChildren(...s.notes.map(n => make('li', n.kind, n.text)))
    if (g.health?.live && s.kind !== 'wait' && s.kind !== 'survey'&&s.title!==lastSpoken) speak(s.title);lastSpoken=s.title
  }
  async function pollGuide() {
    try {const r=await fetch(base+'/guide',{cache:'no-store',signal:AbortSignal.timeout(4500)});if(!r.ok)throw Error();drawGuide(await r.json())} catch {drawGuide({step:{kind:'wait',level:'idle',title:'Guidance paused',text:'Reconnect to the Mac.',items:[],notes:[]}})}
  }
  pollGuide(); setInterval(() => { if (!document.hidden) pollGuide() }, 3000)

  // The frontier: which direction to fly so that missing systems are likely to be untouched.
  let frontierBusy = false
  async function frontier() {
    if (frontierBusy) return; frontierBusy = true
    const status = el('frontier-status'); status.textContent = 'Sampling thirty places around you…'; status.dataset.kind = ''; el('frontier').replaceChildren()
    try {
      const r = await fetch(`${base}/frontier`, {cache: 'no-store'}), out = await r.json()
      if (!r.ok) throw Error(out.error || 'The frontier map is unavailable')
      const best = out.regions.find(x => x.odds != null && !x.locked && !x.thin) || out.regions[0]
      status.textContent = `Where you are, ${Math.round(out.here.share * 100)}% of systems are on record and a missing one has about a ${out.here.odds}% chance of being untouched. The best solid direction is ${best.distanceLy.toLocaleString('en-US')} ly ${best.heading}, at about ${best.odds}%.`
      el('frontier').replaceChildren(...out.regions.map(x => {
        const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), head = make('div'), tags = make('div', 'tags')
        rate.append(make('strong', '', x.odds == null ? 'No figure' : `${x.odds}%`), make('span', '', x.odds == null ? 'nothing on record' : 'chance untouched'))
        head.append(make('b', '', `${x.distanceLy.toLocaleString('en-US')} ly ${x.heading}`)); if (x.target) head.append(copyButton(x.target)); body.append(head)
        if (x.target) tags.append(make('span', '', `Plot to ${x.target}`))
        if (x.jumps != null) tags.append(make('span', '', `about ${jumps(x.jumps)}`))
        if (x.share != null) tags.append(make('span', '', `${Math.round(x.share * 100)}% on record`))
        tags.append(make('span', '', `${x.known.toLocaleString('en-US')} known systems in the sample`))
        if (x.locked) tags.append(make('span', 'low', 'Permit-locked space'))
        else if (x.thin && x.odds != null) tags.append(make('span', 'low', 'Thin space, figure less certain'))
        body.append(tags); li.append(rate, body); return li
      }))
      el('frontier-notice').textContent = out.notice
    } catch (e) { status.textContent = e.message; status.dataset.kind = 'bad' }
    frontierBusy = false
  }
  el('frontier-go').addEventListener('click', frontier)

  // Long lists show twenty rows and grow on request, so nothing below them is pushed out of reach.
  const CAP = 20
  function capList(ol) {
    ol.querySelector(':scope > .more-row')?.remove()
    const rows = [...ol.children]; let shown = CAP
    if (rows.length <= CAP) { rows.forEach(r => { r.hidden = false }); return }
    const more = make('li', 'more-row'), b = make('button', '', ''); b.type = 'button'; more.append(b)
    const apply = () => { rows.forEach((r, i) => { r.hidden = i >= shown }); const left = rows.length - shown; if (left > 0) b.textContent = `Show ${Math.min(CAP, left)} more (${left} left)`; else more.remove() }
    b.addEventListener('click', () => { shown += CAP; watch(ol, false); apply(); watch(ol, true) })
    ol.append(more); apply()
  }
  const watchers = new Map()
  function watch(ol, on) { const w = watchers.get(ol); if (on) w.observe(ol, {childList: true}); else w.disconnect() }
  for (const ol of document.querySelectorAll('ol.loops')) { watchers.set(ol, new MutationObserver(() => { watch(ol, false); capList(ol); watch(ol, true) })); watch(ol, true) }

  // One section on screen at a time, chosen from the bar that stays at the top.
  const panels = [...document.querySelectorAll('[data-view-panel]')], tabs = [...document.querySelectorAll('.views button')]
  let frontierRan = false
  function show(name, scroll = true) {
    if (!panels.some(v => v.dataset.viewPanel === name)) name = 'now'
    for (const v of panels) v.hidden = v.dataset.viewPanel !== name
    for (const t of tabs) { const on = t.dataset.view === name; t.setAttribute('aria-pressed', String(on)); if (on) t.scrollIntoView({block: 'nearest', inline: 'center'}) }
    try { localStorage.setItem('discovery-view', name) } catch {}
    if (name === 'frontier' && !frontierRan) { frontierRan = true; frontier() }
    if (scroll) window.scrollTo(0, 0)
  }
  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.view))
  let stored = null; try { stored = localStorage.getItem('discovery-view') } catch {}
  show(stored || 'now', false)

  // The app keeps this page open for days. When a newer build is served, load it, so an update is never invisible.
  let build = null
  async function checkBuild() {
    try {
      const tags = await Promise.all(['/discovery.html', '/discovery.js', '/discovery.css'].map(async f => (await fetch(f, {method: 'HEAD', cache: 'no-store'})).headers.get('etag')))
      const now = tags.join('|'); if (build && now !== build) location.reload(); build = now
    } catch {}
  }
  checkBuild(); setInterval(checkBuild, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBuild() })
  for (const b of document.querySelectorAll('[data-scope]')) b.addEventListener('click', () => { scope = b.dataset.scope; for (const x of document.querySelectorAll('[data-scope]')) x.setAttribute('aria-pressed', String(x === b)); gaps() })

  // Rare stars: nearest of the chosen type, with how much of each system is still unscanned.
  const STAR_TYPES = [['blackholes', 'Black holes'], ['neutron', 'Neutron stars'], ['whitedwarfs', 'White dwarfs'], ['wolfrayet', 'Wolf-Rayet'], ['carbon', 'Carbon stars'], ['ostars', 'O-type giants'], ['supergiants', 'Supergiants'], ['herbig', 'Herbig Ae/Be']]
  let starTurn = 0, starData = null
  function drawStars() {
    if (!starData) return
    const only = el('stars-open').checked, rows = starData.stars.filter(s => !only || s.state === 'partial' || s.state === 'unsurveyed')
    el('star-status').textContent = `${starData.known >= 10000 ? 'More than 10,000' : starData.known.toLocaleString('en-US')} ${starData.label.toLowerCase()} on record galaxy-wide. The nearest ${starData.stars.length} systems: ${starData.counts.partial} with bodies still unscanned, ${starData.counts.unsurveyed} with no full body count, ${starData.counts.complete} fully scanned.`
    el('stars').replaceChildren(...rows.map(s => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), head = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', `${s.distanceLy.toLocaleString('en-US')} ly`), make('span', '', jumps(s.jumps)))
      head.append(make('b', '', s.system), copyButton(s.system)); body.append(head)
      tags.append(make('span', '', s.subtype)); for (const a of s.also) tags.append(make('span', '', `also ${a}`))
      tags.append(make('span', '', s.mainStar ? 'Arrival star' : s.arrivalLs == null ? 'Companion star' : `${s.arrivalLs.toLocaleString('en-US')} ls from arrival`))
      tags.append(s.state === 'partial' ? make('span', 'good', `${s.unscanned} of ${s.bodyCount} bodies unscanned`) : s.state === 'unsurveyed' ? make('span', 'good', 'No full body count on record') : s.state === 'complete' ? make('span', 'low', `All ${s.bodyCount} bodies scanned`) : make('span', 'low', 'Survey state unknown'))
      body.append(tags); li.append(rate, body); return li
    }))
  }
  async function stars(type) {
    const mine = ++starTurn; el('star-status').textContent = 'Searching…'; el('star-status').dataset.kind = ''; el('stars').replaceChildren()
    try {
      const r = await fetch(`${base}/star-search?type=${type}`, {cache: 'no-store'}), out = await r.json()
      if (mine !== starTurn) return
      if (!r.ok) throw Error(out.error || 'The search is unavailable')
      starData = out; drawStars()
    } catch (e) { if (mine === starTurn) { el('star-status').textContent = e.message; el('star-status').dataset.kind = 'bad' } }
  }
  for (const [type, label] of STAR_TYPES) {
    const b = make('button', '', label); b.type = 'button'; b.setAttribute('aria-pressed', 'false')
    b.addEventListener('click', () => { for (const x of el('star-types').children) x.setAttribute('aria-pressed', String(x === b)); stars(type) })
    el('star-types').append(b)
  }
  el('stars-open').addEventListener('change', drawStars)

  fetch(`${base}/locked-systems`, {cache: 'no-store'}).then(async r => { const out = await r.json(); if (!r.ok) throw Error(out.error || 'Unavailable'); return out }).then(out => {
    const open = out.systems.filter(s => s.unexplained)
    el('locked-status').textContent = `${out.total.toLocaleString('en-US')} permit-locked systems are on record. Of the ${out.systems.length} nearest you, ${open.length} have no population and no known permit.`
    el('locked').replaceChildren(...out.systems.map(s => {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div'), head = make('div'), tags = make('div', 'tags')
      rate.append(make('strong', '', `${s.distanceLy.toLocaleString('en-US')} ly`), make('span', '', jumps(s.jumps)))
      head.append(make('b', '', s.name), copyButton(s.name)); body.append(head)
      tags.append(s.unexplained ? make('span', 'good', 'No population, no known permit') : make('span', 'low', s.population ? `Inhabited, ${s.population.toLocaleString('en-US')} people` : 'Permit is known'))
      body.append(tags); li.append(rate, body); return li
    }))
  }).catch(e => { el('locked-status').textContent = e.message; el('locked-status').dataset.kind = 'bad' })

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
