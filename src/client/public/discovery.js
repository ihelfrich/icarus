// First-discovery page: nearby systems with no scan on record, and the directions where the least is scanned.
(() => {
  const base = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const say = (text, bad = false) => { el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : '' }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
  const jumps = n => n == null ? '' : `${n} jump${n === 1 ? '' : 's'}`
  let radius = 60, turn = 0

  // The name goes to the clipboard so it can be pasted into the galaxy map's search box.
  function copyButton(name) {
    const b = make('button', 'copy', 'Copy name'); b.type = 'button'
    if (!navigator.clipboard) { b.hidden = true; return b }   // phones on the home network have no clipboard access
    b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(name); b.textContent = 'Copied' } catch { b.textContent = 'Copy failed' } setTimeout(() => { b.textContent = 'Copy name' }, 2000) })
    return b
  }

  function near(out) {
    const list = el('candidates'); list.replaceChildren()
    el('summary').textContent = out.candidates.length
      ? `${out.candidates.length} of the ${out.checked.toLocaleString('en-US')} known systems within ${out.radiusLy} light years have no scan on record beyond the arrival star.${out.truncated ? ' The area holds more systems than one search covers, so the outer edge is not listed.' : ''}`
      : `All ${out.checked.toLocaleString('en-US')} known systems within ${out.radiusLy} light years have scans on record. Look at the regions below.`
    for (const c of out.candidates) {
      const li = make('li', 'loop cand'), rate = make('div', 'rate'), body = make('div')
      rate.append(make('strong', '', `${c.distanceLy} ly`), make('span', '', jumps(c.jumps)))
      const head = make('div'); head.append(make('b', '', c.name), copyButton(c.name)); body.append(head)
      const tags = make('div', 'tags')
      tags.append(make('span', c.kind === 'unscanned' ? 'good' : '', c.kind === 'unscanned' ? 'Nothing on record' : 'Only the arrival star on record, so planets are unclaimed or there are none'))
      if (c.star) tags.append(make('span', '', c.star))
      tags.append(make('span', c.odds.level === 'good' || c.odds.level === 'notable' ? 'good' : c.odds.level === 'low' ? 'low' : '', c.odds.text))
      body.append(tags); li.append(rate, body); list.append(li)
    }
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

  async function load() {
    const mine = ++turn; say('Looking for systems nobody has scanned. This takes about 20 seconds…')
    try {
      const r = await fetch(`${base}/first-discovery?radius=${radius}`, {cache: 'no-store'}), out = await r.json()
      if (mine !== turn) return
      if (!r.ok) throw Error(out.error || 'The finder is unavailable')
      el('from').textContent = out.system; near(out); far(out)
      say(`${out.candidates.length} untouched system${out.candidates.length === 1 ? '' : 's'} nearby, ${out.regions.length} regions sampled.`)
    } catch (e) { if (mine === turn) say(e.message, true) }
  }
  for (const b of document.querySelectorAll('[data-radius]')) b.addEventListener('click', () => { radius = Number(b.dataset.radius); for (const x of document.querySelectorAll('[data-radius]')) x.setAttribute('aria-pressed', String(x === b)); load() })
  load()
})()
