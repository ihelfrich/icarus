(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const put = (id, value) => { const next = value == null || value === '' ? '—' : String(value); if ($(id).textContent !== next) $(id).textContent = next }
  const num = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(value) : '—'
  const rawName = name => ({diamondbackxl: 'Diamondback Explorer', diamondback: 'Diamondback Scout', asp: 'Asp Explorer', anaconda: 'Anaconda', cobra_mk_iii: 'Cobra Mk III', sidewinder: 'Sidewinder', python: 'Python', type9: 'Type-9 Heavy'})[name] || (name ? name.replace(/_/g, ' ').replace(/\b\w/g, x => x.toUpperCase()) : '—')
  let state = null, journey = null, explorer = null, nextAux = 0, busy = false, flagsKey = '', routeKey = ''
  const flags = [['Docked', 0], ['Landed', 1], ['Landing gear', 2], ['Shields', 3], ['Supercruise', 4], ['Flight assist off', 5], ['Hardpoints', 6], ['Cargo scoop', 9], ['Low fuel', 19], ['Overheating', 20]]
  async function read(endpoint) { const response = await fetch(endpoint, {cache: 'no-store', signal: AbortSignal.timeout(5000)}); if (!response.ok) throw Error(endpoint + ' unavailable'); return response.json() }
  function renderFlags(status, loaded) {
    const bits = loaded ? status.Flags || 0 : 0, key = `${loaded}:${bits}`
    if (key === flagsKey) return; flagsKey = key
    const box = $('flags'); box.replaceChildren()
    for (const [label, bit] of flags) {
      const on = Boolean(bits & 2 ** bit), item = document.createElement('span')
      item.className = on ? (bit === 19 || bit === 20 ? 'alert-on' : 'on') : ''
      item.textContent = label; box.append(item)
    }
  }
  function renderRoute() {
    const route = Array.isArray(journey?.route) ? journey.route : [], key = JSON.stringify(route.map(item => item.system))
    put('route-status', route.length ? `${route.length} JUMPS PLANNED IN ELITE` : 'NO ROUTE PLOTTED')
    if (key === routeKey) return; routeKey = key
    const box = $('route'); box.replaceChildren()
    if (!route.length) {
      const item = document.createElement('li'); item.className = 'empty-route'; item.textContent = 'No active route. Your visited systems remain in Stellar Atlas.'; box.append(item); return
    }
    for (const [index, stop] of route.slice(0, 5).entries()) {
      const item = document.createElement('li'), name = document.createElement('strong'), meta = document.createElement('small')
      name.textContent = stop.system || 'Unknown system'; meta.textContent = `JUMP ${index + 1}${typeof stop.distance === 'number' ? ` · ${num(stop.distance)} LY` : ''}`
      item.append(name, meta); box.append(item)
    }
  }
  function render() {
    const d = state || {}, s = d.status || {}, loaded = Boolean(d.sessionLoaded), timestamp = Date.parse(s.timestamp), age = Number.isFinite(timestamp) ? Math.max(0, Math.round((Date.now() - timestamp) / 1000)) : null
    const stale = age === null || age > 60
    document.querySelector('.feed').classList.toggle('live', loaded && !stale)
    document.querySelector('.feed').classList.toggle('stale', loaded && stale)
    put('notice', loaded ? stale ? `Last Elite status is ${age === null ? 'unavailable' : `${age} seconds old`}. Readouts may lag the game.` : 'Commander session linked · showing Elite’s latest journal and status export.' : 'No active commander session recorded. Enter the game to populate these instruments.')
    put('last-event', d.lastEvent ? `LAST EVENT / ${d.lastEvent}` : 'AWAITING EVENT')
    put('system', d.system || journey?.system)
    put('station', d.station || 'In flight / station not reported')
    put('ship', rawName(d.ship || journey?.ship))
    put('ship-name', d.shipName || 'Ship name unavailable')
    if (typeof s.Latitude === 'number' && typeof s.Longitude === 'number') {
      put('coords-label', 'SURFACE COORDINATES')
      put('coordinates', `${s.Latitude.toFixed(3)}° / ${s.Longitude.toFixed(3)}°${typeof s.Altitude === 'number' ? ` · ${num(s.Altitude)} M` : ''}`)
    } else {
      put('coords-label', 'GALACTIC COORDINATES')
      put('coordinates', Array.isArray(journey?.position) ? journey.position.map(num).join(' / ') + ' LY' : '—')
    }
    put('destination', s.Destination?.Name || journey?.destination || 'No target selected')
    renderRoute()
    window.updateCommandScope?.(journey)
    const fuel = typeof s.Fuel?.FuelMain === 'number' ? s.Fuel.FuelMain : journey?.fuel?.main
    const capacity = journey?.fuel?.capacity
    const fuelUsable = loaded && journey?.fuel?.usable === true && !stale
    put('fuel', typeof fuel === 'number' ? `${num(fuel)} t` : '—')
    put('fuel-capacity', fuelUsable ? typeof capacity === 'number' ? `OF ${num(capacity)} T` : 'CAPACITY UNKNOWN' : typeof fuel === 'number' ? 'LAST RECORDED' : 'NO FUEL RECORD')
    const fraction = typeof fuel === 'number' && typeof capacity === 'number' && capacity > 0 ? Math.max(0, Math.min(1, fuel / capacity)) : 0
    $('fuel-arc').style.strokeDashoffset = String(427.3 * (1 - fraction))
    $('fuel-arc').style.stroke = fraction < .25 ? '#f0bd88' : '#70e5e0'
    document.querySelector('.ship').classList.toggle('fuel-stale', !fuelUsable)
    $('transit-fill').style.width = `${Math.round(fraction * 100)}%`
    const reserve = journey?.fuel?.reserve
    $('transit-reserve').style.display = typeof reserve === 'number' && capacity > 0 ? 'block' : 'none'
    if (typeof reserve === 'number' && capacity > 0) $('transit-reserve').style.left = `${Math.max(0, Math.min(100, reserve / capacity * 100))}%`
    put('transit-fuel-label', typeof fuel === 'number' && typeof capacity === 'number' ? `${fuelUsable ? 'CURRENT' : 'LAST RECORDED'} ${num(fuel)} / ${num(capacity)} T` : 'FUEL RECORD UNAVAILABLE')
    put('transit-reserve-label', typeof reserve === 'number' ? `${num(reserve)} t` : 'Unverified')
    put('transit-scoop', journey?.fuel?.hasScoop === true ? 'Fitted' : journey?.fuel?.hasScoop === false ? 'Not fitted' : 'Unverified')
    const nextLeg = journey?.aligned && Array.isArray(journey.route) ? journey.route[0] : null
    put('transit-leg', nextLeg ? typeof nextLeg.distance === 'number' ? `${num(nextLeg.distance)} ly` : 'Distance unknown' : 'No plotted leg')
    put('transit-state', !loaded ? 'HISTORICAL RECORD' : !fuelUsable ? 'CHECK FUEL IN ELITE' : nextLeg ? 'ROUTE EXPORTED' : 'AWAITING ROUTE')
    put('transit-advice', !loaded ? 'Commander offline. These are the last recorded readings; verify fuel in Elite before departure.' : !fuelUsable ? 'Fuel telemetry is older than the planning window. Use the in-game gauge before jumping.' : journey?.routeAvailable && !journey.aligned ? 'The exported route does not start at this system. Replot it in Elite.' : !nextLeg ? 'Plot a route in Elite to see the next leg and fuel stops.' : fuel <= reserve ? 'Fuel is at or below the planning reserve. Refuel before the next jump.' : journey?.nextScoop ? `Next scoopable star in ${journey.nextScoop.jump} jump${journey.nextScoop.jump === 1 ? '' : 's'}. Check Journey for the full fuel plan.` : 'Next leg is recorded. Check Journey for fuel stops and route conditions.')
    const pips = Array.isArray(s.Pips) ? s.Pips.map(value => value / 2) : []
    for (const [index, id] of ['sys', 'eng', 'wep'].entries()) { put(id + '-value', typeof pips[index] === 'number' ? pips[index] : '—'); $(id + '-bar').style.width = typeof pips[index] === 'number' ? `${Math.max(0, Math.min(100, pips[index] / 4 * 100))}%` : '0%' }
    put('cargo', typeof s.Cargo === 'number' ? `${num(s.Cargo)} / ${d.cargoCapacity ?? '—'} t` : '—')
    put('firegroup', typeof s.FireGroup === 'number' ? String(s.FireGroup + 1) : '—')
    put('jump-range', typeof journey?.routeProfile?.maxJumpRange === 'number' ? `${num(journey.routeProfile.maxJumpRange)} ly` : '—')
    renderFlags(s, loaded)
    put('updated', Number.isFinite(timestamp) ? `STATUS EXPORTED ${new Date(timestamp).toLocaleTimeString()}${stale ? ' · STALE' : ''}` : 'Status export unavailable')
    const survey = explorer?.current === (d.system || journey?.system) ? explorer.currentSurvey : null
    put('survey-progress', survey?.allBodiesFound ? '100%' : typeof survey?.fssProgress === 'number' ? `${Math.round(survey.fssProgress * 100)}%` : '—')
    put('survey-bodies', typeof survey?.scanned === 'number' ? `${survey.scanned}${typeof survey.bodyCount === 'number' ? ` / ${survey.bodyCount}` : ''}` : '—')
    put('survey-mapped', survey?.mapped)
    put('survey-bio', survey?.biologicalSignals)
    put('profile', d.profile ? `ELITE PROFILE / ${d.profile.profile} · ${d.profile.resolution} · PERFORMANCE NOT BENCHMARKED` : 'ELITE GRAPHICS PROFILE UNAVAILABLE')
    put('clock', new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}))
  }
  async function refresh() {
    if (busy || document.hidden) return; busy = true
    try {
      const now = Date.now(), auxiliary = now >= nextAux
      const [stateResult, journeyResult, explorerResult] = await Promise.allSettled([read('/cockpit/state'), auxiliary ? read('/cockpit/journey') : Promise.resolve(null), auxiliary ? read('/cockpit/explorer') : Promise.resolve(null)])
      if (stateResult.status === 'fulfilled') state = stateResult.value
      if (journeyResult.status === 'fulfilled' && journeyResult.value) journey = journeyResult.value
      if (explorerResult.status === 'fulfilled' && explorerResult.value) explorer = explorerResult.value
      if (auxiliary) nextAux = now + 10000
      if (state) render()
      else put('notice', 'Local telemetry connection unavailable. Reopen Elite Cockpit to restart its service.')
    } finally { busy = false }
  }
  refresh()
  const timer = setInterval(refresh, 3500)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { nextAux = 0; refresh() } })
  window.addEventListener('pagehide', () => clearInterval(timer))
})()
