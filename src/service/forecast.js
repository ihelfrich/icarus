'use strict'
const fs = require('node:fs')
function evaluate(results) {
  const rows = results.filter(
    (x) =>
      Number.isFinite(x.score) &&
      Number.isFinite(x.baseline) &&
      Date.parse(x.at) < Date.parse(x.arrival),
  )
  const mean = (xs, fn) =>
    xs.length ? xs.reduce((n, x) => n + fn(x), 0) / xs.length : null
  const bins = [0, 1, 2, 3, 4]
    .map((i) => {
      const b = rows.filter((x) => Math.min(4, Math.floor(x.score * 5)) === i)
      return {
        min: i * 20,
        n: b.length,
        forecast: mean(b, (x) => x.score),
        observed: mean(b, (x) => +x.untouched),
      }
    })
    .filter((b) => b.n)
  return {
    count: rows.length,
    brier: mean(rows, (x) => (x.score - x.untouched) ** 2),
    regional: mean(rows, (x) => (x.baseline - x.untouched) ** 2),
    bins,
  }
}
// Keep immutable snapshots. A later census cannot change an earlier prediction.
// Legacy untimed odds stay in the old file and never enter prospective scores.
function createPredictionStore(file) {
  let snapshots
  function load() {
    if (!snapshots) {
      try {
        snapshots = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (!Array.isArray(snapshots)) throw Error('Invalid prediction history')
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
        snapshots = []
      }
    }
    return snapshots
  }
  function get(name, arrival, owner) {
    if (!owner || !arrival) return null
    for (const s of load()) {
      if (owner !== s.owner || !(Date.parse(s.at) < Date.parse(arrival)))
        continue
      const p = s.candidates[String(name).toLowerCase()]
      if (p && Number.isFinite(p.score))
        return { ...p, at: s.at, baseline: s.baseline, coverage: s.coverage }
    }
    return null
  }
  function add(list, meta) {
    if (!meta?.owner || !list.length || !Number.isFinite(meta.baseline)) return
    const candidates = Object.create(null)
    for (const p of list)
      candidates[p.name.toLowerCase()] = {
        known: p.known,
        score: meta.scores[p.name],
      }
    const next = [
      ...load(),
      {
        owner: meta.owner,
        at: meta.at,
        coverage: meta.coverage,
        baseline: meta.baseline,
        candidates,
      },
    ]
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
    snapshots = next
  }
  return { add, get }
}
module.exports = { createPredictionStore, evaluate }
