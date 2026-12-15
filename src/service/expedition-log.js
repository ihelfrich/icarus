'use strict'
const { createHash } = require('node:crypto')
const { deriveExplorer } = require('./explorer')
const { SPECIES } = require('./exobio')
const identifier = (value) =>
  createHash('sha256').update(String(value)).digest('hex').slice(0, 24)
const name = (value) => String(value || '').toLowerCase()
const stage = { Log: 1, Sample: 2, Analyse: 3 }
function scope(events) {
  let id = '',
    start = 0
  for (const [i, e] of events.entries())
    if (e.event === 'LoadGame' && (e.FID || e.Commander)) {
      const key = identifier(e.FID || e.Commander)
      if (key !== id) {
        start = i
        id = key
      }
    }
  return { id, events: events.slice(start) }
}
function evidence(s, b) {
  const matches = s.observations.filter((e) =>
    e.BodyID != null && b.BodyID != null
      ? e.BodyID === b.BodyID
      : e.BodyName === b.BodyName &&
        [...s.bodies.values()].filter((a) => a.BodyName === b.BodyName)
          .length === 1,
  )
  let bio,
    geo = 0,
    conflict = false,
    probes = null
  const genera = new Map(),
    samples = new Map()
  for (const e of matches) {
    if (e.event === 'SAAScanComplete') {
      const used = e.ProbesUsed,
        target = e.EfficiencyTarget
      if (Number.isInteger(used) && used > 0)
        probes = {
          used,
          target: target > 0 ? target : null,
          efficient: target > 0 ? used <= target : null,
          at: e.timestamp,
        }
    }
    for (const t of e.Signals || []) {
      if (!Number.isInteger(t.Count) || t.Count < 0) continue
      if (/Biological/i.test(t.Type)) {
        if (bio != null && bio !== t.Count) conflict = true
        bio = t.Count
      }
      if (/Geological/i.test(t.Type)) geo = t.Count
    }
    for (const g of [
      ...(e.Genuses || []),
      ...(e.event === 'ScanOrganic' ? [e] : []),
    ]) {
      if (!g.Genus) continue
      const key = name(g.Genus)
      genera.set(key, g.Genus_Localised || genera.get(key) || g.Genus)
    }
    if (e.event === 'ScanOrganic' && e.Species && stage[e.ScanType]) {
      const key = name(e.Species),
        prior = samples.get(key)
      if (!prior || stage[e.ScanType] >= stage[prior.stage])
        samples.set(key, {
          key,
          species: e.Species_Localised || e.Species,
          stage: e.ScanType,
          at: e.timestamp,
        })
    }
  }
  if (bio != null && genera.size > bio) conflict = true
  const organic = [...samples.values()].map((o) => {
    const match = SPECIES.find((x) => name(x.name) === name(o.species))
    return { ...o, base: match?.value ?? null }
  })
  return {
    bio: bio ?? genera.size,
    geo,
    conflict,
    probes,
    genera: [...genera.values()],
    organic,
    unresolved: conflict ? 0 : Math.max(0, (bio || 0) - genera.size),
    mapped: matches.some((e) => e.event === 'SAAScanComplete'),
  }
}
function history(events) {
  const samples = { jump: [], map: [], surface: [], sample: [] },
    maps = [],
    sales = []
  let system,
    load,
    location,
    logged = false,
    position,
    ship,
    range,
    land,
    start,
    scans = new Map(),
    organic = new Map(),
    last
  const record = (kind, a, b) => {
    const n = (Date.parse(b) - Date.parse(a)) / 60000
    if (n > 0 && n <= 60) samples[kind].push(n)
  }
  for (const e of events) {
    last = e.timestamp
    if (
      [
        'LoadGame',
        'Shutdown',
        'Died',
        'FSDJump',
        'CarrierJump',
        'Location',
      ].includes(e.event)
    ) {
      if (e.event === 'FSDJump') record('jump', start, last)
      start = land = null
      scans.clear()
      organic.clear()
    }
    switch (e.event) {
      case 'LoadGame':
        load = last
        location = null
        logged = true
        ship = e.Ship
        break
      case 'Shutdown':
      case 'Died':
        logged = false
        break
      case 'Loadout':
        ship = e.Ship
        range = e.MaxJumpRange
        break
      case 'FSDJump':
      case 'CarrierJump':
      case 'Location':
        system = e.StarSystem
        location = last
        position = e.StarPos
        break
      case 'StartJump':
        if (e.JumpType === 'Hyperspace') start = last
        break
      case 'Scan':
        if (!scans.has(e.BodyName)) scans.set(e.BodyName, last)
        break
      case 'SAAScanComplete':
        if (maps.some((m) => m.body === e.BodyName && m.at === last)) break
        record('map', scans.get(e.BodyName), last)
        maps.push({
          body: e.BodyName,
          at: last,
          used: e.ProbesUsed,
          target: e.EfficiencyTarget,
        })
        break
      case 'Touchdown':
        land = last
        break
      case 'Liftoff':
        record('surface', land, last)
        land = null
        break
      case 'ScanOrganic': {
        const k = e.Body + '|' + e.Species
        if (e.ScanType === 'Log') organic.set(k, last)
        if (e.ScanType === 'Analyse') {
          record('sample', organic.get(k), last)
          organic.delete(k)
        }
        break
      }
      case 'SellOrganicData':
        sales.push({
          at: last,
          amount: (e.BioData || []).reduce(
            (n, o) => n + (o.Value || 0) + (o.Bonus || 0),
            0,
          ),
          species: (e.BioData || []).map(
            (o) => o.Species_Localised || o.Species,
          ),
        })
        break
    }
  }
  const timing = {}
  for (const [k, values] of Object.entries(samples)) {
    const v = values.slice(-25).sort((a, b) => a - b)
    timing[k] = {
      count: v.length,
      minutes:
        v.length >= 3
          ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) /
            2
          : null,
    }
  }
  const explorer = deriveExplorer(events)
  return {
    system,
    ship,
    range,
    logged,
    location,
    load,
    last,
    position,
    timing,
    maps: maps.slice(-6).reverse(),
    sales: sales.slice(-4).reverse(),
    cartography: explorer.sales,
    confirmed: explorer.totals.confirmed,
  }
}
module.exports = { scope, evidence, history, identifier }
