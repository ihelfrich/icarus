'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { identifier } = require('./expedition-log')
const { liveOptionsDir } = require('./elite-options')
const { nextStep } = require('./guide')
const objectives = ['Survey', 'Biology', 'Route', 'Discovery', 'Trade']
const num = (n) => Math.round(n).toLocaleString('en-US')
function readiness(f, dir, now) {
  let status
  try {
    status = JSON.parse(fs.readFileSync(path.join(dir, 'Status.json'), 'utf8'))
  } catch {}
  const t = Date.parse(status?.timestamp),
    age = Math.floor((now - t) / 1000)
  const reason = !f.logged
    ? 'Session ended'
    : !f.location || !f.load
      ? 'Waiting for location'
      : !Number.isFinite(t) || !Number.isFinite(status.Flags)
        ? 'Status unavailable'
        : t < Date.parse(f.load) || age > 90 || age < -5
          ? 'Status out of date'
          : 'Live'
  return {
    live: reason === 'Live',
    reason,
    statusAt: status?.timestamp || null,
  }
}
function planStore(file) {
  let db = {}
  if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8'))
  const get = (id) =>
    db[id] || {
      revision: identifier(id + '-initial'),
      objective: 'Survey',
      pin: null,
      minutes: null,
      hurdle: 10000000,
    }
  function save(id, input, targets) {
    if (!id || !input || get(id).revision !== input.revision) return 409
    const next = { ...get(id), revision: crypto.randomUUID() }
    switch (input.action) {
      case 'objective':
        if (!objectives.includes(input.value)) return 400
        next.objective = input.value
        break
      case 'pin': {
        const t = targets.find((t) => t.id === input.value)
        if (!t) return 409
        next.pin = { id: t.id, system: t.system, body: t.name }
        break
      }
      case 'clear':
        next.pin = null
        break
      case 'timing': {
        const { minutes, hurdle } = input.value || {}
        if (
          (minutes !== null &&
            (!Number.isInteger(minutes) || minutes < 1 || minutes > 180)) ||
          !Number.isInteger(hurdle) ||
          hurdle < 0 ||
          hurdle > 1e9
        )
          return 400
        next.minutes = minutes
        next.hurdle = hurdle
        break
      }
      case 'minutes':
        if (
          input.value !== null &&
          (!Number.isInteger(input.value) ||
            input.value < 1 ||
            input.value > 180)
        )
          return 400
        next.minutes = input.value
        break
      case 'hurdle':
        if (
          !Number.isInteger(input.value) ||
          input.value < 0 ||
          input.value > 1000000000
        )
          return 400
        next.hurdle = input.value
        break
      default:
        return 400
    }
    const updated = { ...db, [id]: next }
    fs.writeFileSync(file + '.tmp', JSON.stringify(updated), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
    db = updated
    return 200
  }
  return { get, save }
}
function opportunities(s, plan, j) {
  const f = s.flight,
    pace = f.timing,
    range = f.range || j.routeProfile?.maxJumpRange
  const leg =
    j.timing?.sampleCount >= 3 && j.timing.medianSeconds > 0
      ? j.timing.medianSeconds / 60
      : 1
  const rows = []
  for (const b of [
    ...s.bodies.map((b) => ({
      ...b,
      system: s.system,
      distance: 0,
      position: f.position,
    })),
    ...(s.returns || []),
  ]) {
    const id = identifier([b.system, b.bodyId ?? b.name].join('|')),
      pinned = plan.pin?.id === id
    if (
      b.isStar ||
      (!pinned &&
        !b.bio &&
        !b.worthMapping &&
        !(b.terraformable && !b.mapped) &&
        !b.footfallOpen)
    )
      continue
    const jumps =
      b.distance === 0
        ? 0
        : range > 0 && Number.isFinite(b.distance)
          ? Math.ceil(b.distance / range)
          : null
    const cruise = 0.9 * Math.log1p(b.arrivalLs / 50)
    const mapping = b.mapped ? 0 : (pace.map.minutes ?? 1.5 + cruise)
    const surface =
      b.bio && b.landable && !b.organic.some((x) => x.stage === 'Analyse')
        ? (pace.surface.minutes ?? 4 + (pace.sample.minutes ?? 5) * b.bio) +
          (b.mapped ? cruise : 0)
        : 0
    const minutes =
      plan.minutes ??
      (jumps == null ? null : Math.max(1, mapping + surface + 2 * jumps * leg))
    const delta = b.mapped ? 0 : Math.max(0, b.high - b.value),
      low = b.mapped ? 0 : Math.max(0, b.low - b.value)
    const rate = minutes ? delta / minutes : 0
    rows.push({ ...b, id, jumps, minutes, delta, lowDelta: low, rate })
  }
  return rows.sort(
    (a, b) =>
      Number(!!b.bio) - Number(!!a.bio) ||
      Number(!!b.atmosphere) - Number(!!a.atmosphere) ||
      b.rate - a.rate ||
      a.arrivalLs - b.arrivalLs,
  )
}
function decide(s, plan, targets, route, health, trade, census, pending) {
  const make = (kind, title, text, copy) => ({
    kind,
    title,
    text,
    copy,
    level: 'info',
    items: [],
    notes: [],
  })
  if (!health.live)
    return {
      ...make(
        'wait',
        health.reason,
        s.system
          ? 'Last seen in ' + s.system + '. Waiting for fresh flight data.'
          : 'Start Elite and load a commander.',
      ),
      level: 'idle',
    }
  if (trade && ['land', 'denied', 'request'].includes(trade.kind)) return trade
  const map=s.flight?.maps?.[0]
  const elapsed=Date.now()-Date.parse(map?.at)
  if(map?.used && elapsed>=0 && elapsed<25_000){
    const target=map.target
    const message=target?(map.used>target?(map.used-target)+' over target · lower estimate applied':'Efficiency target met'):'Target unavailable'
    const b=targets.find(t=>t.system===s.system&&t.mapped&&t.probes?.at===map.at)
    return make('probes',map.used+' probes · '+message,map.body+(target?' · target '+target:'')+(b?.genera.length?' · '+b.genera.join(', '):''))
  }
  if (plan.objective === 'Trade')
    return (
      trade ||
      make('wait', 'Price book unavailable', 'Check the market in Elite.')
    )
  const pin = plan.pin,
    chosen = targets.find((t) => t.id === pin?.id)
  if (pin && pin.system !== s.system)
    return make(
      'return',
      'Return to ' + pin.system,
      'Pinned body ' +
        pin.body +
        '. Check range and plot in Elite.' +
        (route
          ? ' Current destination remains ' + route.destination + '.'
          : ''),
      pin.system,
    )
  if (pin && !chosen)
    return make(
      'wait',
      'Recheck ' + pin.body,
      'Pinned target has no current scan. Refresh the system survey.',
    )
  const bio =
    chosen ||
    targets.find(
      (b) =>
        b.system === s.system &&
        b.bio &&
        !b.organic.some((o) => o.stage === 'Analyse'),
    )
  if (chosen || (bio && plan.objective === 'Biology')) {
    const b = bio
    if (b.conflict)
      return make(
        'review',
        'Recheck ' + b.name,
        'Conflicting biological reports. No payout estimate.',
      )
    if (b.organic.length)
      return make(
        'sample',
        b.name + ' · ' + b.organic.at(-1).stage,
        b.organic.map((o) => o.species + ' · ' + o.stage).join(', ') +
          '. Check sale records separately.',
      )
    if (b.genera.length)
      return make(
        'sample',
        b.name + ' · ' + b.genera.join(', '),
        'Genus recorded. Species unconfirmed.' +
          (b.unresolved ? ' ' + b.unresolved + ' signals unresolved.' : ''),
      )
    if (!b.mapped)
      return make(
        'map',
        'Map ' + b.name,
        b.bio
          ? 'Identify ' + b.bio + ' biological signal(s) before landing.'
          : 'Up to ' + num(b.delta) + ' additional CR estimated.',
      )
    return make(
      'review',
      'Review ' + b.name,
      'Mapping recorded. Clear the pin when ready.',
    )
  }
  if (plan.objective === 'Route' && route)
    return make(
      'route',
      'Next jump · ' + route.next,
      route.remaining + ' legs to ' + route.destination + '.',
      route.next,
    )
  if (plan.objective === 'Route')
    return make('wait', 'No aligned route', 'Plot a destination in Elite.')
  const step = nextStep({
    copilot: {
      ...s,
      next: route ? { name: route.next, jumpsLeft: route.remaining } : null,
    },
    census: plan.objective === 'Discovery' ? census : null,
    pending,
  })
  if (plan.objective === 'Survey' && step.kind === 'survey' && bio)
    return make(
      'survey',
      'Review ' + bio.name,
      'Survey complete. ' +
        targets.filter((b) => b.system === s.system && b.bio).length +
        ' bodies have biological signals. Pin one or continue.',
    )
  return step
}
function createExpedition({
  read,
  dir,
  file,
  journeyReader,
  tradeReader,
  census,
  now = Date.now,
}) {
  const store = planStore(file)
  let cache = {},
    diagnostics = {},
    checked = -Infinity
  function snapshot(full) {
    const s = read(),
      f = s.flight,
      plan = store.get(s.commanderKey),
      j = journeyReader()
    const health = readiness(f, dir, now())
    const route =
      j.aligned && j.system === s.system && j.route?.length
        ? {
            next: j.route[0].system,
            destination: j.destination,
            remaining: j.route.length,
          }
        : null
    const targets = opportunities(s, plan, j)
    const key = [s.commanderKey, s.system, f.load].join('|')
    if (cache.key !== key) cache = { key }
    if (
      health.live &&
      plan.objective === 'Discovery' &&
      j.system === s.system &&
      Array.isArray(j.position) &&
      !cache.pending &&
      (!cache.at || now() - cache.at > (cache.data ? 600000 : 60000))
    ) {
      const entry = cache
      entry.pending = true
      Promise.resolve()
        .then(() =>
          census({
            system: s.system,
            position: j.position,
            jumpRange: f.range,
          }),
        )
        .then((data) => (entry.data = data))
        .catch(() => (entry.data = null))
        .finally(() => {
          entry.pending = false
          entry.at = now()
        })
    }
    let trade
    if (health.live)
      try {
        const t = tradeReader()
        if (t?.system === s.system) trade = t.step
      } catch {}
    const step = decide(
      s,
      plan,
      targets,
      route,
      health,
      trade,
      cache.data,
      cache.pending,
    )
    const brief = {
      system: s.system,
      plan,
      health,
      route,
      step,
      checkedAt: new Date(now()).toISOString(),
      scanned: s.scanned,
      bodyCount: s.bodyCount,
      verdict: s.verdict,
      carrying: s.carrying,
      record: s.record,
      unseen: cache.data?.unseen ?? null,
    }
    if (!full) return brief
    if (now() - checked > 30000) {
      const which = (p) => p?.split('/bottles/')[1]?.split('/')[0] || null
      let profile
      try {
        profile = JSON.parse(
          fs.readFileSync(
            path.join(path.dirname(file), 'performance.json'),
            'utf8',
          ),
        )
      } catch {}
      diagnostics = {
        options: which(liveOptionsDir()),
        journal: which(fs.realpathSync(dir)),
        profile: profile?.profile || null,
        measured: profile?.measured === true,
      }
      checked = now()
    }
    const local = targets.filter((x) => x.system === s.system),
      away = targets
        .filter((x) => x.system !== s.system)
        .sort((a, b) => b.rate - a.rate)
    return {
      ...brief,
      editable: !!s.commanderKey,
      flight: f,
      diagnostics,
      calibration: s.calibration,
      targets: [
        ...local,
        ...away.filter((t, i) => i < 60 || t.id === plan.pin?.id),
      ],
      alternatives: away.length,
      pace: j.timing,
      objectives,
    }
  }
  return async (req, res, next) => {
    const url = req.url.split('?')[0]
    if (!['/cockpit/expedition', '/cockpit/guide'].includes(url)) return next()
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const send = (status, data = {}) => {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    try {
      if (req.method === 'GET')
        return send(200, snapshot(url === '/cockpit/expedition'))
      if (req.method !== 'POST' || url !== '/cockpit/expedition')
        return send(405)
      if (
        !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '') ||
        !/^((127\.0\.0\.1|localhost):\d+)$/.test(req.headers.host) ||
        (req.headers.origin &&
          req.headers.origin !== 'http://' + req.headers.host)
      )
        return send(403)
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 512) return send(413)
      }
      let input
      try {
        input = JSON.parse(body)
      } catch {
        return send(400)
      }
      const s = read(),
        plan = store.get(s.commanderKey)
      return send(
        store.save(
          s.commanderKey,
          input,
          opportunities(s, plan, journeyReader()),
        ),
      )
    } catch {
      return send(503, { error: 'Expedition data unavailable' })
    }
  }
}
module.exports = {
  createExpedition,
  decide,
  opportunities,
  planStore,
  readiness,
}
