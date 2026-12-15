'use strict'
// The guide: one best next step for an explorer, read from the journal and the unseen census.
// It only advises. Nothing here sends a key press or flies the ship.
const credits = n => Math.round(n).toLocaleString('en-US')
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
const short = (system, name) => name.startsWith(system) && name.length > system.length ? name.slice(system.length).trim() : name

function notes(s) {
  const out = []
  for (const b of s.bodies.filter(b => b.landable && (b.bio > 0 || b.footfallOpen)).sort((a, b) => b.bioValue - a.bioValue).slice(0, 3)) {
    const parts = []
    if(b.conflict)parts.push('conflicting biological reports')
    else if (b.genera?.length)parts.push(b.genera.join(', ')+(b.unresolved?' · '+b.unresolved+' unresolved':''))
    else if (b.bio) parts.push(plural(b.bio, 'biological signal') + (b.bioValue ? `, habitat estimate ${credits(b.bioValue)} CR` : ''))
    if (b.footfallOpen) parts.push('no prior footfall at scan')
    out.push({kind: 'land', text: `${short(s.system, b.name)}: ${parts.join(', ')}.`})
  }
  const c = s.carrying
  if (c && (c.firsts > 0 || c.value >= 5e6)) out.push({kind: 'warn', text: `You are carrying ${credits(c.value)} credits of unsold data${c.firsts ? `, including ${plural(c.firsts, 'first discovery candidate', 'first discoveries pending confirmation')}` : ''}. Sell it at a station before you risk the ship.`})
  return out
}

function nextStep({copilot: s, census = null, pending = false}) {
  if (!s || !s.system) return {kind: 'wait', level: 'idle', title: 'Waiting for Elite', text: 'Start the game and the guide follows along.', items: [], notes: []}
  const untouched = s.verdict === 'untouched', level = untouched ? 'untouched' : 'info', extra = notes(s)
  const step = (kind, title, text, more = {}) => ({kind, level, title, text, items: [], notes: extra, ...more})
  if (s.bodyCount == null) return step('honk', 'Fire the discovery scanner', untouched ? 'Arrival star untagged at scan. Check each body for discovery candidates.' : 'The scan counts the bodies in this system and shows what is left to find.')
  if (s.remaining > 0) return step('scan', `Resolve ${plural(s.remaining, 'body', 'bodies')} in the system scanner`,
    untouched ? `Arrival star untagged at scan. Check each body for first discovery candidates.` : `${s.scanned} of ${s.bodyCount} scanned. Check the remaining bodies for discovery candidates.`)
  const toMap = s.bodies.filter(b => b.worthMapping && !b.mapped).sort((a, b) => b.mapValue - a.mapValue)
  if (toMap.length) {
    const b = toMap[0]
    return step('map', `Map ${short(s.system, b.name)}`, `${b.kind}${b.terraformable ? ', terraformable' : ''}, ${credits(b.arrivalLs)} ls from arrival. Estimated ${credits(b.mapValue)} credits mapped, including the scan. Up to ${credits(b.mapValue-b.value)} extra.${toMap.length > 1 ? ` ${plural(toMap.length - 1, 'more body', 'more bodies')} worth mapping after it.` : ''}`,
      {items: toMap.slice(0, 4).map(b => ({name: short(s.system, b.name), detail: `${credits(b.mapValue)} credits mapped`}))})
  }
  const here = census && census.system === s.system ? census : null
  if (here && here.run.length) {
    const rank = here.run.slice().sort((a, b) => (b.reach === 'certain') - (a.reach === 'certain') || b.odds - a.odds), best = rank[0]
    const thin = best.odds < 15 ? ' Odds are thin in this region. Best odds shows where they are higher.' : ''
    return step('jump', `Plot to ${best.names[0]}`, `${best.odds}% model estimate for an untagged arrival star. ${best.reach === 'certain' ? 'One jump away.' : 'May need more than one jump.'}${best.names[1] ? ` If the galaxy map cannot find it, try ${best.names[1]}.` : ''}${thin}`,
      {copy: best.names[0], items: rank.slice(1, 4).map(r => ({name: r.names[0], detail: `${r.odds}%${r.reach === 'certain' ? ', one jump' : ''}`, copy: r.names[0]}))})
  }
  if (here) return step('frontier', 'No leads in searched reports', 'Coverage may be incomplete. Open Best odds and fly toward emptier space.')
  if (s.next) return step('route', `Jump to ${s.next.name}`, `Your plotted route continues${s.next.jumpsLeft ? `, ${plural(s.next.jumpsLeft, 'jump')} left` : ''}. ${pending ? 'Still looking for unseen systems around you.' : 'Select Discovery to look for unseen systems.'}`, {copy: s.next.name})
  return step('survey', 'System survey complete', pending ? 'Looking for unseen systems around you. This takes a few seconds.' : 'Select Discovery to search for new leads.')
}

// One census per system, started in the background the moment the journal shows a new system. A poll never waits for it.
function createGuideHandler({read, journeyReader, census}) {
  let forSystem = null, data = null, pending = false
  function refresh(system) {
    forSystem = system; data = null
    let j; try { j = journeyReader() } catch { return }
    if (!Array.isArray(j.position)) return
    pending = true
    Promise.resolve().then(() => census({system, position: j.position, jumpRange: j.routeProfile?.maxJumpRange ?? null}))
      .then(out => { if (forSystem === system) data = {...out, system} }, () => {}).finally(() => { if (forSystem === system) pending = false })
  }
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/guide') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      const {visited, ...s} = read()
      if (s.system && s.system !== forSystem) refresh(s.system)
      const mine = s.system === forSystem
      res.end(JSON.stringify({system: s.system, verdict: s.verdict, step: nextStep({copilot: s, census: mine ? data : null, pending: mine && pending}),
        scanned: s.scanned, bodyCount: s.bodyCount, carrying: s.carrying, record: s.record, unseen: mine && data ? data.unseen : null}))
    } catch { res.statusCode = 500; res.end(JSON.stringify({error: 'Could not read the journal'})) }
  }
}

module.exports = {nextStep, createGuideHandler}
