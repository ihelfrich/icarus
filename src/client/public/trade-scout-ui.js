(() => {
  'use strict'
  const el = id => document.getElementById(id)
  const fmt = n => Number.isFinite(n) ? n.toLocaleString() : '—'
  const fields = ['scout-system', 'scout-commodity', 'scout-side', 'scout-radius', 'scout-days', 'scout-volume']
  let last = null
  let lastQuery = ''

  function query() {
    return new URLSearchParams({
      system: el('scout-system').value.trim(),
      commodity: el('scout-commodity').value.trim(),
      side: el('scout-side').value,
      radius: el('scout-radius').value,
      days: el('scout-days').value,
      volume: el('scout-volume').value
    })
  }
  function changed() {
    const stale = Boolean(last && query().toString() !== lastQuery)
    el('scout-results').classList.toggle('query-changed', stale)
    if (stale) window.dispatchEvent(new Event('elite:trade-scout-query-changed'))
    else if (last) window.dispatchEvent(new Event('elite:trade-scout-query-restored'))
    return stale
  }
  function render() {
    const box = el('scout-results')
    box.replaceChildren()
    if (!last) return
    const minPad = Number(el('scout-pad').value)
    const offers = last.offers.filter(x => !minPad || x.pad >= minPad)
    const heading = document.createElement('div')
    heading.className = 'scout-summary'
    heading.textContent = `${offers.length} reported ${last.side === 'imports' ? 'buy' : 'sell'} orders · ${last.radiusLy} ly · reports within ${last.maxDaysAgo} days · checked ${new Date(last.checkedAt).toLocaleString()}${last.truncated ? ' · first 100 offers only' : ''}`
    box.append(heading)
    if (changed()) {
      const warning = document.createElement('p')
      warning.className = 'scout-query-warning'
      warning.textContent = 'Search inputs changed. The results below still belong to the previous lookup; search again to update them.'
      box.append(warning)
    }
    if (!offers.length) {
      const p = document.createElement('p')
      p.className = 'trade-empty'
      p.textContent = 'No reports match these filters. This does not establish that no market exists.'
      box.append(p)
      return
    }
    const shell = document.createElement('div')
    shell.className = 'table-shell'
    const table = document.createElement('table')
    table.className = 'trade-table'
    const head = document.createElement('thead')
    const hr = document.createElement('tr')
    for (const label of ['Station / system', 'Type', 'Pad', 'Ly', 'Arrival · ls', last.side === 'imports' ? 'Station pays · cr' : 'Station charges · cr', last.side === 'imports' ? 'Demand' : 'Stock', 'Reported']) {
      const th = document.createElement('th')
      th.textContent = label
      hr.append(th)
    }
    head.append(hr)
    table.append(head)
    const body = document.createElement('tbody')
    for (const x of offers.slice(0, 40)) {
      const tr = document.createElement('tr')
      const age = x.updatedAt ? Math.max(0, Math.round((Date.now() - Date.parse(x.updatedAt)) / 3600000)) : null
      for (const [i, v] of [`${x.station} / ${x.system}`, x.type || '—', x.pad === 3 ? 'L' : x.pad === 2 ? 'M' : x.pad === 1 ? 'S' : '?', fmt(x.distanceLy), fmt(x.arrivalLs), fmt(x.price), fmt(x.volume), age === null ? 'Unknown' : age + ' h ago'].entries()) {
        const td = document.createElement('td')
        td.textContent = v
        if (i === 0) td.className = 'commodity'
        tr.append(td)
      }
      body.append(tr)
    }
    table.append(body)
    shell.append(table)
    box.append(shell)
    const note = document.createElement('p')
    note.className = 'source-note'
    note.textContent = 'Ardent / EDDN community reports. Prices and volumes may have changed. Landing pad size is reported by the source. Verify the actual station market, route, cargo capacity and legal status in Elite.'
    box.append(note)
  }
  async function search() {
    const params = query()
    if (!params.get('system') || !params.get('commodity')) {
      el('scout-results').textContent = 'Enter a system and commodity.'
      return
    }
    el('scout-results').textContent = 'Checking community market reports…'
    try {
      const response = await fetch('/cockpit/trade-scout?' + params, {cache: 'no-store', signal: AbortSignal.timeout(11000)})
      const data = await response.json()
      if (!response.ok) throw Error(data.error || 'Lookup failed')
      last = data
      lastQuery = params.toString()
      el('scout-results').classList.remove('query-changed')
      render()
      if (query().toString() === lastQuery) window.dispatchEvent(new CustomEvent('elite:trade-scout-result', {detail: data}))
      else window.dispatchEvent(new CustomEvent('elite:trade-scout-error', {detail: 'Search inputs changed during the lookup'}))
    } catch (error) {
      last = null
      lastQuery = ''
      el('scout-results').classList.remove('query-changed')
      el('scout-results').textContent = 'Trade search unavailable: ' + error.message + '. No market inference made.'
      window.dispatchEvent(new CustomEvent('elite:trade-scout-error', {detail: error.message}))
    }
  }
  el('scout-search').addEventListener('click', search)
  el('scout-pad').addEventListener('change', render)
  for (const id of fields) {
    el(id).addEventListener('input', () => { if (last) render() })
    el(id).addEventListener('change', () => { if (last) render() })
  }
})()
