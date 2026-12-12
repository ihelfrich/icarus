(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const put = (id, value) => { $(id).textContent = value == null || value === '' ? '—' : String(value) }
  const fmt = n => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(undefined, {maximumFractionDigits:1}) : '—'
  const age = iso => { const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return 'Time unknown'; const s = Math.max(0, Math.floor((Date.now() - t) / 1000)); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 172800 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago` }
  const intervals = {helm:3000, route:6000, trade:15000, explore:12000, field:3000}
  const paths = {helm:'/api/state', route:'/api/journey', trade:'/api/market', explore:'/api/explorer', field:'/api/operations'}
  const last = {}
  const cache = {}
  let mode = 'helm'
  let tradePage = 0
  let busy = false
  let economyBusy = false
  let portBusy = false
  let portLast = null
  let marketSignalBusy = false
  let marketSignalLast = null
  let suggestedOrigin = ''
  function suggestMarketOrigin(system) {
    if (!system) return
    const input = $('market-signal-origin')
    if (!input.value.trim() || input.value === suggestedOrigin) {
      if (input.value !== system && marketSignalLast) { marketSignalLast = null; renderMarketSignal(); $('market-signal-status').textContent = 'Recorded system changed. Search again for markets near the new position.' }
      input.value = system
      suggestedOrigin = system
    }
  }
  function setMode(next) {
    if (!paths[next]) return
    mode = next
    for (const section of document.querySelectorAll('.mode')) section.hidden = section.id !== next
    for (const button of document.querySelectorAll('[data-mode]')) {
      if (button.dataset.mode === next) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    if (cache[next]) render(next, cache[next])
    refresh(true)
    if (next === 'trade') refreshEconomy()
  }
  function itemList(id, rows, empty, renderRow) {
    const list = $(id); list.replaceChildren()
    if (!rows.length) { const row = document.createElement('li'); row.textContent = empty; list.append(row); return }
    for (const data of rows) { const li = document.createElement('li'); renderRow(li, data); list.append(li) }
  }
  function pair(li, primary, secondary) {
    const a = document.createElement('span'); a.textContent = primary
    const b = document.createElement('small'); b.textContent = secondary
    li.append(a, b)
  }
  function renderHelm(d) {
    suggestMarketOrigin(d.system)
    const status = d.status || {}
    const fresh = !!d.sessionLoaded && Date.now() - Date.parse(status.timestamp || '') < 15000
    put('helm-age', fresh ? `Export ${age(status.timestamp)}` : 'No fresh status')
    put('helm-system', d.sessionLoaded ? d.system : null)
    put('helm-station', d.sessionLoaded ? d.station || 'In space / station unavailable' : 'No active commander session')
    put('helm-ship', d.sessionLoaded ? d.ship : null)
    put('helm-ship-name', d.sessionLoaded ? d.shipName || 'Ship name unavailable' : 'Awaiting loadout')
    put('helm-fuel', fresh ? fmt(status.Fuel && status.Fuel.FuelMain) : null)
    put('helm-cargo', fresh ? fmt(status.Cargo) : null)
    put('helm-capacity', d.cargoCapacity ? `${fmt(d.cargoCapacity)} t capacity` : 'Tonnes carried')
    put('helm-pips', fresh && Array.isArray(status.Pips) ? status.Pips.map(x => x / 2).join(' / ') : null)
    const flags = $('helm-flags'); flags.replaceChildren()
    for (const [label, bit] of [['Docked',0],['Landed',1],['Gear',2],['Shields',3],['Supercruise',4],['FA off',5],['Hardpoints',6],['Cargo scoop',9],['Low fuel',19],['Overheating',20]]) {
      const span = document.createElement('span'); span.textContent = label
      if (fresh && ((status.Flags || 0) & 2 ** bit)) span.className = 'on'
      flags.append(span)
    }
    $('notice').textContent = fresh ? 'Recent exported ship status. Confirm flight-critical information in Elite.' : 'No fresh commander status. Values from older exports are withheld.'
  }
  function renderRoute(d) {
    put('port-origin', d.system ? `${d.loaded ? 'Commander session' : 'Last recorded position'}: ${d.system} · ${age(d.positionObservedAt)}` : 'No recorded system position. Enter Elite and load your commander first.')
    $('port-search').disabled = !d.system || portBusy
    if (portLast && portLast.system !== d.system) { portLast = null; $('port-results').replaceChildren(); $('port-status').textContent = 'Your recorded system changed. Search again for ports near the new position.' }
    put('route-age', `Checked ${age(d.checkedAt)}`)
    put('route-destination', d.destination)
    put('route-jumps', d.aligned ? fmt(d.remainingJumps) : null)
    put('route-distance', d.aligned ? fmt(d.remainingDistance) : null)
    put('route-scoop', d.nextScoop ? d.nextScoop.system : null)
    put('route-scoop-detail', !d.aligned ? 'No plotted route' : d.fuel?.hasScoop && d.fuel?.scoopEnabled !== false ? d.nextScoop ? `${d.nextScoop.jump} jump(s) · ${d.nextScoop.star || 'star unknown'}` : 'No confirmed scoopable primary' : d.fuel?.scoopEnabled === false ? 'Fuel scoop recorded as disabled' : d.fuel?.hasScoop === false ? 'No scoop in recorded loadout' : 'Fuel scoop not verified')
    const fuel = d.fuel || {}
    put('route-margin', fuel.usable && fuel.main != null && fuel.reserve != null ? `${fmt(fuel.main - fuel.reserve)} t` : null)
    const done = d.aligned ? d.completedRouteLegs : 0
    const total = d.aligned ? d.totalRouteLegs : 0
    put('route-progress', total ? `${done} / ${total} legs completed` : 'No aligned exported route')
    $('route-fill').style.width = total ? `${Math.max(0, Math.min(100, done / total * 100))}%` : '0%'
    itemList('route-list', Array.isArray(d.route) ? d.route.slice(0, 12) : [], 'No route exported from Elite.', (li, r) => pair(li, r.system || 'Unknown system', `${r.star || 'Star unknown'} · ${r.scoopable === true ? 'scoopable' : r.scoopable === false ? 'not scoopable' : 'scoop unknown'}`))
    $('notice').textContent = d.loaded ? d.aligned ? fuel.highObservedPerJump != null && fuel.unprofiledLegsToScoop ? 'Fuel to the next scoop is unverified: at least one route leg exceeds your sampled jump distance or lacks coordinates. Check Elite’s fuel indicator.' : 'Route follows Elite’s exported NavRoute.json. Fuel estimates use recorded jumps.' : 'Plot or replot a route in Elite to align the journey display.' : 'Elite is closed. Port search uses your last recorded system; exported route and fuel values are historical.'
  }
  function renderPorts() {
    const box = $('port-results'); box.replaceChildren()
    if (!portLast) return
    const data = portLast
    const order = $('port-order').value
    const ports = [...(Array.isArray(data.ports) ? data.ports : [])]
    if (order === 'arrival') ports.sort((a,b)=>(a.arrivalLs??Infinity)-(b.arrivalLs??Infinity)||(a.distanceLy??Infinity)-(b.distanceLy??Infinity))
    else if (order === 'freshness') ports.sort((a,b)=>(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0))
    else ports.sort((a,b)=>(a.distanceLy??Infinity)-(b.distanceLy??Infinity)||(a.arrivalLs??Infinity)-(b.arrivalLs??Infinity))
    const summary = document.createElement('div');summary.className='port-finder-summary';summary.textContent=`${ports.length} reported ports · ${data.service.replaceAll('-',' ')} · ${data.originCurrent?'commander session':'last recorded position'} ${data.system}`;box.append(summary)
    if (!ports.length) { const empty=document.createElement('p');empty.className='port-finder-empty';empty.textContent='No matching community ports were reported. This does not prove that no port exists.';box.append(empty);return }
    for (const [index, port] of ports.slice(0, 12).entries()) {
      const card=document.createElement('article');card.className='port-result'
      const top=document.createElement('div');top.className='port-result-top'
      const place=document.createElement('div');place.className='port-result-place'
      const rank=document.createElement('span');rank.className='port-result-rank';rank.textContent=String(index+1).padStart(2,'0')+' / '+(port.type||'PORT').toUpperCase()
      const station=document.createElement('strong');station.textContent=port.station
      const system=document.createElement('small');system.textContent=port.system
      place.append(rank,station,system)
      const distance=document.createElement('div');distance.className='port-result-distance';distance.textContent=port.distanceLy==null?'Distance unknown':port.distanceLy===0?'IN SYSTEM':`${fmt(port.distanceLy)} ly`
      top.append(place,distance);card.append(top)
      const facts=document.createElement('div');facts.className='port-result-facts'
      for (const [label,value] of [['ARRIVAL',port.arrivalLs==null?'Unknown':`${fmt(port.arrivalLs)} ls`],['PAD',port.pad===3?'Large':port.pad===2?'Medium':port.pad===1?'Small':'Unknown'],['REPORTED',age(port.updatedAt)]]) {
        const fact=document.createElement('span');const name=document.createElement('em');name.textContent=label;const detail=document.createElement('b');detail.textContent=value;fact.append(name,detail);facts.append(fact)
      }
      card.append(facts)
      const copy=document.createElement('button');copy.type='button';copy.textContent='Copy system for Elite ↗'
      copy.addEventListener('click',async()=>{
        try {
          if(navigator.clipboard&&window.isSecureContext) await navigator.clipboard.writeText(port.system)
          else {const field=document.createElement('textarea');field.value=port.system;field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();const ok=document.execCommand('copy');field.remove();if(!ok)throw Error('Copy unavailable')}
          copy.textContent='Copied system ✓';$('port-status').textContent=`Copied ${port.system}. Paste it into Elite’s Galaxy Map and select Plot Route.`
        } catch { $('port-status').textContent=`Copy unavailable. Enter ${port.system} in Elite’s Galaxy Map and select Plot Route.` }
      })
      card.append(copy);box.append(card)
    }
    if(ports.length>12){const more=document.createElement('p');more.className='port-finder-more';more.textContent=`Showing the first 12 of ${ports.length} reports. Change the order to inspect other ports.`;box.append(more)}
  }
  async function searchPorts() {
    if(portBusy)return
    const current=cache.route
    if(!current?.system){$('port-status').textContent='No recorded system position is available yet.';return}
    portBusy=true;const button=$('port-search');button.disabled=true
    $('port-status').textContent=`Searching community station records near ${current.system}…`
    try{
      const params=new URLSearchParams({service:$('port-service').value,pad:$('port-pad').value})
      const response=await fetch(`/api/nearest-port?${params}`,{cache:'no-store',signal:AbortSignal.timeout(13000)})
      const data=await response.json()
      if(!response.ok)throw Error(data.error||`Port search failed (${response.status})`)
      if(cache.route?.system!==data.system){$('port-status').textContent='Your recorded system changed while searching. Search again from the new position.';return}
      if($('port-service').value!==params.get('service')||$('port-pad').value!==params.get('pad')){$('port-status').textContent='Search again for the newly selected service and pad.';return}
      portLast=data;renderPorts()
      $('port-status').textContent=`${data.source||'Community reports'} · checked ${age(data.checkedAt)} · origin recorded ${age(data.originObservedAt)}. Verify services in Elite.`
    }catch(error){portLast=null;$('port-results').replaceChildren();$('port-status').textContent=`Port search unavailable: ${error.message||'Try again shortly.'}`}
    finally{portBusy=false;button.disabled=!cache.route?.system}
  }
  function renderTrade(d) {
    suggestMarketOrigin(d.system)
    put('trade-age', d.available ? `Observed ${age(d.observedAt)}` : 'No export')
    put('trade-station', d.available ? d.station : null)
    put('trade-system', d.available ? d.system : 'Open a station commodity market in Elite')
    const box = $('trade-list'); box.replaceChildren()
    if (!d.available) { const p = document.createElement('p'); p.textContent = d.reason || 'No readable market export.'; box.append(p); $('trade-page').textContent = '0 / 0'; $('trade-prev').disabled = true; $('trade-next').disabled = true; $('notice').textContent = 'Community search is available on demand. No local station market export yet.'; return }
    const query = $('trade-filter').value.trim().toLowerCase()
    const items = (d.items || []).filter(x => (x.name + ' ' + x.category).toLowerCase().includes(query))
    const pages = Math.max(1, Math.ceil(items.length / 24))
    tradePage = Math.min(tradePage, pages - 1)
    $('trade-page').textContent = items.length ? `${tradePage + 1} / ${pages} · ${items.length} goods` : '0 / 0'
    $('trade-prev').disabled = tradePage === 0
    $('trade-next').disabled = !items.length || tradePage >= pages - 1
    if (!items.length) { const p = document.createElement('p'); p.textContent = 'No commodities match.'; box.append(p) }
    for (const x of items.slice(tradePage * 24, (tradePage + 1) * 24)) {
      const row = document.createElement('div'); row.className = 'item'
      const name = document.createElement('div'); const strong = document.createElement('strong'); strong.textContent = x.name; const small = document.createElement('small'); small.textContent = x.category || 'Commodity'; name.append(strong, small); row.append(name)
      for (const [label, value] of [['BUY',x.buy],['SELL',x.sell],['STOCK',x.stock]]) { const span = document.createElement('span'); const em = document.createElement('em'); em.textContent = label; span.append(em, document.createTextNode(fmt(value))); row.append(span) }
      box.append(row)
    }
    $('notice').textContent = d.ageMinutes > 60 ? 'Community search is available on demand. The local market export is more than an hour old.' : 'Community search is available on demand. Local station prices come from Elite’s last export.'
  }
  function marketNode(tag, className, value) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (value != null) node.textContent = String(value)
    return node
  }
  function renderMarketField(offers, report) {
    const field = $('market-signal-field'), plot = $('market-signal-field-plot')
    plot.replaceChildren()
    const rows = offers.filter(x => Number.isFinite(x.price) && x.price > 0 && Number.isFinite(x.distanceLy) && x.distanceLy >= 0).slice(0, 24)
    field.hidden = !rows.length
    if (!rows.length) return
    const prices = rows.map(x => x.price), low = Math.min(...prices), high = Math.max(...prices)
    const far = Math.max(Number(report.radiusLy) || 0, ...rows.map(x => x.distanceLy), 1)
    const best = report.side === 'imports' ? high : low
    put('market-signal-field-title', `${report.commodity} / ${report.side === 'imports' ? 'BUYERS' : 'SUPPLIERS'}`)
    put('market-signal-field-count', `${rows.length} PLOTTED OF ${offers.length}${report.truncated ? ' · FIRST 100 ONLY' : ''}`)
    put('market-signal-field-high', `${fmt(high)} cr/t`)
    put('market-signal-field-low', `${fmt(low)} cr/t`)
    put('market-signal-field-far', `${fmt(far)} ly`)
    put('market-signal-field-focus', 'Tap a quote for station, volume, age and pad. Dot size represents reported volume; color represents quote age.')
    for (const x of rows) {
      const quote = marketNode('button', 'market-signal-dot')
      const hours = Math.max(0, (Date.now() - Date.parse(x.updatedAt || '')) / 3600000)
      quote.classList.add(hours <= 6 ? 'fresh' : hours <= 24 ? 'recent' : 'older')
      if (x.price === best) quote.classList.add('best')
      quote.type = 'button'
      quote.style.left = `${10 + 80 * x.distanceLy / far}%`
      quote.style.bottom = `${high === low ? 50 : 12 + 76 * (x.price - low) / (high - low)}%`
      quote.style.setProperty('--dot-size', `${Math.min(27, 10 + Math.log10(Math.max(0, x.volume || 0) + 1) * 4)}px`)
      quote.setAttribute('aria-label', `${x.station}, ${x.system}: ${fmt(x.price)} credits per tonne, ${fmt(x.distanceLy)} light years, ${fmt(x.volume)} tonnes reported`)
      quote.setAttribute('aria-pressed', 'false')
      quote.addEventListener('click', () => {
        for (const item of plot.querySelectorAll('.market-signal-dot')) item.setAttribute('aria-pressed', String(item === quote))
        put('market-signal-field-focus', `${x.station} / ${x.system} · ${fmt(x.price)} cr/t · ${fmt(x.volume)} t ${report.side === 'imports' ? 'demand' : 'stock'} · ${fmt(x.distanceLy)} ly · ${fmt(x.arrivalLs)} ls arrival · ${x.pad === 3 ? 'large' : x.pad === 2 ? 'medium' : x.pad === 1 ? 'small' : 'unknown'} pad · report ${age(x.updatedAt)}. Verify in Elite.`)
      })
      plot.append(quote)
    }
  }
  function renderMarketSignal() {
    const box = $('market-signal-results')
    box.replaceChildren()
    if (!marketSignalLast) { renderMarketField([], {}); return }
    const d = marketSignalLast
    const pad = Number($('market-signal-pad').value)
    const offers = (Array.isArray(d.offers) ? d.offers : []).filter(x => !pad || x.pad >= pad)
    renderMarketField(offers, d)
    const label = d.side === 'imports' ? 'buy' : 'sell'
    box.append(marketNode('div', 'market-signal-summary', `${offers.length} reported ${label} orders · ${d.radiusLy} ly from ${d.system} · ${d.maxDaysAgo} day window${d.truncated ? ' · first 100 reports' : ''}`))
    if (!offers.length) {
      box.append(marketNode('p', 'market-signal-empty', 'No reports match these filters. This does not establish that no market exists.'))
      return
    }
    const shown = offers.slice(0, 24)
    const prices = shown.map(x => Number(x.price)).filter(Number.isFinite)
    const low = Math.min(...prices), high = Math.max(...prices)
    for (const [index, x] of shown.entries()) {
      const card = marketNode('article', 'market-offer')
      const heading = marketNode('div', 'market-offer-heading')
      const title = marketNode('div', 'market-offer-place')
      title.append(marketNode('span', 'market-offer-index', String(index + 1).padStart(2, '0') + ' / ' + (x.type || 'STATION').toUpperCase()))
      title.append(marketNode('strong', '', x.station))
      title.append(marketNode('small', '', x.system))
      const quote = marketNode('div', 'market-offer-quote')
      quote.append(marketNode('span', '', d.side === 'imports' ? 'STATION PAYS' : 'STATION CHARGES'))
      quote.append(marketNode('strong', '', `${fmt(x.price)} cr/t`))
      heading.append(title, quote)
      card.append(heading)
      const position = high > low ? (Number(x.price) - low) / (high - low) : .5
      const track = marketNode('div', 'market-offer-track')
      const bar = marketNode('i')
      bar.style.width = `${12 + 88 * position}%`
      track.append(bar)
      card.append(track)
      const facts = marketNode('div', 'market-offer-facts')
      for (const [name, value] of [
        [d.side === 'imports' ? 'DEMAND' : 'STOCK', `${fmt(x.volume)} t`],
        ['SYSTEM', x.distanceLy == null ? 'Distance unknown' : `${fmt(x.distanceLy)} ly`],
        ['ARRIVAL', x.arrivalLs == null ? 'Unknown' : `${fmt(x.arrivalLs)} ls`],
        ['PAD', x.pad === 3 ? 'Large' : x.pad === 2 ? 'Medium' : x.pad === 1 ? 'Small' : 'Unknown'],
        ['REPORTED', age(x.updatedAt)]
      ]) {
        const fact = marketNode('span')
        fact.append(marketNode('em', '', name), marketNode('b', '', value))
        facts.append(fact)
      }
      card.append(facts)
      const actions = marketNode('div', 'market-offer-actions')
      const map = marketNode('a', '', 'Map system ↗')
      map.href = `/atlas.html?surface=touch&scout=${encodeURIComponent(x.system)}`
      const copy = marketNode('button', '', 'Copy system')
      copy.type = 'button'
      copy.addEventListener('click', async () => {
        try {
          if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(x.system)
          else {
            const field = document.createElement('textarea')
            field.value = x.system
            field.style.position = 'fixed'; field.style.opacity = '0'
            document.body.append(field); field.select()
            const ok = document.execCommand('copy')
            field.remove()
            if (!ok) throw Error('Copy unavailable')
          }
          copy.textContent = 'Copied'
        } catch { $('market-signal-status').textContent = `Copy unavailable. Enter ${x.system} in Elite’s Galaxy Map.` }
      })
      actions.append(map, copy)
      card.append(actions)
      box.append(card)
    }
    if (offers.length > shown.length) box.append(marketNode('p', 'market-signal-more', `Showing the first ${shown.length} of ${offers.length} reports. Narrow the search to focus the list.`))
  }
  async function searchMarketSignal() {
    if (marketSignalBusy) return
    const system = $('market-signal-origin').value.trim()
    const commodity = $('market-signal-commodity').value.trim()
    const volume = Number($('market-signal-volume').value)
    const status = $('market-signal-status')
    if (!system || !commodity) { status.textContent = 'Enter an origin system and commodity to search.'; return }
    if (!Number.isInteger(volume) || volume < 1 || volume > 100000) { status.textContent = 'Enter a minimum volume from 1 to 100,000 tonnes.'; return }
    marketSignalBusy = true
    const button = $('market-signal-search'); button.disabled = true
    status.textContent = `Searching community reports around ${system}…`
    marketSignalLast = null
    renderMarketSignal()
    try {
      const params = new URLSearchParams({system, commodity, side:$('market-signal-side').value, radius:$('market-signal-radius').value, days:$('market-signal-days').value, volume:String(volume)})
      const response = await fetch(`/api/trade-scout?${params}`, {cache:'no-store', signal:AbortSignal.timeout(15000)})
      const data = await response.json()
      if (!response.ok) throw Error(data.error || data.message || `Market search failed (${response.status})`)
      if ([['system',$('market-signal-origin').value.trim()],['commodity',$('market-signal-commodity').value.trim()],['side',$('market-signal-side').value],['radius',$('market-signal-radius').value],['days',$('market-signal-days').value],['volume',$('market-signal-volume').value]].some(([key,value]) => params.get(key) !== value)) { status.textContent = 'Search inputs changed while reports loaded. Search again for the current request.'; return }
      marketSignalLast = data
      renderMarketSignal()
      status.textContent = `${data.source || 'Community reports'} · checked ${age(data.checkedAt)}. Prices and volumes may have changed.`
    } catch (error) {
      marketSignalLast = null
      renderMarketSignal()
      status.textContent = `Search unavailable: ${error.message || 'Check the Mac connection and try again.'}`
    } finally { marketSignalBusy = false; button.disabled = false }
  }
  async function refreshEconomy() {
    if (economyBusy || document.hidden || mode !== 'trade') return
    economyBusy = true
    try {
      const response = await fetch('/api/economy', {cache:'no-store', signal:AbortSignal.timeout(5000)})
      if (!response.ok) throw Error('Ledger unavailable')
      const data = await response.json()
      put('touch-ledger-cash', `${data.summary.cashFlow > 0 ? '+' : ''}${fmt(data.summary.cashFlow)} cr`)
      put('touch-ledger-margin', data.summary.reportedGrossMargin === null ? null : `${data.summary.reportedGrossMargin > 0 ? '+' : ''}${fmt(data.summary.reportedGrossMargin)} cr`)
      put('touch-ledger-coverage', `${data.coverage.journals ?? '?'} of ${data.coverage.totalJournals ?? '?'} journals`)
      const list = $('touch-ledger-list'); list.replaceChildren()
      const recent = data.transactions.slice(0, 8)
      if (!recent.length) { list.textContent = 'No market transactions in the available journals.'; return }
      for (const record of recent) {
        const row = document.createElement('div'); row.className = 'item'
        pair(row, `${record.side.toUpperCase()} ${record.count} t ${record.commodity}`, `${fmt(record.total)} cr${record.reportedGrossMargin === null ? '' : ` · margin ${fmt(record.reportedGrossMargin)} cr`}`)
        list.append(row)
      }
    } catch { $('touch-ledger-list').textContent = 'Ledger unavailable. Previous values may be stale.' }
    finally { economyBusy = false }
  }
  function renderExplore(d) {
    put('explore-age', 'Available journal window')
    put('explore-system', d.current)
    for (const key of ['visited','scanned','candidates','confirmed']) put(`explore-${key}`, fmt((d.totals || {})[key]))
    const sales = d.sales || {}
    put('explore-sales-systems', fmt(sales.systems))
    put('explore-sales-events', fmt(sales.events))
    put('explore-sales-receipts', sales.receipts == null ? null : `${fmt(sales.receipts)} cr`)
    put('explore-sales-note', sales.unpricedEvents ? `${fmt(sales.unpricedEvents)} sale event${sales.unpricedEvents === 1 ? '' : 's'} without reported earnings. Sold systems do not establish named first-discovery credits.` : 'Sold systems do not establish named first-discovery credits.')
    const s = d.currentSurvey || {}
    put('explore-fss', s.allBodiesFound ? 'FSS complete' : s.fssProgress == null ? 'FSS unreported' : `FSS ${Math.round(s.fssProgress*100)}%`)
    put('explore-mapped', fmt(s.mapped))
    put('explore-bio', fmt(s.biologicalSignals))
    put('explore-organic', fmt(s.organicAnalysed))
    put('explore-priority', fmt((s.priority || []).length))
    const survey = $('explore-survey-list'); survey.replaceChildren()
    const targets = (s.priority || []).slice(0, 4)
    const species = (s.organics || []).slice(-4)
    if (!targets.length && !species.length) survey.textContent = 'No priority world or organic sample recorded in this system.'
    else {
      for (const b of targets) { const row=document.createElement('div');row.className='item';pair(row,b.name,`${b.reason} · ${b.mappedByCommander?'Mapped in your journal':b.mappedPrior?'Already mapped at scan':'Mapping unreported'}`);survey.append(row) }
      for (const o of species) { const row=document.createElement('div');row.className='item';pair(row,o.species,`Organic · ${o.stage||'stage unknown'}`);survey.append(row) }
    }
    const p = d.prospecting || {}
    put('explore-distance', p.currentDistanceFromSol == null ? null : `${fmt(p.currentDistanceFromSol)} ly`)
    put('explore-sample', p.recentSurveyed ? `${p.recentCandidateSystems} / ${p.recentSurveyed} recent systems` : 'No local sample')
    put('explore-yield', p.recentSurveyed >= 3 ? `${Math.round(p.recentRate * 100)}%` : null)
    const boxes = $('explore-boxels');boxes.replaceChildren()
    if (!(p.boxels || []).length) boxes.textContent = 'Survey at least two systems in a procedural cluster to see a local yield.'
    else for (const box of p.boxels.slice(0, 4)) { const row = document.createElement('div');row.className = 'item';pair(row,box.name,`${box.systemsWithCandidates} / ${box.surveyed} systems with an unclaimed body`);boxes.append(row) }
    itemList('explore-list', Array.isArray(d.upcoming) ? d.upcoming.slice(0, 12) : [], 'Plot a route in Elite to see upcoming systems.', (li, r) => pair(li, r.name || 'Unknown system', r.star ? `${r.star} primary` : 'Primary unreported'))
    $('notice').textContent = 'Discovery candidates are journal observations. First discovery is confirmed only when Elite credits the sale.'
  }
  function renderField(d) {
    put('field-age', d.statusFresh ? `Status ${d.statusAgeSeconds} s old` : 'Status stale')
    put('field-target', d.target ? d.target.pilot || d.target.ship || 'Scanned target' : null)
    put('field-target-detail', d.target ? [d.target.ship,d.target.rank,d.target.legal].filter(Boolean).join(' · ') : 'No recent exported scan')
    put('field-foot', d.statusFresh ? d.onFoot ? 'ON FOOT' : 'IN SHIP' : null)
    const v = d.vitals || {}
    put('field-vitals', d.statusFresh && d.onFoot ? [v.health == null ? null : `Health ${Math.round(v.health * 100)}%`,v.oxygen == null ? null : `Oxygen ${Math.round(v.oxygen * 100)}%`].filter(Boolean).join(' · ') || 'Vitals unknown' : 'No fresh on-foot vitals')
    put('field-bounty', fmt(d.combat && d.combat.recordedBounties))
    const missions = $('field-missions'); missions.replaceChildren()
    if (!(d.missions || []).length) missions.textContent = 'No accepted missions in available journals.'
    else for (const m of d.missions.slice(0, 12)) { const row = document.createElement('div'); row.className = 'item'; pair(row, m.name || 'Mission', [m.destination,m.reward == null ? null : `${fmt(m.reward)} cr`].filter(Boolean).join(' · ')); missions.append(row) }
    const signals = $('field-signals'); signals.replaceChildren()
    if (!(d.recent || []).length) signals.textContent = 'No recent combat signals.'
    else for (const event of d.recent.slice(0, 8)) { const row = document.createElement('div'); row.className = 'item'; pair(row, event.text || 'Event', event.timestamp ? new Date(event.timestamp).toLocaleTimeString() : ''); signals.append(row) }
    $('notice').textContent = d.statusFresh ? 'Recent exported status. Trust Elite’s HUD for immediate combat and health decisions.' : 'Tactical status is stale; only historical journal records are shown.'
  }
  const renders = {helm:renderHelm, route:renderRoute, trade:renderTrade, explore:renderExplore, field:renderField}
  function render(name, data) { renders[name](data) }
  async function refresh(force = false) {
    if (busy || document.hidden) return
    const now = Date.now()
    if (!force && now - (last[mode] || 0) < intervals[mode]) return
    busy = true
    const requested = mode
    try {
      const response = await fetch(paths[requested], {cache:'no-store'})
      if (!response.ok) throw Error('Data unavailable')
      const data = await response.json()
      cache[requested] = data; last[requested] = Date.now()
      $('connection').textContent = 'Mac connected'; $('connection').parentElement.classList.add('online')
      if (requested === mode) render(requested, data)
    } catch {
      $('connection').textContent = 'Mac unavailable'; $('connection').parentElement.classList.remove('online')
      $('notice').textContent = 'The Mac cockpit is unavailable. Reopen Elite Cockpit or enable the iPad panel again.'
    } finally { busy = false }
  }
  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)))
  $('trade-filter').addEventListener('input', () => { tradePage = 0; if (cache.trade) renderTrade(cache.trade) })
  $('trade-prev').addEventListener('click', () => { if (tradePage > 0 && cache.trade) { tradePage--; renderTrade(cache.trade) } })
  $('trade-next').addEventListener('click', () => { if (cache.trade) { tradePage++; renderTrade(cache.trade) } })
  $('port-search').addEventListener('click',searchPorts)
  $('port-order').addEventListener('change',renderPorts)
  for(const id of ['port-service','port-pad']) $(id).addEventListener('change',()=>{if(portLast){portLast=null;$('port-results').replaceChildren();$('port-status').textContent='Search again for the selected service and pad.'}})
  $('market-signal-search').addEventListener('click', searchMarketSignal)
  for (const button of document.querySelectorAll('[data-market-example]')) button.addEventListener('click', () => { $('market-signal-commodity').value = button.dataset.marketExample; $('market-signal-commodity').dispatchEvent(new Event('input')); $('market-signal-commodity').focus() })
  $('market-signal-pad').addEventListener('change', renderMarketSignal)
  for (const id of ['market-signal-origin','market-signal-commodity','market-signal-side','market-signal-radius','market-signal-days','market-signal-volume']) $(id).addEventListener('change', () => { if (marketSignalLast) { marketSignalLast = null; renderMarketSignal(); $('market-signal-status').textContent = 'Search again to apply the changed filters.' } })
  for (const id of ['market-signal-origin','market-signal-commodity','market-signal-volume']) $(id).addEventListener('input', () => { if (marketSignalLast) { marketSignalLast = null; renderMarketSignal(); $('market-signal-status').textContent = 'Search again to apply the changed filters.' } })
  for (const id of ['market-signal-origin','market-signal-commodity']) $(id).addEventListener('keydown', event => { if (event.key === 'Enter') searchMarketSignal() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true) })
  refresh(true)
  setInterval(refresh, 3000)
  setInterval(refreshEconomy, 15000)
})()
