(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const ns = 'http://www.w3.org/2000/svg'
  const touch = new URLSearchParams(location.search).get('surface') === 'touch'
  const explorerEndpoint = touch ? '/api/explorer' : '/cockpit/explorer'
  const communityEndpoint = touch ? '/api/edsm-bodies' : '/cockpit/edsm-bodies'
  const previewName = new URLSearchParams(location.search).get('system')
  if (touch) $('back').href = '/atlas.html?surface=touch'
  if (previewName) {
    document.title = `${previewName} · System Atlas · Elite Cockpit`
    $('system-name').textContent = `Community preview · ${previewName}`
    $('notice').textContent = `COMMUNITY PREVIEW · NOT YOUR CURRENT LOCATION · EDSM reports only, no journal data for this system`
    $('refresh').hidden = true
    document.querySelector('.survey-brief').style.display = 'none'
    document.querySelector('.metrics').style.display = 'none'
  }
  const fmt = x => typeof x === 'number' && Number.isFinite(x) ? new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(x) : '—'
  const orbitDistance = metres => {
    if (typeof metres !== 'number' || !Number.isFinite(metres) || metres < 0) return null
    const au = metres / 149597870700
    if (au >= .01) return `${new Intl.NumberFormat(undefined, {maximumFractionDigits: au < 1 ? 3 : 2}).format(au)} AU`
    return metres >= 1000 ? `${fmt(metres / 1000)} km` : `${fmt(metres)} m`
  }
  const make = (tag, attrs = {}, content) => {
    const node = document.createElementNS(ns, tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
    if (content !== undefined) node.textContent = content
    return node
  }
  const caption = (group, x, y, value, size = 12, color = '#b9d1df', anchor = 'middle') => group.append(make('text', {x, y, fill: color, 'font-size': size, 'font-family': 'ui-monospace, SFMono-Regular, monospace', 'letter-spacing': '1.3', 'text-anchor': anchor}, value))
  let journal = null, community = null, current = '', selected = null, loading = false, communityBusy = false, payloadKey = ''
  const key = body => String(body.id ?? body.name).toLowerCase()
  const localBodies = () => Array.isArray(journal?.bodies) ? journal.bodies : []
  function bodies() {
    const local = localBodies().map(body => ({...body, source: 'journal'}))
    const names = new Set(local.map(body => body.name.toLowerCase()))
    for (const body of community?.bodies || []) if (!names.has(body.name.toLowerCase())) local.push({...body, source: 'community'})
    return local
  }
  const priority = body => body.terraformable || /earth.like|water world|ammonia world/i.test(body.class || '')
  const signalCount = body => journal?.signals?.find(x => x.name === body.name)?.bio || 0
  const bodyType = body => body.isStar ? 'star' : /earth.like|water world|biological/i.test(body.class || '') ? 'bio' : /icy|ice world/i.test(body.class || '') ? 'ice' : /metal|rock|lava/i.test(body.class || '') ? 'warm' : 'rock'
  const bodyName = body => body.name.startsWith(current + ' ') ? body.name.slice(current.length + 1) : body.name
  function detail() {
    const box = $('body-detail')
    box.replaceChildren()
    const body = bodies().find(item => key(item) === selected)
    if (!body) { box.textContent = 'Select a star or world to inspect its scan and orbital record.'; return }
    const head = document.createElement('div'); head.className = 'portrait-wrap'
    const portrait = document.createElement('div'); portrait.className = `portrait ${bodyType(body)}${body.source === 'community' ? ' community-portrait' : ''}`; portrait.setAttribute('aria-hidden', 'true')
    const text = document.createElement('div'), title = document.createElement('h3'), sub = document.createElement('p')
    title.textContent = body.name
    sub.textContent = [body.isStar ? `${body.class || 'Star'} class star` : body.class || 'Class unreported', body.terraformable ? 'Terraformable' : null, body.landable ? 'Landable' : null].filter(Boolean).join(' · ')
    text.append(title, sub); head.append(portrait, text); box.append(head)
    const source = document.createElement('div'); source.className = 'source-tag' + (body.source === 'community' ? ' community-source' : '')
    source.textContent = body.source === 'community' ? 'EDSM COMMUNITY REPORT / NOT YOUR SCAN' : 'YOUR LOCAL ELITE JOURNAL'; box.append(source)
    const parent = bodies().find(item => item.id != null && item.id === body.parentId)
    const rows = body.source === 'community' ? [
      ['Orbits', parent ? bodyName(parent) : null],
      ['Reported', body.updatedAt ? new Date(body.updatedAt).toLocaleDateString() : null],
      ['Distance from arrival', body.distanceLs == null ? null : `${fmt(body.distanceLs)} ls`],
      ['Orbit radius', orbitDistance(body.orbitalRadiusM)],
      ['Orbital period', body.orbitalPeriodS == null ? null : `${fmt(body.orbitalPeriodS / 86400)} days`]
    ] : [
      ['Orbits', parent ? bodyName(parent) : null],
      ['DSS mapping', body.mappedByCommander ? 'Mapped in your journal' : body.mappedPrior ? 'Already mapped at scan' : 'Not recorded'],
      ['Discovery at scan', body.wasDiscovered === false ? 'Unclaimed candidate' : body.wasDiscovered === true ? 'Previously discovered' : 'Unknown'],
      ['Distance from arrival', body.distanceLs == null ? null : `${fmt(body.distanceLs)} ls`],
      ['Orbit radius', orbitDistance(body.orbitalRadiusM)],
      ['Orbital period', body.orbitalPeriodS == null ? null : `${fmt(body.orbitalPeriodS / 86400)} days`],
      ['Surface gravity', body.gravity == null ? null : `${fmt(body.gravity / 9.80665)} g`],
      ['Temperature', body.temperature == null ? null : `${fmt(body.temperature)} K`],
      ['Atmosphere', body.atmosphere],
      ['Biological signals', signalCount(body) || null]
    ]
    const dl = document.createElement('dl')
    for (const [name, value] of rows) if (value !== null && value !== undefined && value !== '') {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = name; dd.textContent = String(value); dl.append(dt, dd)
    }
    box.append(dl)
    if (body.source === 'community') {
      const note = document.createElement('p'); note.className = 'community-note'; note.textContent = 'Community reports may be incomplete or old. This entry is not evidence that you scanned or discovered the body.'; box.append(note)
    } else {
      const organics = (journal?.organics || []).filter(item => item.bodyId === body.id)
      if (organics.length) { const p = document.createElement('p'); p.textContent = 'Organic samples: ' + organics.map(item => `${item.species} (${item.stage || 'stage unknown'})`).join(' · '); box.append(p) }
    }
  }
  function select(body) {
    selected = key(body)
    for (const node of $('body-list').children) node.setAttribute('aria-current', String(node.dataset.key === selected))
    detail(); draw()
  }
  function list() {
    const box = $('body-list'), scroll = box.scrollTop, query = $('filter').value.trim().toLowerCase()
    const all = bodies().filter(body => !query || `${body.name} ${body.class || ''} ${body.terraformable ? 'terraformable' : ''}`.toLowerCase().includes(query))
    all.sort((a, b) => Number(b.isStar) - Number(a.isStar) || (a.isStar ? a.name.localeCompare(b.name) : (a.orbitalRadiusM ?? Infinity) - (b.orbitalRadiusM ?? Infinity) || a.name.localeCompare(b.name)))
    box.replaceChildren()
    if (!all.length) { box.textContent = query ? 'No matching body in this register.' : 'No body scans recorded yet.'; detail(); return }
    for (const body of all) {
      const button = document.createElement('button'), name = document.createElement('strong'), meta = document.createElement('small')
      button.type = 'button'; button.dataset.key = key(body); button.className = (body.isStar ? 'star-body ' : '') + (body.source === 'community' ? 'community-body' : '')
      button.setAttribute('aria-current', String(key(body) === selected))
      name.textContent = bodyName(body)
      meta.textContent = [body.class || (body.isStar ? 'Star' : 'Class unknown'), body.source === 'community' ? 'EDSM report' : body.mappedByCommander ? 'Mapped by you' : body.mappedPrior ? 'Previously mapped' : 'Journal scan', signalCount(body) ? `${signalCount(body)} bio` : null].filter(Boolean).join(' · ')
      button.append(name, meta); button.addEventListener('click', () => select(body)); box.append(button)
    }
    box.scrollTop = scroll; detail()
  }
  function clickTarget(group, body, x, y, radius = 23) {
    const hit = make('circle', {cx: x, cy: y, r: radius, fill: 'transparent', class: 'mark', tabindex: 0, role: 'button', 'aria-label': `${body.name}, ${body.class || 'class unknown'}${body.source === 'community' ? ', EDSM report' : ''}`})
    hit.addEventListener('click', () => select(body))
    hit.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(body) } })
    group.append(hit)
  }
  function star(group, body, x, y, major) {
    const radius = major ? 27 : 17, cool = /^[MLTY]/i.test(body.class || ''), hue = cool ? '#fc9d8d' : '#ffd7a0'
    group.append(make('circle', {cx: x, cy: y, r: radius * 2.9, fill: hue, opacity: .18, filter: 'url(#star-glow)'}))
    group.append(make('circle', {cx: x, cy: y, r: radius * 1.6, fill: 'none', stroke: hue, 'stroke-opacity': .16, 'stroke-width': 1}))
    group.append(make('circle', {cx: x, cy: y, r: radius, fill: cool ? 'url(#star-cool)' : 'url(#star-hot)', stroke: hue, 'stroke-opacity': .7, 'stroke-width': 1.5}))
    if (selected === key(body)) group.append(make('circle', {cx: x, cy: y, r: radius + 13, fill: 'none', stroke: '#f6e4c7', 'stroke-width': 2, 'stroke-dasharray': '4 5'}))
    caption(group, x, y + radius + 29, bodyName(body), 13, '#f5dcbf')
    clickTarget(group, body, x, y, radius + 16)
  }
  function world(group, body, x, y, index) {
    const type = bodyType(body), color = priority(body) ? '#d9baff' : signalCount(body) ? '#ffc18d' : '#8bdce5'
    const radius = priority(body) ? 13 : 10
    if (selected === key(body) || priority(body)) group.append(make('circle', {cx: x, cy: y, r: radius + 11, fill: 'none', stroke: color, 'stroke-width': selected === key(body) ? 2 : 1, 'stroke-opacity': selected === key(body) ? .95 : .65}))
    group.append(make('circle', {cx: x, cy: y, r: radius + 5, fill: color, opacity: .12}))
    group.append(make('circle', {cx: x, cy: y, r: radius, fill: `url(#world-${type})`, stroke: color, 'stroke-width': 1.2}))
    if (body.source === 'community') group.append(make('circle', {cx: x, cy: y, r: radius + 7, fill: 'none', stroke: '#f3bd87', 'stroke-width': 1.5, 'stroke-dasharray': '2 4'}))
    if (selected === key(body) || index < 5 || priority(body)) caption(group, x, y - radius - 17, bodyName(body), 11, selected === key(body) ? '#ffffff' : '#b7d3df')
    clickTarget(group, body, x, y)
  }
  function draw() {
    const group = $('drawing'), all = bodies(), stars = all.filter(body => body.isStar), worlds = all.filter(body => !body.isStar)
    group.replaceChildren()
    $('empty').hidden = all.length > 0
    $('field-count').textContent = `${localBodies().length} JOURNAL BODIES${community?.bodies?.length ? ` / ${all.length - localBodies().length} COMMUNITY ONLY` : ''}`
    const baseX = 420, baseY = 332
    for (let r = 72; r <= 430; r += 72) group.append(make('circle', {cx: baseX, cy: baseY, r, fill: 'none', stroke: '#9cc4d2', 'stroke-opacity': r % 144 === 0 ? .11 : .06, 'stroke-width': 1, 'stroke-dasharray': r > 290 ? '3 10' : ''}))
    for (let angle = 0; angle < 360; angle += 30) { const rad = angle * Math.PI / 180; group.append(make('line', {x1: baseX + Math.cos(rad) * 291, y1: baseY + Math.sin(rad) * 291, x2: baseX + Math.cos(rad) * 300, y2: baseY + Math.sin(rad) * 300, stroke: '#a3c8d4', 'stroke-opacity': .27})) }
    if (journal?.fssProgress != null) {
      const progress = Math.max(0, Math.min(1, journal.fssProgress)), circumference = 2 * Math.PI * 302
      group.append(make('circle', {cx: baseX, cy: baseY, r: 302, fill: 'none', stroke: '#68e1d8', 'stroke-opacity': .8, 'stroke-width': 2, 'stroke-dasharray': `${circumference * progress} ${circumference}`, transform: `rotate(-90 ${baseX} ${baseY})`}))
      caption(group, baseX, 603, `FSS ${Math.round(progress * 100)}%`, 12, '#8de9e0')
    }
    const positions = new Map(), starPositions = new Map()
    const sortedStars = [...stars].sort((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity))
    sortedStars.forEach((body, index) => {
      const location = index === 0 ? [baseX, baseY] : index === 1 ? [840, 145] : index === 2 ? [905, 333] : index === 3 ? [840, 520] : [990, 105 + (index - 4) * 95]
      positions.set(body.id, location); starPositions.set(body.id, location)
    })
    if (!sortedStars.length) {
      group.append(make('circle', {cx: baseX, cy: baseY, r: 29, fill: 'none', stroke: '#f1bf8d', 'stroke-opacity': .45, 'stroke-width': 1.5, 'stroke-dasharray': '4 8'}))
      caption(group, baseX, baseY + 54, 'PRIMARY STAR UNRESOLVED', 11, '#9cb7c5')
    }
    const known = new Map(all.filter(body => body.id != null).map(body => [body.id, body]))
    const main = worlds.filter(body => !known.has(body.parentId) || known.get(body.parentId)?.isStar)
    const byParent = new Map()
    for (const body of main) { const parent = starPositions.has(body.parentId) ? body.parentId : sortedStars[0]?.id; if (!byParent.has(parent)) byParent.set(parent, []); byParent.get(parent).push(body) }
    for (const [parent, children] of byParent) {
      const origin = starPositions.get(parent) || [baseX, baseY], major = parent === sortedStars[0]?.id
      children.sort((a, b) => (a.orbitalRadiusM ?? Infinity) - (b.orbitalRadiusM ?? Infinity) || (a.id ?? Infinity) - (b.id ?? Infinity))
      const limit = major ? 235 : 120, start = major ? 73 : 42
      children.slice(0, 22).forEach((body, index) => {
        const rank = children.length > 1 ? index / (Math.min(children.length, 22) - 1) : .25
        const radius = start + rank * (limit - start), angle = -Math.PI / 2 + index * 2.399963 + (major ? 0 : 1.1)
        const x = origin[0] + Math.cos(angle) * radius, y = origin[1] + Math.sin(angle) * radius
        group.append(make('circle', {cx: origin[0], cy: origin[1], r: radius, fill: 'none', stroke: priority(body) ? '#d9baff' : '#a2cddd', 'stroke-opacity': selected === key(body) ? .5 : .2, 'stroke-width': selected === key(body) ? 1.5 : 1, 'stroke-dasharray': body.source === 'community' ? '2 6' : ''}))
        positions.set(body.id, [x, y]); world(group, body, x, y, index)
      })
    }
    const satellites = new Map()
    for (const body of worlds.filter(item => known.get(item.parentId) && !known.get(item.parentId).isStar)) {
      if (!satellites.has(body.parentId)) satellites.set(body.parentId, [])
      satellites.get(body.parentId).push(body)
    }
    for (const [parentId, children] of satellites) {
      const parent = positions.get(parentId); if (!parent) continue
      children.sort((a, b) => (a.orbitalRadiusM ?? Infinity) - (b.orbitalRadiusM ?? Infinity) || (a.id ?? Infinity) - (b.id ?? Infinity))
      let start = 0
      for (const [ring, capacity] of [4, 8, 12].entries()) {
        const items = children.slice(start, start + capacity); start += capacity
        if (!items.length) break
        const radius = [38, 70, 103][ring]
        group.append(make('circle', {cx: parent[0], cy: parent[1], r: radius, fill: 'none', stroke: '#b6d2dc', 'stroke-opacity': .27, 'stroke-width': 1, 'stroke-dasharray': ring ? '3 8' : ''}))
        items.forEach((body, index) => {
          const angle = -Math.PI / 2 + index * Math.PI * 2 / items.length + ring * .42
          const x = parent[0] + Math.cos(angle) * radius, y = parent[1] + Math.sin(angle) * radius
          positions.set(body.id, [x, y]); world(group, body, x, y, 20)
        })
      }
    }
    if (sortedStars.length > 1) {
      const [x, y] = starPositions.get(sortedStars[1].id)
      group.insertBefore(make('path', {d: `M ${baseX + 30} ${baseY - 20} Q 610 80 ${x - 25} ${y + 10}`, fill: 'none', stroke: '#f0b393', 'stroke-opacity': .3, 'stroke-width': 1.5, 'stroke-dasharray': '4 8'}), group.firstChild)
      caption(group, 693, 119, 'COMPANION STAR', 10, '#cba895')
    }
    for (const [index, body] of sortedStars.entries()) { const [x, y] = starPositions.get(body.id); star(group, body, x, y, index === 0) }
    if (all.length > positions.size && sortedStars.length) caption(group, 1040, 616, `${all.length - positions.size} MORE IN REGISTER`, 10, '#98b6c4', 'end')
  }
  function briefing() {
    const progress = journal?.allBodiesFound ? 100 : Math.max(0, Math.min(100, Math.round((journal?.fssProgress || 0) * 100)))
    $('brief-fill').style.width = `${progress}%`
    $('brief-track').setAttribute('aria-valuenow', String(progress))
    const targetButton = $('brief-target')
    targetButton.hidden = true; targetButton.onclick = null
    let stage = 'LOCAL SURVEY', title = 'Begin the sweep', copy = 'Use Discovery Scan and the FSS in Elite. Each recorded body will appear on this field as the journal updates.', foot = 'Actions take place in Elite.'
    if (journal) {
      const local = localBodies()
      const bioTarget = local.find(body => !body.isStar && signalCount(body) > 0)
      const firstMap = local.find(body => !body.isStar && !body.mapped && (body.terraformable || /earth[- ]?like|water world|ammonia world/i.test(body.class || '')))
      const candidate = local.find(body => !body.isStar && body.wasDiscovered === false && !body.mapped)
      if (!journal.allBodiesFound && progress < 100) {
        const count = Number.isFinite(journal.bodyCount) && Number.isFinite(journal.scanned) ? `${fmt(journal.scanned)} of ${fmt(journal.bodyCount)} reported bodies are in your journal.` : 'The FSS survey is still in progress.'
        stage = 'FSS / INCOMPLETE'; title = 'Resolve the remaining signals'; copy = `${count} Sweep the unresolved frequencies in Elite before leaving the system.`
      } else if (bioTarget) {
        stage = 'BIOLOGICAL LEAD'; title = 'Inspect the biological signal'; copy = `${bodyName(bioTarget)} has a recorded biological signal. Check its scan and approach details in Elite before a surface visit.`
        targetButton.hidden = false; targetButton.textContent = `Inspect ${bodyName(bioTarget)} ↗`; targetButton.onclick = () => select(bioTarget)
      } else if (firstMap || candidate) {
        const target = firstMap || candidate
        stage = firstMap ? 'MAPPING LEAD' : 'DISCOVERY CANDIDATE'; title = firstMap ? 'Review a promising unmapped world' : 'Review an unclaimed body'
        copy = firstMap ? `${bodyName(target)} is recorded as ${target.terraformable ? 'terraformable' : target.class || 'a survey priority'} and has no DSS map in your journal.` : `${bodyName(target)} was marked undiscovered at scan time. First discovery credit is only confirmed when you sell the data.`
        targetButton.hidden = false; targetButton.textContent = `Inspect ${bodyName(target)} ↗`; targetButton.onclick = () => select(target)
      } else {
        stage = 'SURVEY REVIEW'; title = 'Review this system before departure'; copy = `${fmt(journal.scanned)} bodies and ${fmt(journal.mapped)} DSS maps are in the local journal. Check Elite’s System Map for anything you still want to visit.`
      }
      foot = journal.lastSurveyAt ? `Last survey ${new Date(journal.lastSurveyAt).toLocaleTimeString()}` : 'No survey event recorded yet.'
    }
    $('brief-stage').textContent = stage; $('brief-title').textContent = title; $('brief-copy').textContent = copy; $('brief-foot').textContent = foot
  }
  function render(result) {
    if (current && current !== result.current) { community = null; selected = null; $('community-status').textContent = 'System changed. Load EDSM reports for the new system only if you want them.' }
    current = result.current || ''; journal = result.currentSurvey || null
    $('system-name').textContent = current || 'No current system'
    $('notice').textContent = `LOCAL JOURNAL · ${result.coverage?.journals ?? '?'} OF ${result.coverage?.totalJournals ?? '?'} FILES · ${journal?.lastSurveyAt ? 'LAST SURVEY ' + new Date(journal.lastSurveyAt).toLocaleString() : 'NO SURVEY EVENT YET'}`
    $('fss').textContent = journal?.allBodiesFound ? 'COMPLETE' : journal?.fssProgress == null ? '—' : `${Math.round(journal.fssProgress * 100)}%`
    $('scanned').textContent = fmt(journal?.scanned); $('mapped').textContent = fmt(journal?.mapped); $('bio').textContent = fmt(journal?.biologicalSignals)
    $('total-bodies').textContent = journal?.bodyCount != null ? `of ${fmt(journal.bodyCount)} bodies reported by Elite` : 'From your local journal'
    if (!bodies().some(body => key(body) === selected)) selected = bodies()[0] ? key(bodies()[0]) : null
    list(); draw(); briefing()
  }
  async function refresh() {
    if (loading) return; loading = true
    try {
      const response = await fetch(explorerEndpoint, {cache: 'no-store', signal: AbortSignal.timeout(5000)})
      if (!response.ok) throw Error('Explorer unavailable')
      const result = await response.json(), signature = JSON.stringify([result.current, result.currentSurvey, result.coverage])
      if (signature !== payloadKey) { payloadKey = signature; render(result) }
    } catch { $('notice').textContent = 'SYSTEM TELEMETRY UNAVAILABLE · PREVIOUSLY SHOWN DATA MAY BE STALE' }
    finally { loading = false }
  }
  async function loadCommunity() {
    if (communityBusy || !current) return
    communityBusy = true; $('community-load').disabled = true
    const system = current; $('community-status').textContent = `Checking community body reports for ${system}…`
    try {
      const response = await fetch(`${communityEndpoint}?name=${encodeURIComponent(system)}`, {cache: 'no-store', signal: AbortSignal.timeout(10000)})
      const result = await response.json(); if (!response.ok) throw Error(result.error || 'Lookup unavailable')
      if (system !== current) return
      community = result
      $('community-status').textContent = result.known ? `${result.bodies.length} EDSM body reports loaded. Entries absent from your journal appear with dashed amber rings; reports are not your scans.` : 'EDSM has no body report for this system. This says nothing about whether it is undiscovered.'
      list(); draw()
    } catch (error) { if (system === current) $('community-status').textContent = `Community lookup unavailable: ${error.message}` }
    finally { communityBusy = false; $('community-load').disabled = false }
  }
  $('filter').addEventListener('input', list)
  $('refresh').addEventListener('click', refresh)
  $('community-load').addEventListener('click', loadCommunity)
  if (previewName) {
    current = previewName
    list(); draw()
    loadCommunity()
  } else {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
    refresh()
    setInterval(() => { if (!document.hidden) refresh() }, 10000)
  }
})()
