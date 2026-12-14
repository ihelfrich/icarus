#!/usr/bin/env node
'use strict'
// Capture one real EDDN message of each kind the galaxy map uses, as anonymized test fixtures.
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const zmq = require('zeromq')

const OUT = path.join(__dirname, '..', 'tests', 'fixtures', 'eddn')
const LIMIT_MS = 120000
const wanted = {
  commodity: m => m.schema === 'commodity/3',
  docked: m => m.schema === 'journal/1' && m.message.event === 'Docked',
  fsdjump: m => m.schema === 'journal/1' && m.message.event === 'FSDJump',
  scan: m => m.schema === 'journal/1' && m.message.event === 'Scan' && Array.isArray(m.message.StarPos),
  navroute: m => m.schema === 'navroute/1' && Array.isArray(m.message.Route) && m.message.Route.length >= 3,
  scanorganic: m => m.schema === 'scanorganic/1',
  codexentry: m => m.schema === 'codexentry/1',
}

async function main() {
  fs.mkdirSync(OUT, {recursive: true})
  const sock = new zmq.Subscriber()
  sock.connect('tcp://eddn.edcd.io:9500')
  sock.subscribe('')
  const timer = setTimeout(() => sock.close(), LIMIT_MS)
  const got = new Set()
  let neutronRoute = false
  try {
    for await (const [buf] of sock) {
      let env
      try { env = JSON.parse(zlib.inflateSync(buf).toString('utf8')) } catch { continue }
      const schema = String(env.$schemaRef || '').split('/schemas/')[1] || ''
      const m = {schema, message: env.message || {}}
      for (const [name, match] of Object.entries(wanted)) {
        if (!match(m)) continue
        const hasNeutron = name === 'navroute' && m.message.Route.some(h => h.StarClass === 'N')
        if (got.has(name) && !(name === 'navroute' && hasNeutron && !neutronRoute)) continue
        if (env.header) delete env.header.uploaderID
        if (name === 'commodity') env.message.commodities = env.message.commodities.slice(0, 20)
        fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(env, null, 1) + '\n')
        got.add(name)
        if (hasNeutron) neutronRoute = true
        console.log('captured', name, hasNeutron ? '(with neutron hop)' : '')
      }
      if (got.size === Object.keys(wanted).length && neutronRoute) break
    }
  } finally { clearTimeout(timer); sock.close() }
  const missing = Object.keys(wanted).filter(n => !got.has(n))
  if (!neutronRoute && got.has('navroute')) console.log('note: no neutron hop seen; navroute fixture is an ordinary route')
  if (missing.length) console.log('missing:', missing.join(', '))
}

main().catch(e => { console.error(e); process.exit(1) })
