'use strict'
// HTTP face of the fly-by-wire deck. Arming is only offered to pages on this computer: the iPad gateway
// forwards presses and disarm, never arm.
const path = require('path'), fs = require('fs'), {spawn, execFile} = require('child_process')
const {createDeck, createBindingsReader} = require('./flight-deck')
const fail = (status, message) => Object.assign(new Error(message), {status})

// A browser sends Origin on cross-site POSTs. Requests without one come from this machine's own tools.
function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && origin === `http://${req.headers.host}`
}

function readBody(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []
    req.on('data', c => { size += c.length; if (size > limit) { reject(fail(413, 'Request too large')); req.destroy() } else chunks.push(c) })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject)
  })
}

// Starts the helper the first time a key is sent, and restarts it if it exits.
function createSender(binary) {
  let child = null
  const start = () => {
    child = spawn(binary, [], {stdio: ['pipe', 'ignore', 'ignore']})
    child.on('exit', () => { child = null }); child.on('error', () => { child = null })
    child.stdin.on('error', () => {})
  }
  return {
    ready: () => fs.existsSync(binary),
    send: ({keycode, down}) => { if (!child) start(); if (child) child.stdin.write(`${down ? 'd' : 'u'} ${keycode}\n`) },
    stop: () => { if (child) child.kill('SIGTERM') },
  }
}

// Name of the front application, cached for a second so held keys do not spawn a process per renewal.
function createFrontmost(run = (cmd, args) => new Promise(resolve => execFile(cmd, args, {timeout: 1500}, (e, out) => resolve(e ? '' : out)))) {
  let at = 0, name = ''
  return async () => {
    if (Date.now() - at < 1000) return name
    const asn = (await run('/usr/bin/lsappinfo', ['front'])).trim()
    const info = asn ? await run('/usr/bin/lsappinfo', ['info', '-only', 'name', asn]) : ''
    name = (/"LSDisplayName"="([^"]*)"/.exec(info) || [])[1] || ''; at = Date.now()
    return name
  }
}

function createFlightService({deck, bindingsDir, instruments, binary = path.join(__dirname, '..', '..', '..', 'bin', 'keysender'), gamePattern} = {}) {
  let sender = null, frontmost = null
  if (!deck) {
    sender = createSender(binary); frontmost = createFrontmost()
    deck = createDeck({bindings: createBindingsReader(bindingsDir), sender, frontmost, ...(gamePattern ? {gamePattern} : {})})
  }
  const posts = {
    '/cockpit/flight/press': b => deck.press({action: b.action, phase: b.phase}),
    '/cockpit/flight/arm': b => deck.arm(Number.isFinite(b.minutes) ? b.minutes * 60000 : undefined),
    '/cockpit/flight/disarm': () => deck.disarm(),
  }
  async function handler(req, res, next) {
    const pathname = req.url.split('?')[0]
    if (pathname !== '/cockpit/flight/status' && pathname !== '/cockpit/flight/instruments' && !posts[pathname]) return next()
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      if (pathname === '/cockpit/flight/status') {
        if (req.method !== 'GET') throw fail(405, 'Use GET')
        const s = await deck.status()
        return res.end(JSON.stringify({...s, front: frontmost ? await frontmost() : null}))
      }
      if (pathname === '/cockpit/flight/instruments') {
        if (req.method !== 'GET') throw fail(405, 'Use GET')
        if (!instruments) throw fail(503, 'Flight instruments unavailable')
        return res.end(JSON.stringify(instruments()))
      }
      if (req.method !== 'POST') throw fail(405, 'Use POST')
      if (!sameOrigin(req)) throw fail(403, 'Cross-site request refused')
      let body
      try { body = JSON.parse(await readBody(req)) } catch (e) { throw e.status ? e : fail(400, 'Send JSON') }
      if (!body || typeof body !== 'object') throw fail(400, 'Send a JSON object')
      res.end(JSON.stringify(await posts[pathname](body)))
    } catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error: e.message || 'Fly-by-wire unavailable'})) }
  }
  function stop() { try { deck.disarm() } catch {} if (sender) sender.stop() }
  return {handler, stop, deck}
}

module.exports = {createFlightService, sameOrigin, createFrontmost}
