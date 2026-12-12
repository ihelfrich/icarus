const validPosition = value => Array.isArray(value) && value.length === 3 && value.every(x => typeof x === 'number' && Number.isFinite(x))
const radii = new Set([20, 40, 80])
async function readBounded(response) {
  const limit = 2000000
  if (Number(response.headers?.get?.('content-length')) > limit) throw Object.assign(new Error('EDSM nearby response too large'), {status: 502})
  if (!response.body?.getReader) {
    const text = await response.text()
    if (Buffer.byteLength(text) > limit) throw Object.assign(new Error('EDSM nearby response too large'), {status: 502})
    return text
  }
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let bytes = 0, text = ''
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) { reader.cancel(); throw Object.assign(new Error('EDSM nearby response too large'), {status: 502}) }
      text += decoder.decode(value, {stream: true})
    }
    return text + decoder.decode()
  } finally { reader.releaseLock() }
}

function createLookup(fetchImpl = fetch, now = () => Date.now()) {
  const cache = new Map(), pending = new Map()
  let nextRequestAt = 0
  return async function lookup(position, radius = 20) {
    if (!validPosition(position)) throw Object.assign(new Error('No recorded galactic coordinates'), {status: 409})
    if (!radii.has(radius)) throw Object.assign(new Error('Choose a 20, 40, or 80 ly radius'), {status: 400})
    const key = `${position.join(',')}/${radius}`, time = now(), old = cache.get(key)
    if (old && time - old.time < 600000) return {...old.data, cache: 'hit'}
    if (pending.has(key)) return pending.get(key)
    if (time < nextRequestAt) throw Object.assign(new Error('Community map cooldown; retry shortly'), {status: 429})
    nextRequestAt = time + 5000
    const work = (async () => {
      const url = new URL('https://www.edsm.net/api-v1/sphere-systems')
      for (const [key, value] of [['x', position[0]], ['y', position[1]], ['z', position[2]], ['radius', radius], ['showCoordinates', 1], ['showPrimaryStar', 1]]) url.searchParams.set(key, String(value))
      const response = await fetchImpl(url, {signal: AbortSignal.timeout(8000), redirect: 'error', headers: {Accept: 'application/json'}})
      if (!response.ok) throw Object.assign(new Error(`EDSM nearby map returned ${response.status}`), {status: 502})
      const raw = await readBounded(response)
      const rows = JSON.parse(raw)
      if (!Array.isArray(rows)) throw Object.assign(new Error('EDSM nearby response invalid'), {status: 502})
      const clean = rows.flatMap(row => {
        if (typeof row?.name !== 'string' || !row.name.trim() || row.name.length > 120) return []
        const p = [row.coords?.x, row.coords?.y, row.coords?.z]
        if (!validPosition(p)) return []
        const distance = Math.hypot(...p.map((value, i) => value - position[i]))
        if (distance > radius + .1) return []
        return [{name: row.name, position: p, distance, star: typeof row.primaryStar?.type === 'string' ? row.primaryStar.type.slice(0, 80) : null, scoopable: typeof row.primaryStar?.isScoopable === 'boolean' ? row.primaryStar.isScoopable : null}]
      }).sort((a, b) => a.distance - b.distance)
      const data = {source: 'EDSM community reports', checkedAt: new Date(now()).toISOString(), center: position, radius, returned: clean.length, plotted: Math.min(240, clean.length), truncated: clean.length > 240, systems: clean.slice(0, 240), notice: 'Community-reported systems are incomplete. An absent system is not proof of first discovery.'}
      cache.set(key, {time: now(), data})
      if (cache.size > 8) cache.delete(cache.keys().next().value)
      return {...data, cache: 'miss'}
    })()
    pending.set(key, work)
    try { return await work } finally { pending.delete(key) }
  }
}

module.exports = {createLookup}
