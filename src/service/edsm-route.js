const validName = name => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 100 && !/[\x00-\x1f]/.test(name)
const finite = value => typeof value === 'number' && Number.isFinite(value)

function createLookup(fetchImpl = fetch, now = () => Date.now()) {
  const cache = new Map(), pending = new Map()
  let nextAt = 0
  return async function lookup(input) {
    if (!Array.isArray(input) || input.length < 1 || input.length > 12 || input.some(name => !validName(name))) throw Object.assign(new Error('Choose 1 to 12 valid system names'), {status: 400})
    const names = [...new Map(input.map(name => [name.trim().toLowerCase(), name.trim()])).values()]
    const key = names.map(name => name.toLowerCase()).join('|'), time = now(), old = cache.get(key)
    if (old && time - old.time < 600000) return {...old.data, cache: 'hit'}
    if (pending.has(key)) return pending.get(key)
    if (time < nextAt) throw Object.assign(new Error('Community lookup cooldown; retry shortly'), {status: 429})
    nextAt = time + 5000
    const work = (async () => {
      const url = new URL('https://www.edsm.net/api-v1/systems')
      for (const name of names) url.searchParams.append('systemName[]', name)
      url.searchParams.set('showCoordinates', '1')
      url.searchParams.set('showPrimaryStar', '1')
      const response = await fetchImpl(url, {signal: AbortSignal.timeout(8000), redirect: 'error', headers: {Accept: 'application/json'}})
      if (!response.ok) throw Object.assign(new Error(`EDSM returned ${response.status}`), {status: 502})
      const body = await response.text()
      if (body.length > 300000) throw Object.assign(new Error('EDSM route response too large'), {status: 502})
      const raw = JSON.parse(body)
      if (!Array.isArray(raw)) throw Object.assign(new Error('EDSM route response invalid'), {status: 502})
      const reports = new Map(raw.filter(row => row && typeof row.name === 'string').map(row => [row.name.toLowerCase(), row]))
      const systems = names.map(name => {
        const row = reports.get(name.toLowerCase()), coords = row?.coords
        return {name, reported: Boolean(row), coordinates: coords && [coords.x, coords.y, coords.z].every(finite) ? {x: coords.x, y: coords.y, z: coords.z} : null, primaryStar: typeof row?.primaryStar?.type === 'string' ? row.primaryStar.type : null, scoopable: row?.primaryStar?.isScoopable === true ? true : row?.primaryStar?.isScoopable === false ? false : null}
      })
      const data = {source: 'EDSM community database', checkedAt: new Date(now()).toISOString(), systems, caveat: 'No community report is a lead to investigate, not proof that a star exists or is undiscovered. First discovery credit requires the in-game journal sale event.'}
      cache.set(key, {time: now(), data})
      return {...data, cache: 'miss'}
    })()
    pending.set(key, work)
    try { return await work } finally { pending.delete(key) }
  }
}

module.exports = {createLookup}
