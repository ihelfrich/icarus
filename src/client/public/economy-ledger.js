(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const money = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat().format(value) + ' cr' : '—'
  const signed = value => typeof value === 'number' && Number.isFinite(value) ? (value > 0 ? '+' : '') + money(value) : '—'
  const text = (tag, value, className) => { const element=document.createElement(tag);if(value!==undefined)element.textContent=value;if(className)element.className=className;return element }
  let data = null
  let filter = 'all'
  let busy = false
  let hadTransactions = false

  function render() {
    if (!data) return
    const summary = data.summary
    $('ledger-cash').textContent = signed(summary.cashFlow)
    $('ledger-sales').textContent = money(summary.saleReceipts)
    $('ledger-margin').textContent = summary.reportedGrossMargin === null ? '—' : signed(summary.reportedGrossMargin)
    $('ledger-margin-note').textContent = summary.marginSales ? `${summary.marginSales} sales with reported purchase basis · ${summary.uncostedSales} without` : 'No sales with reported purchase basis'
    const coverage = data.coverage
    $('ledger-coverage').textContent = coverage.journals === null ? 'JOURNAL COVERAGE UNKNOWN' : `${coverage.journals} OF ${coverage.totalJournals} JOURNALS${coverage.truncated ? ' · LIMITED' : ''}`
    const rows = $('ledger-rows')
    rows.replaceChildren()
    const transactions = data.transactions.filter(record => filter === 'all' || record.side === filter).slice(0,30)
    if (!transactions.length) { rows.append(text('p', 'No matching market transactions in the journal files currently available.', 'ledger-empty')); return }
    const fragment = document.createDocumentFragment()
    for (const record of transactions) {
      const row = text('div', undefined, 'ledger-row')
      const side = text('span', record.side.toUpperCase(), 'ledger-side ' + record.side)
      const commodity = document.createElement('div')
      commodity.append(text('strong', record.commodity), text('small', [record.system,record.station].filter(Boolean).join(' / ') || 'Location unavailable'))
      const quantity = text('span', `${record.count} t`, 'num')
      const total = text('span', money(record.total), 'num')
      const margin = text('span', record.side === 'buy' ? '—' : record.reportedGrossMargin === null ? 'basis unknown' : signed(record.reportedGrossMargin), 'num margin' + (record.reportedGrossMargin < 0 ? ' negative' : ''))
      row.title = record.timestamp ? new Date(record.timestamp).toLocaleString() : 'Time unavailable'
      row.append(side, commodity, quantity, total, margin)
      fragment.append(row)
    }
    rows.append(fragment)
  }

  async function refresh() {
    if (busy || document.hidden) return
    busy = true
    try {
      const response = await fetch('/cockpit/economy', {cache:'no-store', signal:AbortSignal.timeout(5000)})
      if (!response.ok) throw Error('unavailable')
      data = await response.json()
      if (data.transactions.length && !hadTransactions) $('ledger-panel').open = true
      hadTransactions = data.transactions.length > 0
      render()
    } catch {
      $('ledger-coverage').textContent = 'LEDGER UNAVAILABLE'
      $('ledger-rows').replaceChildren(text('p', 'The journal ledger could not be read. The last displayed figures may be stale.', 'ledger-empty'))
    } finally { busy = false }
  }
  $('ledger-filters').addEventListener('click', event => {
    const button = event.target.closest('button[data-side]')
    if (!button) return
    filter = button.dataset.side
    for (const item of $('ledger-filters').querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button))
    render()
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
  refresh()
  setInterval(refresh, 15000)
})()
