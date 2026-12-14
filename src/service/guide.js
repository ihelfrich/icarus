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
    if (b.bio) parts.push(plural(b.bio, 'biological signal') + (b.bioValue ? `, about ${credits(b.bioValue)} credits` : ''))
    if (b.footfallOpen) parts.push('first footfall is open')
    out.push({kind: 'land', text: `${short(s.system, b.name)}: ${parts.join(', ')}.`})
  }
  const c = s.carrying
  if (c && (c.firsts > 0 || c.value >= 5e6)) out.push({kind: 'warn', text: `You are carrying ${credits(c.value)} credits of unsold data${c.firsts ? `, including ${plural(c.firsts, 'first discovery', 'first discoveries')}` : ''}. Sell it at a station before you risk the ship.`})
  return out
}

function nextStep({copilot: s, census = null, pending = false}) {
  if (!s || !s.system) return {kind: 'wait', level: 'idle', title: 'Waiting for Elite', text: 'Start the game and the guide follows along.', items: [], notes: []}
  const untouched = s.verdict === 'untouched', level = untouched ? 'untouched' : 'info', extra = notes(s)
  const step = (kind, title, text, more = {}) => ({kind, level, title, text, items: [], notes: extra, ...more})
  if (s.bodyCount == null) return step('honk', 'Fire the discovery scanner', untouched ? 'Nobody has been here. The scan counts the bodies, and every one you resolve is a first discovery.' : 'The scan counts the bodies in this system and shows what is left to find.')
  if (s.remaining > 0) return step('scan', `Resolve ${plural(s.remaining, 'body', 'bodies')} in the system scanner`,
    untouched ? `Nobody has been here. Each of the ${s.bodyCount} bodies you scan is a first discovery with your name on it.` : `${s.scanned} of ${s.bodyCount} scanned. Someone found this system first, but unscanned bodies can still be yours.`)
  const toMap = s.bodies.filter(b => b.worthMapping && !b.mapped).sort((a, b) => b.mapValue - a.mapValue)
  if (toMap.length) {
    const b = toMap[0]
    return step('map', `Map ${short(s.system, b.name)}`, `${b.kind}${b.terraformable ? ', terraformable' : ''}, ${credits(b.arrivalLs)} ls from arrival. Worth about ${credits(b.mapValue)} credits mapped.${toMap.length > 1 ? ` ${plural(toMap.length - 1, 'more body', 'more bodies')} worth mapping after it.` : ''}`,
      {items: toMap.slice(0, 4).map(b => ({name: short(s.system, b.name), detail: `${credits(b.mapValue)} credits mapped`}))})
  }
  const here = census && census.system === s.system ? census : null
  if (here && here.run.length) {
    const rank = here.run.slice().sort((a, b) => (b.reach === 'certain') - (a.reach === 'certain') || b.odds - a.odds), best = rank[0]
    const thin = best.odds < 15 ? ' Odds are thin in this region. Best odds shows where they are higher.' : ''
    return step('jump', `Plot to ${best.names[0]}`, `${best.odds}% chance nobody has been there. ${best.reach === 'certain' ? 'One jump away.' : 'May need more than one jump.'}${best.names[1] ? ` If the galaxy map cannot find it, try ${best.names[1]}.` : ''}${thin}`,
      {copy: best.names[0], items: rank.slice(1, 4).map(r => ({name: r.names[0], detail: `${r.odds}%${r.reach === 'certain' ? ', one jump' : ''}`, copy: r.names[0]}))})
  }
  if (here) return step('frontier', 'Nothing unseen within 100 light years', 'Every system near you is on record. Open Best odds and fly toward emptier space.')
  if (s.next) return step('route', `Jump to ${s.next.name}`, `Your plotted route continues${s.next.jumpsLeft ? `, ${plural(s.next.jumpsLeft, 'jump')} left` : ''}. ${pending ? 'Still looking for unseen systems around you.' : 'No list of unseen systems for this position yet.'}`, {copy: s.next.name})
  return step('survey', 'This system is done', pending ? 'Looking for unseen systems around you. This takes a few seconds.' : 'No list of unseen systems for this position yet.')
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
