(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = n => Number.isFinite(n) ? new Intl.NumberFormat().format(n) : '—'
  const colors = {Metals:'#84e7df',Minerals:'#f0c28f',Chemicals:'#aebdfa',Medicines:'#d8a9ed',Technology:'#8fd5af'}
  let lastKey = ''
  function focus(item, gap) {
    $('spectrum-focus').textContent = `${item.name} · station asks ${fmt(item.buy)} cr/t · ${fmt(gap)} cr/t below exported galactic average · ${fmt(item.stock)} t recorded stock. This gap is not a resale quote.`
  }
  function render(data) {
    const plot = $('spectrum-plot'), empty = $('spectrum-empty')
    const key = data?.available ? `${data.system}|${data.station}|${data.observedAt}|${data.items?.length}` : 'unavailable'
    if (key === lastKey) return
    lastKey = key
    plot.querySelectorAll('.spectrum-point').forEach(point => point.remove())
    if (!data?.available || !Array.isArray(data.items)) {
      $('spectrum-count').textContent = 'NO LOCAL MARKET'
      $('spectrum-xmax').textContent = 'LARGER GAP · CR/TONNE'
      empty.hidden = false
      $('spectrum-focus').textContent = 'Local benchmark gaps are leads, not expected profit. Community buyer reports are checked only when you ask.'
      return
    }
    const points = data.items.filter(item => Number.isFinite(item.buy) && Number.isFinite(item.mean) && Number.isFinite(item.stock) && item.buy > 0 && item.mean > item.buy && item.stock >= 100)
      .map(item => ({item,gap:item.mean-item.buy}))
      .sort((a,b) => a.gap-b.gap)
    $('spectrum-count').textContent = `${points.length} STOCKED GOODS BELOW REFERENCE`
    empty.hidden = points.length > 0
    if (!points.length) {empty.textContent='No stocked goods sit below the exported galactic average in this price sheet.';return}
    const maxGap = Math.ceil(Math.max(...points.map(x=>x.gap)) / 500) * 500
    const maxStock = Math.max(...points.map(x=>x.item.stock))
    $('spectrum-xmax').textContent = `${fmt(maxGap)} CR/T REFERENCE GAP`
    const fragment = document.createDocumentFragment()
    for (const {item,gap} of points) {
      const button = document.createElement('button')
      button.type = 'button';button.className = 'spectrum-point'
      button.style.left = `${Math.min(96,Math.max(4,gap/maxGap*92+4))}%`
      button.style.bottom = `${Math.min(93,Math.max(7,(Math.log10(item.stock)-2)/Math.max(.1,Math.log10(maxStock)-2)*84+7))}%`
      button.style.setProperty('--point-color',colors[item.category] || '#bad5e9')
      button.setAttribute('aria-label',`${item.name}: local ask ${fmt(item.buy)} credits per tonne, ${fmt(gap)} below galactic average, ${fmt(item.stock)} tonnes stocked. Inspect trade run.`)
      button.title = item.name
      button.addEventListener('mouseenter',()=>focus(item,gap))
      button.addEventListener('focus',()=>focus(item,gap))
      button.addEventListener('click',()=>{
        focus(item,gap)
        $('run-panel').open = true
        $('run-commodity').value = item.name
        $('run-commodity').dispatchEvent(new Event('change'))
        $('run-panel').scrollIntoView({behavior:'smooth',block:'start'})
      })
      fragment.append(button)
    }
    plot.append(fragment)
    const lead = points.at(-1)
    focus(lead.item,lead.gap)
  }
  window.addEventListener('elite:local-market',event=>render(event.detail))
})()
