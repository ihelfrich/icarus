(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = value => Number.isFinite(value) ? Math.round(value).toLocaleString() : '—'
  let report = null
  let selected = null

  function render() {
    const section = $('offer-field'), plot = $('offer-field-plot')
    plot.replaceChildren()
    if (!report || $('scout-results').classList.contains('query-changed')) { section.hidden = true; return }
    const pad = Number($('scout-pad').value)
    const offers = report.offers.filter(row => (!pad || row.pad >= pad) && Number.isFinite(row.price) && row.price > 0 && Number.isFinite(row.distanceLy) && row.distanceLy >= 0).slice(0, 40)
    section.hidden = !offers.length
    if (!offers.length) return
    const prices = offers.map(row => row.price)
    const minPrice = Math.min(...prices), maxPrice = Math.max(...prices)
    const priceSpan = Math.max(1, maxPrice - minPrice)
    const maxDistance = Math.max(Number(report.radiusLy) || 0, ...offers.map(row => row.distanceLy), 1)
    const best = report.side === 'imports' ? maxPrice : minPrice
    const now = Date.now()
    $('offer-field-title').textContent = `${report.commodity} / ${report.side === 'imports' ? 'BUYERS' : 'SUPPLIERS'}`
    $('offer-field-count').textContent = `${offers.length} PLOTTED OF ${report.offers.length}${report.truncated ? ' · FIRST 100 ONLY' : ''}`
    $('offer-field-high').textContent = `${fmt(maxPrice)} cr/t`
    $('offer-field-low').textContent = `${fmt(minPrice)} cr/t`
    $('offer-field-far').textContent = `${fmt(maxDistance)} ly`
    const field = $('offer-field-focus')
    field.textContent = 'Tap a quote to inspect its station, volume, age and landing pad. Dot size represents reported volume; color represents quote age.'
    for (const [index, row] of offers.entries()) {
      const ageHours = row.updatedAt ? Math.max(0, (now - Date.parse(row.updatedAt)) / 3600000) : Infinity
      const volume = Number.isFinite(row.volume) ? Math.max(0, row.volume) : 0
      const dot = document.createElement('button')
      dot.type = 'button'; dot.className = `offer-dot ${ageHours <= 6 ? 'fresh' : ageHours <= 24 ? 'recent' : 'older'}${row.price === best ? ' best' : ''}`
      dot.style.left = `${6 + 88 * row.distanceLy / maxDistance}%`
      dot.style.bottom = `${priceSpan === 1 && maxPrice === minPrice ? 49 : 8 + 82 * (row.price - minPrice) / priceSpan}%`
      const size = Math.min(24, 8 + Math.log10(volume + 1) * 3)
      dot.style.width = dot.style.height = `${size}px`
      dot.setAttribute('aria-label', `${row.station}, ${row.system}: ${fmt(row.price)} credits per tonne, ${fmt(row.distanceLy)} light years away, ${fmt(volume)} tonnes reported`)
      dot.setAttribute('aria-pressed', String(index === selected))
      dot.addEventListener('click', () => {
        selected = index
        for (const peer of plot.querySelectorAll('.offer-dot')) peer.setAttribute('aria-pressed', String(peer === dot))
        const age = Number.isFinite(ageHours) ? ageHours < 1 ? '<1 hour' : `${Math.floor(ageHours)} hours` : 'unknown'
        field.textContent = `${row.station} / ${row.system} · ${fmt(row.price)} cr/t · ${fmt(volume)} t ${report.side === 'imports' ? 'demand' : 'stock'} · ${fmt(row.distanceLy)} ly · ${fmt(row.arrivalLs)} ls arrival · ${row.pad === 3 ? 'large' : row.pad === 2 ? 'medium' : row.pad === 1 ? 'small' : 'unknown'} pad · report ${age} old. Verify in Elite.`
      })
      plot.append(dot)
    }
  }
  window.addEventListener('elite:trade-scout-result', event => { report = event.detail; selected = null; render() })
  window.addEventListener('elite:trade-scout-error', () => { report = null; render() })
  window.addEventListener('elite:trade-scout-query-changed', () => { $('offer-field').hidden = true })
  window.addEventListener('elite:trade-scout-query-restored', render)
  $('scout-pad').addEventListener('change', render)
})()
