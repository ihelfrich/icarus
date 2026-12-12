(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = value => Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '—'
  let snapshot = null, autoOrigin = '', wasAvailable = false, busy = false, runTouched = false, lastMarketKey = '', currentSystem = '', page = 0
  const pageSize = 30
  function renderTable() {
    if (!snapshot) return
    const query = $('search').value.trim().toLowerCase(), sort = $('sort').value
    const items = snapshot.items.filter(item => `${item.name} ${item.category}`.toLowerCase().includes(query))
    if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name))
    else items.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || a.name.localeCompare(b.name))
    $('count').textContent = fmt(items.length)
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
    page = Math.min(page, totalPages - 1)
    $('market-page').textContent = `${items.length ? page + 1 : 0} / ${items.length ? totalPages : 0} · ${fmt(items.length)} matching`
    $('market-prev').disabled = page === 0
    $('market-next').disabled = page >= totalPages - 1 || !items.length
    const body = $('rows'); body.replaceChildren()
    if (!items.length) {
      const tr = document.createElement('tr'), td = document.createElement('td')
      td.colSpan = 7; td.className = 'trade-empty'; td.textContent = 'No commodities match this search.'; tr.append(td); body.append(tr); return
    }
    const fragment = document.createDocumentFragment()
    for (const item of items.slice(page * pageSize, (page + 1) * pageSize)) {
      const tr = document.createElement('tr')
      for (const [index, value] of [item.name, item.category, fmt(item.buy), fmt(item.sell), fmt(item.stock), fmt(item.demand), fmt(item.mean)].entries()) {
        const td = document.createElement('td'); td.textContent = value
        if (index === 0) td.className = 'commodity'
        if (index === 3 && item.sell > 0) td.className = 'positive'
        tr.append(td)
      }
      fragment.append(tr)
    }
    body.append(fragment)
  }
  function setOrigin(system) {
    if (!system) return
    const field = $('scout-system')
    if (!field.value || field.value === autoOrigin) {
      if (field.value !== system) { field.value = system; field.dispatchEvent(new Event('change')) }
      autoOrigin = system
    }
  }
  function setShipCapacity(state) {
    const capacity = state?.cargoCapacity, used = state?.status?.Cargo
    const live = state?.sessionLoaded === true
    const free = live && Number.isFinite(capacity) && Number.isFinite(used) ? Math.max(0, capacity - used) : null
    window.dispatchEvent(new CustomEvent('elite:ship-capacity', {detail: {capacity: Number.isFinite(capacity) ? capacity : null, free, live}}))
    if (!Number.isFinite(capacity) || capacity <= 0) { $('run-capacity').textContent = 'Ship cargo capacity unavailable; enter a planned amount'; return }
    $('run-capacity').textContent = !live ? `Last recorded ${fmt(capacity)} t capacity · Elite offline; enter planned cargo` : free === null ? `${fmt(capacity)} t capacity · occupied space unavailable` : `${fmt(free)} t free of ${fmt(capacity)} t · live status`
    if (free > 0 && !runTouched && $('run-tons').value !== String(free)) { $('run-tons').value = String(free); $('run-tons').dispatchEvent(new Event('input')) }
  }
  function renderContours(items) {
    const candidates = items.filter(item => item.stock >= 100 && item.buy > 0 && item.mean > item.buy)
      .sort((a, b) => (b.mean - b.buy) - (a.mean - a.buy) || a.name.localeCompare(b.name)).slice(0, 4)
    const region = $('price-contours'), rows = $('contour-rows')
    region.hidden = !candidates.length
    rows.replaceChildren()
    for (const item of candidates) {
      const button = document.createElement('button')
      button.type = 'button'; button.className = 'contour-row'
      button.setAttribute('aria-label', `${item.name}: local ask ${fmt(item.buy)} credits per tonne, ${fmt(item.mean - item.buy)} below galactic average. Compare buyers.`)
      const top = document.createElement('span'); top.className = 'contour-row-head'
      const name = document.createElement('strong'); name.textContent = item.name
      const gap = document.createElement('b'); gap.textContent = `−${fmt(item.mean - item.buy)}`
      top.append(name, gap)
      const rail = document.createElement('span'); rail.className = 'contour-rail'
      const fill = document.createElement('i'); fill.style.width = `${Math.max(6, Math.min(100, item.buy / item.mean * 100))}%`
      rail.append(fill)
      button.append(top, rail)
      button.addEventListener('click', () => {
        $('run-panel').open = true
        $('run-commodity').value = item.name
        $('run-commodity').dispatchEvent(new Event('change'))
        $('run-panel').scrollIntoView({behavior: 'smooth', block: 'start'})
      })
      rows.append(button)
    }
  }
  function renderMarket(data) {
    window.dispatchEvent(new CustomEvent('elite:local-market', {detail: data}))
    const available = Boolean(data.available)
    $('notice').classList.toggle('available', available)
    $('local-instruction').hidden = available
    if (!available) {
      snapshot = null; wasAvailable = false; lastMarketKey = ''; $('price-contours').hidden = true
      $('notice').textContent = `${data.reason || 'No station market export.'} Nearby community search is available above.`
      $('station').textContent = 'No local station price sheet'
      $('count').textContent = '—'; $('age').textContent = '—'; $('market').textContent = '—'
      $('market-page').textContent = '0 / 0'; $('market-prev').disabled = true; $('market-next').disabled = true
      const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 7; td.className = 'trade-empty'; td.textContent = 'Open a station commodity market in Elite to load prices.'; tr.append(td); $('rows').replaceChildren(tr)
      return
    }
    snapshot = data
    if (!wasAvailable) { $('local-market-panel').open = true; $('run-panel').open = true }
    wasAvailable = true
    const observed = data.observedAt ? new Date(data.observedAt).toLocaleString() : 'time unavailable'
    const away = currentSystem && data.system && currentSystem !== data.system
    $('notice').textContent = `LOCAL ELITE EXPORT / ${observed}${data.ageMinutes > 60 ? ' · OLD PRICE SHEET — VERIFY IN GAME' : ''}${away ? ` · SAVED AT ${data.system}; SHIP NOW IN ${currentSystem}` : ''}`
    $('station').textContent = [data.system, data.station].filter(Boolean).join(' / ') || 'Station unspecified'
    $('market').textContent = data.station || '—'
    $('age').textContent = data.ageMinutes == null ? 'Unknown' : data.ageMinutes < 60 ? `${data.ageMinutes} min` : `${Math.floor(data.ageMinutes / 60)} h`
    const marketKey = `${data.system}|${data.station}|${data.observedAt}|${data.items.length}`
    if (marketKey !== lastMarketKey) { renderTable(); renderContours(data.items); lastMarketKey = marketKey }
  }
  async function refresh() {
    if (busy || document.hidden) return; busy = true
    try {
      const [marketResult, stateResult] = await Promise.allSettled([
        fetch('/cockpit/market', {cache: 'no-store', signal: AbortSignal.timeout(5000)}).then(response => { if (!response.ok) throw Error('Market export unavailable'); return response.json() }),
        fetch('/cockpit/state', {cache: 'no-store', signal: AbortSignal.timeout(5000)}).then(response => { if (!response.ok) throw Error('Position unavailable'); return response.json() })
      ])
      if (stateResult.status === 'fulfilled') { currentSystem = stateResult.value.system || ''; setOrigin(currentSystem); setShipCapacity(stateResult.value) }
      else { currentSystem = ''; setShipCapacity(null) }
      if (stateResult.status !== 'fulfilled' && marketResult.status === 'fulfilled') setOrigin(marketResult.value.system)
      if (marketResult.status === 'fulfilled') renderMarket(marketResult.value)
      else $('notice').textContent = 'Local station export unavailable. Community search remains available.'
    } finally { busy = false }
  }
  $('search').addEventListener('input', () => { page = 0; renderTable() })
  $('sort').addEventListener('change', () => { page = 0; renderTable() })
  $('market-prev').addEventListener('click', () => { if (page > 0) { page--; renderTable() } })
  $('market-next').addEventListener('click', () => { page++; renderTable() })
  $('refresh').addEventListener('click', refresh)
  $('run-tons').addEventListener('input', event => { if (event.isTrusted) runTouched = true })
  for (const button of document.querySelectorAll('[data-example]')) button.addEventListener('click', () => { $('scout-commodity').value = button.dataset.example; $('scout-commodity').focus() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
  refresh()
  setInterval(refresh, 15000)
})()
