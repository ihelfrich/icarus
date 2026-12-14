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

// The front window as "app | title" when the capture helper can read titles, else the app's name alone.
// Cached for a second so held keys do not spawn a process per renewal.
const execText = (cmd, args) => new Promise(resolve => execFile(cmd, args, {timeout: 1500}, (e, out) => resolve(e ? '' : out)))
function createFrontmost({run = execText, viewBinary = path.join(__dirname, '..', '..', '..', 'bin', 'gameview'),
  probe = () => fs.existsSync(viewBinary) ? execText(viewBinary, ['--front']) : Promise.resolve('')} = {}) {
  let at = 0, name = ''
  return async (fresh = false) => {
    if (!fresh && Date.now() - at < 1000) return name
    const titled = String(await probe() || '').trim()
    if (titled.includes(' | ')) name = titled
    else {
      const asn = (await run('/usr/bin/lsappinfo', ['front'])).trim()
      const info = asn ? await run('/usr/bin/lsappinfo', ['info', '-only', 'name', asn]) : ''
      name = (/"LSDisplayName"="([^"]*)"/.exec(info) || [])[1] || ''
    }
    at = Date.now()
    return name
  }
}

// Brings the game's window to the front and waits, up to a second, for macOS to report it there.
function createRaise({viewBinary = path.join(__dirname, '..', '..', '..', 'bin', 'gameview')} = {}) {
  return async () => { if (fs.existsSync(viewBinary)) await execText(viewBinary, ['--raise']) }
}

function createFlightService({deck, bindingsDir, instruments, view, binary = path.join(__dirname, '..', '..', '..', 'bin', 'keysender'), gamePattern} = {}) {
  let sender = null, frontmost = null
  if (!deck) {
    sender = createSender(binary); frontmost = createFrontmost()
    deck = createDeck({bindings: createBindingsReader(bindingsDir), sender, frontmost, raise: createRaise(), flightState: instruments && instruments.flightState ? instruments.flightState : null, ...(gamePattern ? {gamePattern} : {})})
  }
  const posts = {
    '/cockpit/flight/press': b => deck.press({action: b.action, phase: b.phase}),
    '/cockpit/flight/arm': b => deck.arm(Number.isFinite(b.minutes) ? b.minutes * 60000 : undefined),
    '/cockpit/flight/disarm': () => deck.disarm(),
  }
  const NO_VIEW = {starting: 'Starting the live view', nowindow: 'Elite window not found. Start the game.', missing: 'Live view helper is not built',
    permission: 'The Mac needs Screen Recording permission for the live view. Allow it in System Settings, Privacy and Security.', stopped: 'Live view stopped. Trying again shortly.'}
  function serveView(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    const refuse = (status, error) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error})) }
    if (req.method !== 'GET') return refuse(405, 'Use GET')
    // Another website must not be able to switch screen capture on by embedding this address.
    if (req.headers['sec-fetch-site'] === 'cross-site' || !sameOrigin(req)) return refuse(403, 'Cross-site request refused')
    const f = view ? view.frame() : {status: 'missing'}
    if (f.status !== 'ok') return refuse(503, NO_VIEW[f.status] || 'Live view unavailable')
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Content-Length', f.jpeg.length); res.end(f.jpeg)
  }
  // The same pictures pushed down one connection as they are captured, which is far quicker than a request per frame.
  // A viewer that cannot keep up misses frames instead of falling behind.
  let streams = 0
  function serveStream(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    const refuse = (status, error) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error})) }
    if (req.method !== 'GET') return refuse(405, 'Use GET')
    if (req.headers['sec-fetch-site'] === 'cross-site' || !sameOrigin(req)) return refuse(403, 'Cross-site request refused')
    if (!view || !view.subscribe) return refuse(503, NO_VIEW.missing)
    if (streams >= 4) return refuse(503, 'Too many live views are open')
    res.writeHead(200, {'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'}); res.flushHeaders()
    streams++
    const leave = view.subscribe(jpeg => {
      if (res.writableNeedDrain || res.destroyed) return
      res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`); res.write(jpeg); res.write('\r\n')
    })
    let over = false
    const end = () => { if (over) return; over = true; streams--; leave() }
    res.on('close', end); res.on('error', end)
  }
  async function handler(req, res, next) {
    const pathname = req.url.split('?')[0]
    if (pathname === '/cockpit/flight/view.mjpeg') return serveStream(req, res)
    if (pathname === '/cockpit/flight/view.jpg') return serveView(req, res)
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
  function stop() { try { deck.disarm() } catch {} if (sender) sender.stop(); if (view) view.stop() }
  return {handler, stop, deck}
}

module.exports = {createFlightService, sameOrigin, createFrontmost}
