(() => {
  'use strict'
  const el = id => document.getElementById(id)
  const money = n => Number.isFinite(n) ? Math.round(n).toLocaleString() : '—'
  const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  let market = null
  let reports = null
  let selected = ''
  let shipSpace = null

  function availableItems() {
    return market && market.available ? market.items.filter(x => x.buy > 0 && x.stock > 0) : []
  }
  function chooseMarket(data) {
    market = data && data.available ? data : null
    const select = el('run-commodity')
    const previous = select.value || selected
    select.replaceChildren()
    const empty = new Option(market ? 'Choose local commodity' : 'Open a local market', '')
    select.add(empty)
    for (const item of availableItems()) select.add(new Option(`${item.name} · ${money(item.buy)} cr/t`, item.name))
    if (availableItems().some(x => x.name === previous)) select.value = previous
    if (!select.value) selected = ''
    render()
  }
  function ageText(iso) {
    const time = Date.parse(iso || '')
    if (!Number.isFinite(time)) return 'age unknown'
    const hours = Math.max(0, Math.floor((Date.now() - time) / 3600000))
    return hours < 1 ? '<1 h old' : `${hours} h old`
  }
  function text(id, value) { el(id).textContent = value }
  function message(value) { el('run-decision').hidden = true; const box = el('run-results'); box.replaceChildren(); box.textContent = value }
  function render() {
    const commodity = el('run-commodity').value
    const local = availableItems().find(x => x.name === commodity)
    text('run-origin', market ? [market.system, market.station].filter(Boolean).join(' / ') || 'LOCAL MARKET' : 'LOCAL MARKET')
    text('run-origin-price', local ? `${money(local.buy)} cr/t · ${money(local.stock)} t stock · ${ageText(market.observedAt)}` : 'Awaiting price')
    text('run-destination', 'NEARBY BUYERS')
    text('run-destination-price', 'Search to compare')
    text('run-spread', '—')
    el('run-spread').classList.remove('loss')
    el('run-decision').hidden = true
    if (!market) return message('Open a commodity market in Elite to load your station’s purchase price.')
    if (!local) return message('Choose a commodity available for purchase at this station.')
    const tons = Number(el('run-tons').value)
    if (!Number.isInteger(tons) || tons < 1 || tons > 100000) return message('Enter planned cargo between 1 and 100,000 tonnes.')
    if (shipSpace?.live && shipSpace.free !== null && tons > shipSpace.free) return message(`${money(tons)} t exceeds the ${money(shipSpace.free)} t free in the latest live ship status. Adjust planned cargo before comparing buyers.`)
    if (shipSpace?.live && shipSpace.free === null && shipSpace.capacity !== null && tons > shipSpace.capacity) return message(`${money(tons)} t exceeds the ship’s ${money(shipSpace.capacity)} t recorded capacity. Adjust planned cargo before comparing buyers.`)
    if (!reports || reports.side !== 'imports' || key(reports.commodity) !== key(commodity) || key(reports.system) !== key(market.system)) return message('Compare nearby buyers to see reported gross spreads.')
    const pad = Number(el('scout-pad').value)
    const order = el('run-order').value
    const ranked = window.EliteTradeRun.rank(local, reports.offers, tons, pad, order)
    const box = el('run-results'); box.replaceChildren()
    if (!ranked.length) return message('No comparable buyer reports meet these filters. This does not establish that no market exists.')
    const best = ranked[0]
    text('run-destination', `${best.system} / ${best.station}`)
    text('run-destination-price', `${money(best.sell)} cr/t · ${ageText(best.updatedAt)} · ${money(best.distanceLy)} ly`)
    text('run-spread', `${best.spread >= 0 ? '+' : '−'}${money(Math.abs(best.spread))} cr/t`)
    el('run-spread').classList.toggle('loss', best.spread < 0)
    el('run-decision').hidden = false
    text('run-capital', `${money(best.purchaseCost)} cr`)
    text('run-gross', `${best.grossSpread >= 0 ? '+' : '−'}${money(Math.abs(best.grossSpread))} cr`)
    el('run-gross').classList.toggle('loss', best.grossSpread < 0)
    text('run-coverage', `${money(best.executableTons)} / ${money(tons)} t`)
    text('run-coverage-note', best.quantityLimited ? 'Limited by recorded stock or demand' : best.volumeUncertain ? 'Volume estimate; source incomplete' : 'Full planned cargo, not reserved')
    text('run-ages', `${ageText(market.observedAt).replace(' old', '')} / ${ageText(best.updatedAt).replace(' old', '')}`)
    const ages = [market.observedAt, best.updatedAt].map(t => Date.parse(t || ''))
    const stale = ages.some(t => !Number.isFinite(t) || Date.now() - t > 3600000)
    const note = document.createElement('div'); note.className = `run-note${stale ? ' run-stale' : ''}`
    note.textContent = `${ranked.length} comparable reports · sorted within the returned price-ranked sample${reports.truncated ? ' (first 100 only; other buyers may be omitted)' : ''} · local price ${ageText(market.observedAt)} · destination reports vary in age. ${stale ? 'At least one headline price is over an hour old or undated. Verify before buying.' : 'Verify both station prices before buying.'}`
    box.append(note)
    const shell = document.createElement('div'); shell.className = 'table-shell'
    const table = document.createElement('table'); const head = document.createElement('thead'); const hr = document.createElement('tr')
    for (const label of ['Buyer / system', 'Ly', 'Arrival · ls', 'Pays · cr/t', 'Demand · t', 'Run · t', 'Capital · cr', 'Gross spread · cr', 'Age']) { const th = document.createElement('th'); th.textContent = label; hr.append(th) }
    head.append(hr); table.append(head)
    const body = document.createElement('tbody')
    for (const row of ranked.slice(0, 15)) {
      const tr = document.createElement('tr')
      const values = [`${row.station} / ${row.system}`, money(row.distanceLy), money(row.arrivalLs), money(row.sell), money(row.demand), money(row.executableTons), money(row.purchaseCost), `${row.grossSpread >= 0 ? '+' : '−'}${money(Math.abs(row.grossSpread))}`, ageText(row.updatedAt)]
      values.forEach((value, index) => { const td = document.createElement('td'); td.textContent = value; if (index === 7) td.className = row.grossSpread >= 0 ? 'profit' : 'loss'; if (index === 5 && row.quantityLimited) td.title = 'Limited by reported stock or demand'; tr.append(td) })
      body.append(tr)
    }
    table.append(body); shell.append(table); box.append(shell)
    if (ranked.some(x => x.volumeUncertain)) { const p = document.createElement('div'); p.className = 'run-note run-stale'; p.textContent = 'Some reports omit stock or demand; displayed volume is an assumption for those rows.'; box.append(p) }
  }
  el('run-search').addEventListener('click', () => {
    const chosen = el('run-commodity').value
    if (!market || !chosen) return render()
    selected = chosen; reports = null
    el('scout-system').value = market.system || ''
    el('scout-commodity').value = chosen
    el('scout-side').value = 'imports'
    el('scout-volume').value = '1'
    message('Checking community buyer reports…')
    el('scout-search').click()
  })
  el('run-commodity').addEventListener('change', () => { selected = el('run-commodity').value; render() })
  el('run-tons').addEventListener('input', render)
  el('run-order').addEventListener('change', render)
  el('scout-pad').addEventListener('change', render)
  window.addEventListener('elite:local-market', e => chooseMarket(e.detail))
  window.addEventListener('elite:ship-capacity', e => { shipSpace = e.detail; render() })
  window.addEventListener('elite:trade-scout-result', e => { reports = e.detail; render() })
  window.addEventListener('elite:trade-scout-error', e => message(`Buyer reports unavailable: ${e.detail}. No spread inferred.`))
})()
