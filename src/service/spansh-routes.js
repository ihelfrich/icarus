'use strict'
// Route planning by Spansh (spansh.co.uk): neutron-highway routes and "road to riches" exploration routes.
// Spansh runs each request as a job: POST the parameters, then poll the result. Only system names and
// ship range are sent.
const BASE = 'https://spansh.co.uk/api'
const AGENT = 'EliteCockpit/1.0'
const fail = (status, message) => Object.assign(new Error(message), {status})
const finite = v => typeof v === 'number' && Number.isFinite(v)
const round1 = v => Math.round(v * 10) / 10
const cleanName = v => typeof v === 'string' && v.trim() && v.length <= 100 && !/[\x00-\x1f]/.test(v) ? v.trim() : null

function normalize(type, result) {
  if (type === 'neutron') {
    const stops = (result.system_jumps || []).filter(s => [s.x, s.y, s.z].every(finite)).map(s => ({system: s.system, position: [s.x, s.y, s.z], jumps: s.jumps || 0,
      distanceLy: round1(s.distance_jumped || 0), neutron: !!s.neutron_star, bodies: [], value: 0}))
    const name = v => v && typeof v === 'object' ? v.name ?? null : v ?? null
    return {type, from: name(result.source_system), to: name(result.destination_system), totalJumps: result.total_jumps ?? stops.reduce((n, s) => n + s.jumps, 0), distanceLy: round1(result.distance || 0), totalValue: 0, stops}
  }
  const stops = (Array.isArray(result) ? result : []).filter(s => [s.x, s.y, s.z].every(finite)).map(s => {
    const lc = String(s.name).toLowerCase() + ' '
    const bodies = (s.bodies || []).map(b => ({name: b.name, short: String(b.name).toLowerCase().startsWith(lc) ? b.name.slice(lc.length) : b.name, class: b.subtype || null,
      terraformable: !!b.is_terraformable, distanceLs: finite(b.distance_to_arrival) ? Math.round(b.distance_to_arrival) : null, value: b.estimated_mapping_value || b.estimated_scan_value || 0}))
    return {system: s.name, position: [s.x, s.y, s.z], jumps: s.jumps || 0, distanceLy: null, neutron: false, bodies, value: bodies.reduce((n, b) => n + b.value, 0)}
  })
  return {type, from: stops[0]?.system ?? null, to: stops.at(-1)?.system ?? null, totalJumps: stops.reduce((n, s) => n + s.jumps, 0), distanceLy: null, totalValue: stops.reduce((n, s) => n + s.value, 0), stops}
}

function request({type, from, to, range, efficiency = 60, radius = 50, minValue = 300000, maxResults = 25}) {
  from = cleanName(from); range = Number(range)
  if (!from) throw fail(400, 'Enter a starting system')
  if (!(range >= 5 && range <= 500)) throw fail(400, 'Jump range must be between 5 and 500 ly')
  if (type === 'neutron') {
    to = cleanName(to); efficiency = Number(efficiency)
    if (!to) throw fail(400, 'Enter a destination system')
    if (!(efficiency >= 1 && efficiency <= 100)) throw fail(400, 'Efficiency must be between 1 and 100')
    return {path: '/route', params: {efficiency, range, from, to}}
  }
  if (type === 'riches') {
    radius = Number(radius); minValue = Number(minValue); maxResults = Number(maxResults)
    if (!(radius >= 10 && radius <= 1000)) throw fail(400, 'Search radius must be between 10 and 1,000 ly')
    if (!(minValue >= 0 && minValue <= 5e6)) throw fail(400, 'Minimum value must be between 0 and 5,000,000 cr')
    if (!(maxResults >= 1 && maxResults <= 100)) throw fail(400, 'Choose between 1 and 100 systems')
    const to2 = cleanName(to)
    return {path: '/riches/route', params: {radius, range, from, ...(to2 ? {to: to2} : {}), max_results: maxResults, max_distance: 50000, min_value: minValue, use_mapping_value: 1}}
  }
  throw fail(400, 'Choose a neutron or a riches route')
}

function createPlanner({fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), maxPolls = 25} = {}) {
  const cache = new Map()
  let busy = null
  return async function plan(opts) {
    const {path, params} = request(opts)
    const key = JSON.stringify([path, params]).toLowerCase(), hit = cache.get(key)
    if (hit && now() - hit.at < 600000) return hit.data
    if (busy) throw fail(429, 'Another route is still being planned. Try again in a moment.')
    busy = (async () => {
      const headers = {Accept: 'application/json', 'User-Agent': AGENT}
      const submit = await fetchImpl(BASE + path, {method: 'POST', body: new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])), headers, signal: AbortSignal.timeout(10000), redirect: 'error'})
      const job = await submit.json().catch(() => ({}))
      if (!submit.ok || !job.job) throw fail(submit.status === 400 ? 400 : 502, job.error || 'Spansh did not accept the route request')
      for (let i = 0; i < maxPolls; i++) {
        await sleep(i < 4 ? 1000 : 2000)
        const r = await fetchImpl(`${BASE}/results/${encodeURIComponent(job.job)}`, {headers, signal: AbortSignal.timeout(10000), redirect: 'error'})
        const body = await r.json().catch(() => ({}))
        if (body.error) throw fail(r.status === 400 ? 400 : 502, body.error)
        if (body.status === 'ok' && body.result) {
          const data = {...normalize(opts.type, body.result), source: 'Spansh', plannedAt: new Date(now()).toISOString(),
            notice: 'Planned by Spansh from community data. Plot each stop in Elite’s Galaxy Map; confirm fuel and neutron boosts yourself.'}
          if (!data.stops.length) throw fail(404, 'Spansh found no route for those settings')
          cache.set(key, {at: now(), data}); if (cache.size > 50) cache.delete(cache.keys().next().value)
          return data
        }
      }
      throw fail(504, 'Spansh is still working on this route. Try again shortly.')
    })()
    try { return await busy } finally { busy = null }
  }
}

module.exports = {createPlanner, normalize}
