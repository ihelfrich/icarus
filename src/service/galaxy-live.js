'use strict'
// Bounded in-memory ring of recent live events, read incrementally by cursor.

function createLiveFeed({capacity = 5000, windowMs = 600000, now = () => Date.now()} = {}) {
  let events = [], lastId = 0
  const trim = () => {
    const cutoff = now() - windowMs
    let drop = Math.max(0, events.length - capacity)
    while (drop < events.length && events[drop].at < cutoff) drop++
    if (drop) events = events.slice(drop)
  }
  function push({type, position, at}) {
    events.push({id: ++lastId, type, position, at: Number.isFinite(at) ? at : now()})
    if (events.length > capacity * 1.25) trim()
  }
  function since(cursor = 0, limit = 500) {
    trim()
    const c = Number(cursor) > lastId ? 0 : Number(cursor) || 0 // a cursor from before a restart starts over
    const out = []
    for (const e of events) {
      if (e.id <= c) continue
      out.push(e)
      if (out.length >= limit) break
    }
    return {cursor: out.length ? out[out.length - 1].id : Math.min(c, lastId), events: out}
  }
  return {push, since}
}

module.exports = {createLiveFeed}
