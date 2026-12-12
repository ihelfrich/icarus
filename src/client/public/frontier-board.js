(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const canvas = $('frontier-map'), ctx = canvas.getContext('2d', {alpha: false})
  const touch = new URLSearchParams(location.search).get('surface') === 'touch'
  let explorer = null, points = [], mapPoints = [], scouts = [], hover = null, selected = null, selectedScout = null, scope = 'local', checking = false
  const fmt = value => new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(value)
  const key = row => String(row.address ?? row.name)
  const position = row => Array.isArray(row.position) && row.position.length === 3 && row.position.every(Number.isFinite)
  const distance = (a, b) => position(a) && position(b) ? Math.hypot(...a.position.map((v, i) => v - b.position[i])) : null
  const currentPosition = () => {
    const p = explorer?.navigation?.position
    return Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) ? {position: p} : (explorer?.systems || []).find(row => row.name === explorer?.current && position(row)) || null
  }
  function scoutDetail(row) {
    const origin = currentPosition(), ly = distance(origin, row)
    const range = explorer?.navigation?.maxJumpRange
    const leg = ly === null ? 'position unavailable' : `${fmt(ly)} ly direct from last position`
    const jumps = ly !== null && Number.isFinite(range) && range > 0 ? ` · at least ${Math.ceil(ly / range)} jump${Math.ceil(ly / range) === 1 ? '' : 's'} at ${fmt(range)} ly recorded maximum` : ''
    return `${leg}${jumps}`
  }
  function selectScout(row) {
    if (distance(currentPosition(), row) > 250) setScope('all')
    selectedScout = row.name; selected = null; hover = null
    $('system-query').value = row.name
    $('watch-status').textContent = `${row.name} · ${scoutDetail(row)}. Enter this name in Elite’s Galaxy Map to plot and verify a real route.`
    for (const button of $('watch-results').querySelectorAll('.watch-row')) button.setAttribute('aria-current', String(button.dataset.name === row.name))
    draw()
  }
  function setScope(value) {
    scope = value
    for (const button of document.querySelectorAll('[data-scope]')) button.setAttribute('aria-pressed', String(button.dataset.scope === value))
    for (const button of $('watch-results').querySelectorAll('.watch-row[data-far="true"]')) {
      const state = button.querySelector('.watch-state')
      if (state) state.textContent = value === 'all' ? 'ON MAP' : 'FAR'
    }
    draw()
  }
  for (const button of document.querySelectorAll('[data-scope]')) button.addEventListener('click', () => setScope(button.dataset.scope))
  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height || !ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2), pw = Math.round(width * dpr), ph = Math.round(height * dpr)
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const bg = ctx.createRadialGradient(width * .46, height * .42, 10, width * .46, height * .42, width * .8)
    bg.addColorStop(0, '#1b4058'); bg.addColorStop(.48, '#0b2740'); bg.addColorStop(1, '#071725')
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height)
    for (let i = 0; i < 115; i++) {
      const x = ((i * 223.733 + 13) % 997) / 997 * width, y = ((i * 377.197 + 41) % 991) / 991 * height
      ctx.fillStyle = i % 9 === 0 ? '#ead1b58a' : '#b9deed48'
      ctx.beginPath(); ctx.arc(x, y, i % 13 === 0 ? 1.1 : .55, 0, Math.PI * 2); ctx.fill()
    }
    ctx.strokeStyle = '#8bb8c416'; ctx.lineWidth = 1
    for (let i = 1; i < 8; i++) { const x = width * i / 8, y = height * i / 8; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke() }
    const rows = (explorer?.systems || []).filter(position).slice().reverse()
    if (!rows.length) {
      $('frontier-caption').textContent = 'No recorded coordinates yet. Enter Elite and jump to a system.'
      points = []; mapPoints = []; return
    }
    const reported = scouts.filter(position).filter(row => !rows.some(visited => visited.name.toLowerCase() === row.name.toLowerCase())).filter(row => scope === 'all' || (distance(currentPosition(), row) ?? Infinity) <= 250)
    const all = [...rows, ...reported]
    const xs = all.map(row => row.position[0]), zs = all.map(row => row.position[2])
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2, midZ = (Math.min(...zs) + Math.max(...zs)) / 2
    const spanX = Math.max(1, Math.max(...xs) - Math.min(...xs)), spanZ = Math.max(1, Math.max(...zs) - Math.min(...zs))
    const scale = Math.min((width - 100) / spanX, (height - 92) / spanZ)
    points = rows.map(row => ({row, x: width / 2 + (row.position[0] - midX) * scale, y: height / 2 - (row.position[2] - midZ) * scale}))
    const scoutPoints = reported.map(row => ({row, scout: true, x: width / 2 + (row.position[0] - midX) * scale, y: height / 2 - (row.position[2] - midZ) * scale}))
    mapPoints = [...points, ...scoutPoints]
    const here = points.find(point => point.row.name === explorer.current) || points.at(-1)
    for (const radius of [55, 108, 170, 238]) { ctx.beginPath(); ctx.arc(here.x, here.y, radius, 0, Math.PI * 2); ctx.strokeStyle = '#9ed8dc14'; ctx.stroke() }
    ctx.beginPath(); points.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
    ctx.strokeStyle = '#947dd560'; ctx.lineWidth = 5; ctx.shadowColor = '#b79bff'; ctx.shadowBlur = 17; ctx.stroke(); ctx.shadowBlur = 0
    ctx.strokeStyle = '#c3affc'; ctx.lineWidth = 1.5; ctx.stroke()
    if (scoutPoints.length) {
      ctx.setLineDash([4, 6]); ctx.strokeStyle = '#f0bd8677'; ctx.lineWidth = 1
      for (const point of scoutPoints) { ctx.beginPath(); ctx.moveTo(here.x, here.y); ctx.lineTo(point.x, point.y); ctx.stroke() }
      ctx.setLineDash([])
    }
    for (const point of points) {
      const current = point === here, active = point === hover || key(point.row) === selected
      const color = current ? '#f3c28f' : point.row.candidates ? '#c7a8fc' : '#85e7e0'
      if (current || active) { ctx.beginPath(); ctx.arc(point.x, point.y, current ? 15 : 12, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.globalAlpha = .75; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1 }
      ctx.shadowColor = color; ctx.shadowBlur = current ? 22 : 12; ctx.fillStyle = color
      ctx.beginPath(); ctx.arc(point.x, point.y, current ? 6 : active ? 5 : 3.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0
    }
    for (const point of scoutPoints) {
      const active = point === hover || point.row.name === selectedScout
      ctx.strokeStyle = '#f5c587'; ctx.lineWidth = active ? 2 : 1.4; ctx.fillStyle = active ? '#f5c587' : '#c89b67'
      ctx.save(); ctx.translate(point.x, point.y); ctx.rotate(Math.PI / 4)
      ctx.strokeRect(-6, -6, 12, 12); if (active) ctx.fillRect(-3, -3, 6, 6)
      ctx.restore()
    }
    const focus = hover || mapPoints.find(point => point.scout ? point.row.name === selectedScout : key(point.row) === selected) || here
    const text = focus.row.name, labelX = Math.min(width - 15, Math.max(15, focus.x + 12)), labelY = Math.max(20, focus.y - 14)
    ctx.font = '600 11px ui-monospace, monospace'; ctx.lineWidth = 3; ctx.strokeStyle = '#061827'; ctx.fillStyle = '#f1fbff'
    ctx.textAlign = labelX + ctx.measureText(text).width > width - 15 ? 'right' : 'left'
    ctx.strokeText(text, labelX, labelY); ctx.fillText(text, labelX, labelY)
    $('frontier-caption').textContent = focus.scout ? `${focus.row.name} · EDSM report · ${scoutDetail(focus.row)}` : `${focus.row.name} · ${fmt(focus.row.scanned || 0)} scans${focus.row.candidates ? ` · ${fmt(focus.row.candidates)} unclaimed at scan` : ''}`
  }
  function nearest(event) {
    const bounds = canvas.getBoundingClientRect(), x = event.clientX - bounds.left, y = event.clientY - bounds.top
    let best = null, distance = 22 * 22
    for (const point of mapPoints) { const d = (point.x - x) ** 2 + (point.y - y) ** 2; if (d < distance) { best = point; distance = d } }
    return best
  }
  canvas.addEventListener('pointermove', event => { const next = nearest(event); if (next !== hover) { hover = next; draw() } })
  canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; draw() } })
  canvas.addEventListener('click', event => { const point = nearest(event); if (!point) return; if (point.scout) return selectScout(point.row); selectedScout = null; selected = key(point.row); draw(); window.dispatchEvent(new CustomEvent('elite:select-explorer-system', {detail: selected})) })
  new ResizeObserver(draw).observe(canvas)
  window.addEventListener('elite:explorer', event => { explorer = event.detail; $('watch-route').disabled = !(explorer.upcoming || []).length; draw() })
  $('watch-route').addEventListener('click', () => { const names = (explorer?.upcoming || []).map(row => row.name).filter(Boolean).slice(0, 12); if (names.length) { $('watch-names').value = names.join('\n'); $('watch-status').textContent = `${names.length} plotted system names loaded. Press Check to ask EDSM.` } })
  $('watch-check').addEventListener('click', async () => {
    if (checking) return
    const names = [...new Set($('watch-names').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean))]
    if (!names.length || names.length > 12 || names.some(name => name.length > 100)) { $('watch-status').textContent = 'Enter 1 to 12 system names, each at most 100 characters.'; return }
    checking = true; $('watch-check').disabled = true; $('watch-status').textContent = `Checking ${names.length} chosen names with EDSM…`
    try {
      const params = new URLSearchParams(); for (const name of names) params.append('name', name)
      const response = await fetch(`${touch ? '/api/edsm-route' : '/cockpit/edsm-route'}?${params}`, {cache: 'no-store', signal: AbortSignal.timeout(12000)})
      const data = await response.json(); if (!response.ok) throw Error(data.error || 'Community lookup unavailable')
      const box = $('watch-results'); box.replaceChildren()
      scouts = data.systems.filter(row => row.reported && row.coordinates && [row.coordinates.x, row.coordinates.y, row.coordinates.z].every(Number.isFinite)).map(row => ({...row, position: [row.coordinates.x, row.coordinates.y, row.coordinates.z]}))
      selectedScout = null; draw()
      for (const row of data.systems) {
        const button = document.createElement('button'); button.type = 'button'; button.className = `watch-row${row.reported ? '' : ' unreported'}`
        const info = document.createElement('span'), name = document.createElement('strong'), note = document.createElement('small'), state = document.createElement('span')
        const scout = scouts.find(item => item.name === row.name)
        const visited = (explorer?.systems || []).find(item => item.name.toLowerCase() === row.name.toLowerCase())
        name.textContent = row.name; note.textContent = row.reported ? [row.primaryStar, row.scoopable === true ? 'Scoopable reported' : row.scoopable === false ? 'Not scoopable in report' : null, scout ? scoutDetail(scout) : 'No reported coordinates'].filter(Boolean).join(' · ') : 'No matching EDSM community entry · position and route unknown'
        state.className = 'watch-state'; state.textContent = visited ? 'VISITED' : scout ? scope === 'all' || (distance(currentPosition(), scout) ?? Infinity) <= 250 ? 'ON MAP' : 'FAR' : row.reported ? 'REPORTED' : 'NO REPORT'
        button.dataset.name = row.name
        if (scout && !visited && (distance(currentPosition(), scout) ?? Infinity) > 250) button.dataset.far = 'true'
        info.append(name, note); button.append(info, state)
        button.addEventListener('click', () => {
          if (visited) { selected = key(visited); selectedScout = null; draw(); window.dispatchEvent(new CustomEvent('elite:select-explorer-system', {detail: selected})) }
          else if (scout) selectScout(scout)
          else { $('system-query').value = row.name; $('watch-status').textContent = `${row.name} has no EDSM coordinates. Look it up in Elite’s Galaxy Map; no discovery or route claim is possible from this report.` }
        })
        box.append(button)
      }
      $('watch-status').textContent = `${scouts.length} reported positions available · ${data.systems.filter(row => !row.reported).length} names without an EDSM report · checked ${new Date(data.checkedAt).toLocaleTimeString()}. Local map shows scouts within 250 ly; select a distant result for the all distance view. Direct distance and minimum jumps are guides; plot the actual route in Elite.`
    } catch (error) { $('watch-status').textContent = `EDSM watch unavailable: ${error.message}. No discovery status inferred.` }
    finally { checking = false; $('watch-check').disabled = false }
  })
})()
