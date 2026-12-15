'use strict'
// The safety watch: what could cost the ship, the cargo or the unsold data right now, worst first.
// It reads what the game writes (Status.json, the journal) and what the journey and copilot readers already work out.
// It only advises. Nothing here presses a key.
const fs = require('node:fs'), path = require('node:path')

const FLAGS = {docked: 1, landed: 2, supercruise: 1 << 4, scooping: 1 << 11, lowFuel: 1 << 19, overheat: 1 << 20, danger: 1 << 22, interdicted: 1 << 23}
const RANK = {critical: 3, warn: 2, note: 1}
const cr = n => Math.round(n).toLocaleString('en-US')
const pct = n => Math.round(n * 100) + '%'

function assessSafety({journey: j = {}, status = {}, live = false, rebuy = null, carrying = null}) {
  const flags = Number(status.Flags) || 0, has = f => (flags & f) !== 0
  const ops = j.operations || {}, fuel = j.fuel || {}
  const docked = has(FLAGS.docked)
  const out = []
  const add = (key, level, title, text, say) => out.push({key, level, title, text, ...(level === 'note' ? {} : {say: say || title})})

  if (live) {
    if (has(FLAGS.interdicted)) add('interdiction', 'critical', 'Interdiction', 'Follow the escape vector, or submit, boost and jump.', 'Interdiction.')
    if (has(FLAGS.overheat)) add('heat', 'critical', 'Overheating', 'Throttle down, turn away from the star or fire a heat sink.', 'Heat critical.')
    const hull = Number.isFinite(ops.hull) ? ops.hull : null
    if (hull !== null && hull < 0.5) add('hull', hull < 0.25 ? 'critical' : 'warn', 'Hull at ' + pct(hull), hull < 0.25 ? 'One more hit could end the trip. Get clear and repair at the next station.' : 'Repair at the next station before taking more risk.', 'Hull ' + pct(hull) + '.')
    if (ops.shields === false) add('shields', ops.lastAttack ? 'critical' : 'warn', ops.lastAttack ? 'Shields down under fire' : 'Shields down', ops.lastAttack ? 'Boost away and jump out. Pips to systems and engines.' : 'Wait for them to come back before you take a fight.', ops.lastAttack ? 'Shields down. Under fire.' : 'Shields down.')

    if (!docked && fuel.usable) {
      const scoop = j.nextScoop && (j.nextScoop.system || j.nextScoop.name)
      const reserve = Number.isFinite(fuel.reserve) ? fuel.reserve : null, main = fuel.main, cost = Number.isFinite(fuel.costToScoop) ? fuel.costToScoop : null
      if (fuel.hasScoop === false && (has(FLAGS.lowFuel) || reserve !== null && main <= reserve)) add('fuel', 'critical', 'Fuel low, no scoop fitted', 'Only a station can refuel this ship. Plot to the nearest one now.', 'Fuel low. No scoop.')
      else if (scoop && cost !== null && main < cost) add('fuel', 'critical', 'Not enough fuel for ' + scoop, `The next scoopable star takes about ${cost.toFixed(1)} t and you have ${main.toFixed(1)} t. Replot through a scoopable star or a station.`, 'Fuel will not reach the next scoop star.')
      else if (reserve !== null && main <= reserve) add('fuel', scoop ? 'warn' : 'critical', 'Fuel at reserve', scoop ? `Scoop at ${scoop}, the next star on the route that can refuel you.` : 'No scoopable star on the route. Replot through a K, G, B, F, O, A or M star.', 'Fuel at reserve.')
      else if (scoop && cost !== null && reserve !== null && main - cost < reserve) add('fuel', 'warn', 'Fuel will dip below reserve', `Reaching ${scoop} uses about ${cost.toFixed(1)} t of your ${main.toFixed(1)} t. Top up at any scoopable star before then.`, 'Fuel will dip below reserve.')
      else if (has(FLAGS.lowFuel)) add('fuel', 'warn', 'Fuel low', scoop ? `Scoop at ${scoop}.` : 'Find a scoopable star or a station.', 'Fuel low.')
    }

    const balance = Number(status.Balance)
    if (Number.isFinite(balance) && Number.isFinite(rebuy) && rebuy > 0) {
      if (balance < rebuy) add('rebuy', 'critical', 'Rebuy not covered', `You are ${cr(rebuy - balance)} credits short of the ${cr(rebuy)} rebuy. Losing the ship now means losing it for good.`, 'Rebuy not covered.')
      else if (balance < 2 * rebuy) add('rebuy', 'note', 'Rebuy is tight', `${cr(balance)} credits covers one ${cr(rebuy)} rebuy, not two.`)
    }
  }

  if (carrying && carrying.value >= 1e6) {
    const what = `${cr(carrying.value)} credits of unsold data from ${carrying.systems} system${carrying.systems === 1 ? '' : 's'}${carrying.firsts ? `, ${carrying.firsts} possible first discover${carrying.firsts === 1 ? 'y' : 'ies'}` : ''}`
    const trouble = live && out.some(a => a.level !== 'note' && ['interdiction', 'heat', 'hull', 'shields'].includes(a.key)) || live && has(FLAGS.danger)
    if (live && has(FLAGS.docked)) add('data', 'note', 'Sell your data here', `You carry ${what}. Universal Cartographics buys it.`)
    else if (trouble) add('data', 'critical', 'Data at risk', `You carry ${what}. Losing the ship loses all of it. Get clear before anything else.`, 'Exploration data at risk.')
    else add('data', 'note', 'Unsold data aboard', `You carry ${what}. Sell it at the next station with Universal Cartographics.`)
  }

  out.sort((a, b) => RANK[b.level] - RANK[a.level])
  const level = out.length ? out[0].level : 'clear'
  return {live, level, alerts: out}
}

// The last Loadout's rebuy from the newest journals, re-read only when a file grows.
function createRebuyReader(dir) {
  const seen = new Map()
  return function rebuy() {
    let names
    try { names = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort().slice(-2) } catch { return null }
    let value = null
    for (const n of names) {
      let size = -1
      try { size = fs.statSync(path.join(dir, n)).size } catch {}
      if (seen.get(n)?.size !== size) {
        let found = null
        try { for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) if (line.includes('"Loadout"')) try { const e = JSON.parse(line); if (Number.isFinite(e.Rebuy)) found = e.Rebuy } catch {} } catch {}
        seen.set(n, {size, found})
      }
      if (seen.get(n).found !== null) value = seen.get(n).found
    }
    return value
  }
}

function createSafety({dir, journeyReader, read, now = Date.now}) {
  const rebuy = createRebuyReader(dir)
  function assess() {
    let status = {}
    try { status = JSON.parse(fs.readFileSync(path.join(dir, 'Status.json'), 'utf8')) } catch {}
    const age = (now() - Date.parse(status.timestamp)) / 1000
    let j = {}, s = {}
    try { j = journeyReader() || {} } catch {}
    try { s = read() || {} } catch {}
    const live = Number.isFinite(age) && age < 90 && age > -5 && j.loaded !== false
    return {...assessSafety({journey: j, status, live, rebuy: rebuy(), carrying: s.carrying}), checkedAt: new Date(now()).toISOString()}
  }
  function handler(req, res, next) {
    if ((req.url || '').split('?')[0] !== '/cockpit/safety') return next()
    let body
    try { body = JSON.stringify(assess()); res.statusCode = 200 } catch (e) { res.statusCode = 500; body = JSON.stringify({error: 'Safety watch unavailable'}) }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(body)
  }
  return {assess, handler}
}

module.exports = {assessSafety, createSafety, FLAGS}
