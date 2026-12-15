// On-demand, read-only iPad surface. Never expose the main ICARUS service to the LAN.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const crypto = require('node:crypto')
const readline = require('node:readline')

const args = process.argv.slice(2)
const value = name => args[args.indexOf(name) + 1]
const host = value('--host')
const port = Number(value('--port') || 3332)
if (net.isIP(host) !== 4 || !Number.isInteger(port) || port < 1024 || port > 65535) process.exit(2)
const assets = path.resolve(__dirname, '../../build/client')
const routes = new Map([
  ['/api/state', '/cockpit/state'],
  ['/api/journey', '/cockpit/journey'],
  ['/api/explorer', '/cockpit/explorer'],
  ['/api/operations', '/cockpit/operations'],
  ['/api/market', '/cockpit/market'],
  ['/api/ship', '/cockpit/ship'],
  ['/api/economy', '/cockpit/economy'],
  ['/api/controls', '/cockpit/controls'],
  ['/api/edsm', '/cockpit/edsm'],
  ['/api/neighborhood', '/cockpit/neighborhood'],
  ['/api/edsm-bodies', '/cockpit/edsm-bodies'],
  ['/api/edsm-route', '/cockpit/edsm-route'],
  ['/api/nearest-port', '/cockpit/nearest-port'],
  ['/api/trade-scout', '/cockpit/trade-scout'],
  ['/api/trade-corridors', '/cockpit/trade-corridors'],
  ['/api/galaxy-status', '/cockpit/galaxy-status'],
  ['/api/galaxy-density', '/cockpit/galaxy-density'],
  ['/api/galaxy-live', '/cockpit/galaxy-live'],
  ['/api/galaxy-layers', '/cockpit/galaxy-layers'],
  ['/api/galaxy-trades', '/cockpit/galaxy-trades'],
  ['/api/hauler', '/cockpit/hauler'],
  ['/api/colony', '/cockpit/colony'],
  ['/api/exobio', '/cockpit/exobio'],
  ['/api/first-discovery', '/cockpit/first-discovery'],
  ['/api/discovery-log', '/cockpit/discovery-log'],
  ['/api/boxel-survey', '/cockpit/boxel-survey'],
  ['/api/star-search', '/cockpit/star-search'],
  ['/api/unseen-census', '/cockpit/unseen-census'],
  ['/api/copilot', '/cockpit/copilot'],
  ['/api/expedition','/cockpit/expedition'],
  ['/api/guide', '/cockpit/guide'],
  ['/api/safety', '/cockpit/safety'],
  ['/api/trade-guide', '/cockpit/trade-guide'],
  ['/api/frontier', '/cockpit/frontier'],
  ['/api/locked-systems', '/cockpit/locked-systems'],
  ['/api/arrival-brief', '/cockpit/arrival-brief'],
  ['/api/travel-history', '/cockpit/travel-history'],
  ['/api/spansh-route', '/cockpit/spansh-route'],
  ['/api/flight/status', '/cockpit/flight/status'],
  ['/api/flight/instruments', '/cockpit/flight/instruments']
])
const files = new Map([
  ['/', ['touch.html', 'text/html; charset=utf-8']],
  ['/touch.css', ['touch.css', 'text/css; charset=utf-8']],
  ['/hauler.html', ['hauler.html', 'text/html; charset=utf-8']],
  ['/hauler.css', ['hauler.css', 'text/css; charset=utf-8']],
  ['/desk.css', ['desk.css', 'text/css; charset=utf-8']],
  ['/expedition.js',['expedition.js','application/javascript; charset=utf-8']],
  ['/expedition.css',['expedition.css','text/css; charset=utf-8']],
  ['/desk.js', ['desk.js', 'application/javascript; charset=utf-8']],
  ['/hauler.js', ['hauler.js', 'application/javascript; charset=utf-8']],
  ['/colony.html', ['colony.html', 'text/html; charset=utf-8']],
  ['/colony.css', ['colony.css', 'text/css; charset=utf-8']],
  ['/colony.js', ['colony.js', 'application/javascript; charset=utf-8']],
  ['/exobio.html', ['exobio.html', 'text/html; charset=utf-8']],
  ['/exobio.css', ['exobio.css', 'text/css; charset=utf-8']],
  ['/exobio.js', ['exobio.js', 'application/javascript; charset=utf-8']],
  ['/discovery.html', ['discovery.html', 'text/html; charset=utf-8']],
  ['/discovery.css', ['discovery.css', 'text/css; charset=utf-8']],
  ['/discovery.js', ['discovery.js', 'application/javascript; charset=utf-8']],
  ['/touch.js', ['touch.js', 'application/javascript; charset=utf-8']],
  ['/touch-scale.js', ['touch-scale.js', 'application/javascript; charset=utf-8']],
  ['/touch-role.js', ['touch-role.js', 'application/javascript; charset=utf-8']],
  ['/atlas.html', ['atlas.html', 'text/html; charset=utf-8']],
  ['/atlas.css', ['atlas.css', 'text/css; charset=utf-8']],
  ['/atlas.js', ['atlas.js', 'application/javascript; charset=utf-8']],
  ['/atlas-galaxy.js', ['atlas-galaxy.js', 'application/javascript; charset=utf-8']],
  ['/atlas-flight.js', ['atlas-flight.js', 'application/javascript; charset=utf-8']],
  ['/atlas-plan.js', ['atlas-plan.js', 'application/javascript; charset=utf-8']],
  ['/atlas-stars.js', ['atlas-stars.js', 'application/javascript; charset=utf-8']],
  ['/flight.html', ['flight.html', 'text/html; charset=utf-8']],
  ['/now.html', ['now.html', 'text/html; charset=utf-8']],
  ['/now.js', ['now.js', 'application/javascript; charset=utf-8']],
  ['/now.css', ['now.css', 'text/css; charset=utf-8']],
  ['/flight.js', ['flight.js', 'application/javascript; charset=utf-8']],
  ['/flight.css', ['flight.css', 'text/css; charset=utf-8']],
  ['/atlas-skin.js', ['atlas-skin.js', 'application/javascript; charset=utf-8']],
  ['/atlas-terminal.css', ['atlas-terminal.css', 'text/css; charset=utf-8']],
  ['/hologram.css', ['hologram.css', 'text/css; charset=utf-8']],
  ['/fonts/Jura-VariableFont_wght.ttf', ['fonts/Jura-VariableFont_wght.ttf', 'font/ttf']],
  ['/system-atlas.html', ['system-atlas.html', 'text/html; charset=utf-8']],
  ['/system-atlas.css', ['system-atlas.css', 'text/css; charset=utf-8']],
  ['/system-atlas.js', ['system-atlas.js', 'application/javascript; charset=utf-8']],
  ['/explorer.html', ['explorer.html', 'text/html; charset=utf-8']],
  ['/operations.html', ['operations.html', 'text/html; charset=utf-8']],
  ['/operations.css', ['operations.css', 'text/css; charset=utf-8']],
  ['/operations.js', ['operations.js', 'application/javascript; charset=utf-8']],
  ['/remote-play.html', ['remote-play.html', 'text/html; charset=utf-8']],
  ['/remote-play.css', ['remote-play.css', 'text/css; charset=utf-8']],
  ['/remote-play.js', ['remote-play.js', 'application/javascript; charset=utf-8']],
  ['/explorer-legacy.css', ['explorer-legacy.css', 'text/css; charset=utf-8']],
  ['/explorer-deck.css', ['explorer-deck.css', 'text/css; charset=utf-8']],
  ['/explorer.js', ['explorer.js', 'application/javascript; charset=utf-8']],
  ['/frontier-board.js', ['frontier-board.js', 'application/javascript; charset=utf-8']],
  ['/survey.css', ['survey.css', 'text/css; charset=utf-8']],
  ['/survey.js', ['survey.js', 'application/javascript; charset=utf-8']],
  ['/prospecting.css', ['prospecting.css', 'text/css; charset=utf-8']],
  ['/prospecting.js', ['prospecting.js', 'application/javascript; charset=utf-8']],
  ['/flightdeck.css', ['flightdeck.css', 'text/css; charset=utf-8']],
  ['/flightdeck-fonts.css', ['flightdeck-fonts.css', 'text/css; charset=utf-8']],
  ['/ship-systems.html', ['ship-systems.html', 'text/html; charset=utf-8']],
  ['/ship-systems.css', ['ship-systems.css', 'text/css; charset=utf-8']],
  ['/ship-systems.js', ['ship-systems.js', 'application/javascript; charset=utf-8']],
  ['/controls.html', ['controls.html', 'text/html; charset=utf-8']],
  ['/controls.css', ['controls.css', 'text/css; charset=utf-8']],
  ['/controls.js', ['controls.js', 'application/javascript; charset=utf-8']]
])
const session = crypto.randomBytes(32).toString('hex')
// Paired devices are remembered across restarts; see touch-trust.js.
const os = require('node:os')
const {createTrust, privateAddress, deviceLabel, localHostName} = require('./touch-trust')
const trust = createTrust({file: process.env.ELITE_TOUCH_TRUST_FILE || path.join(os.homedir(), 'Library/Application Support/Elite Cockpit/trusted-devices.json')})
const localName = localHostName()
// The panel answers on the address the app gave it, on this Mac's network name, and on any other private
// address the Mac holds (a cable or hotspot link).
const ownHosts = () => new Set([host, localName, ...Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && privateAddress(i.address)).map(i => i.address)].map(h => `${h}:${port}`))
const adoptions = new Map()
const pairCookies = agent => [`elite_touch=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=21600`, `elite_device=${trust.issue(deviceLabel(agent))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`]
function equal(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}
function headers(res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
}
const galaxyParams = {'/api/hauler': ['ship', 'where', 'days', 'owned', 'radius'], '/api/colony': ['anchor', 'ship'], '/api/first-discovery': ['radius'], '/api/boxel-survey': ['radius', 'scope'], '/api/star-search': ['type'], '/api/unseen-census': [], '/api/copilot': [], '/api/guide': [], '/api/safety': [], '/api/trade-guide': [], '/api/frontier': [], '/api/locked-systems': [], '/api/exobio': ['radius'], '/api/galaxy-status': [], '/api/flight/status': [], '/api/flight/instruments': [], '/api/arrival-brief': [], '/api/travel-history': [], '/api/spansh-route': ['type', 'from', 'to', 'range', 'efficiency', 'radius', 'min'], '/api/galaxy-density': ['grid', 'tile'], '/api/galaxy-live': ['since'], '/api/galaxy-layers': ['x', 'y', 'z', 'radius'], '/api/galaxy-trades': ['x', 'y', 'z', 'radius', 'cargo', 'pad', 'days', 'fill', 'rank', 'carriers']}
function galaxyQuery(pathname, params) { const pairs = galaxyParams[pathname].filter(k => params.has(k)).map(k => [k, params.get(k) || '']); return pairs.length ? '?' + new URLSearchParams(pairs).toString() : '' }
function deny(res, status) { res.writeHead(status); res.end(status === 401 ? 'Pair this iPad from Elite Cockpit.' : 'Unavailable') }
async function serve(req, res, token) {
  headers(res)
  if (!req.url) return deny(res, 405)
  const pathname = new URL(req.url, `http://${host}:${port}`).pathname
  // Fly-by-wire: a paired device may press deck keys and disarm. Arming is only possible on the Mac itself.
  // A paired device may also put a system name on this Mac's clipboard; the service checks that it is a plain name.
  const flightPost = req.method === 'POST' && (pathname === '/api/flight/press' || pathname === '/api/flight/disarm' || pathname === '/api/clipboard' || pathname === '/api/expedition')
  if (req.method !== 'GET' && !flightPost) return deny(res, 405)
  if (req.url.length > (pathname === '/api/edsm-route' ? 1800 : pathname === '/api/trade-scout' || pathname === '/api/trade-corridors' || pathname in galaxyParams || pathname === '/atlas.html' || pathname === '/api/edsm' || pathname === '/api/neighborhood' ? 500 : 200)) return deny(res, 405)
  if (!privateAddress(req.socket.remoteAddress)) return deny(res, 403)
  const expectedHost = String(req.headers.host || '').toLowerCase()
  if (!ownHosts().has(expectedHost)) return deny(res, 403)
  const origin = req.headers.origin
  if (origin && origin.toLowerCase() !== `http://${expectedHost}`) return deny(res, 403)
  if (pathname === '/health') {
    if (!equal(req.headers['x-elite-touch-health'] || '', token)) return deny(res, 401)
    res.writeHead(200, {'Content-Type':'text/plain'}); return res.end('ready')
  }
  if (pathname.startsWith('/pair/')) {
    if (!equal(pathname.slice(6), token)) return deny(res, 401)
    res.writeHead(302, {Location:'/', 'Set-Cookie': pairCookies(req.headers['user-agent'])})
    return res.end()
  }
  // A one-time code carries a paired device over to this Mac's network name, where it gets its own cookie.
  if (pathname.startsWith('/adopt/')) {
    const code = pathname.slice(7), expires = adoptions.get(code)
    adoptions.delete(code)
    if (!expires || expires < Date.now()) return deny(res, 401)
    res.writeHead(302, {Location:'/', 'Set-Cookie': pairCookies(req.headers['user-agent'])})
    return res.end()
  }
  const cookies = String(req.headers.cookie || '').split(';').map(x => x.trim())
  const paired = cookies.some(x => x.startsWith('elite_touch=') && equal(x.slice(12), session)) || cookies.some(x => x.startsWith('elite_device=') && trust.check(x.slice(13)))
  if (!paired) return deny(res, 401)
  if (pathname === '/stay-paired') {
    for (const [k, t] of adoptions) if (t < Date.now()) adoptions.delete(k)
    if (adoptions.size > 20) return deny(res, 503)
    const code = crypto.randomBytes(24).toString('hex')
    adoptions.set(code, Date.now() + 60000)
    res.writeHead(302, {Location: `http://${localName}:${port}/adopt/${code}`}); return res.end()
  }
  if (flightPost) {
    if (!req.headers.origin || !String(req.headers['content-type'] || '').startsWith('application/json')) return deny(res, 403)
    try {
      const chunks = []; let size = 0
      for await (const c of req) { size += c.length; if (size > 512) return deny(res, 413); chunks.push(c) }
      const response = await fetch(`http://127.0.0.1:3300/cockpit${pathname.slice(4)}`, {method: 'POST', body: Buffer.concat(chunks), headers: {'Content-Type': 'application/json'}, signal: AbortSignal.timeout(4000)})
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > 4096) throw Error('large')
      res.writeHead(response.status, {'Content-Type': 'application/json; charset=utf-8'}); return res.end(bytes)
    } catch { res.writeHead(503, {'Content-Type': 'application/json'}); return res.end('{"error":"Fly-by-wire unavailable"}') }
  }
  // Live view as a pushed stream of pictures, piped straight through. Closing either end closes the other.
  if (pathname === '/api/flight/view.mjpeg') {
    const upstream = require('http').get('http://127.0.0.1:3300/cockpit/flight/view.mjpeg', r => {
      res.writeHead(r.statusCode, {'Content-Type': r.headers['content-type'] || 'application/json', 'Cache-Control': 'no-store'}); r.pipe(res)
    })
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(503, {'Content-Type': 'application/json'}); res.end(res.headersSent && res.getHeader('Content-Type') !== 'application/json' ? undefined : '{"error":"Live view unavailable"}') })
    res.on('close', () => upstream.destroy())
    return
  }
  // Live view of the game window: a picture, passed through as one.
  if (pathname === '/api/flight/view.jpg') {
    try {
      const response = await fetch('http://127.0.0.1:3300/cockpit/flight/view.jpg', {signal: AbortSignal.timeout(4000)})
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > 4_000_000) throw Error('large')
      res.writeHead(response.status, {'Content-Type': response.ok ? 'image/jpeg' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}); return res.end(bytes)
    } catch { res.writeHead(503, {'Content-Type': 'application/json'}); return res.end('{"error":"Live view unavailable"}') }
  }
  if (files.has(pathname)) {
    const [file, type] = files.get(pathname)
    try { const data = fs.readFileSync(path.join(assets, file)); res.writeHead(200, {'Content-Type':type}); return res.end(data) }
    catch { return deny(res, 503) }
  }
  if (routes.has(pathname)) {
    try {
      const params = new URL(req.url, `http://${expectedHost}`).searchParams
      const query = pathname in galaxyParams ? galaxyQuery(pathname, params) : ['/api/edsm','/api/edsm-bodies'].includes(pathname) ? `?name=${encodeURIComponent(params.get('name') || '')}` : pathname === '/api/neighborhood' ? `?${new URLSearchParams([['radius',params.get('radius') || '20'],...(params.has('name') ? [['name',params.get('name') || '']] : [])]).toString()}` : pathname === '/api/nearest-port' ? `?service=${encodeURIComponent(params.get('service') || 'refuel')}&pad=${encodeURIComponent(params.get('pad') || '2')}` : pathname === '/api/edsm-route' ? `?${new URLSearchParams(params).toString()}` : pathname === '/api/trade-scout' || pathname === '/api/trade-corridors' ? `?${new URLSearchParams([...['system','commodity','side','radius','days','volume','cargo','pad',...(pathname === '/api/trade-corridors' ? ['rank','fill'] : [])].map(k=>[k,params.get(k)||(k === 'rank' ? 'gross' : k === 'fill' ? '0' : '')])]).toString()}` : ''
      const response = await fetch(`http://127.0.0.1:3300${routes.get(pathname)}${query}`, {signal:AbortSignal.timeout(pathname === '/api/neighborhood' ? 20000 : ['/api/edsm','/api/edsm-bodies','/api/nearest-port','/api/edsm-route','/api/trade-scout','/api/trade-corridors','/api/galaxy-layers','/api/galaxy-trades','/api/arrival-brief'].includes(pathname) ? 13000 : pathname === '/api/boxel-survey' || pathname === '/api/unseen-census' || pathname === '/api/frontier' ? 150000 : pathname === '/api/star-search' || pathname === '/api/locked-systems' ? 45000 : pathname === '/api/exobio' || pathname === '/api/first-discovery' ? 45000 : pathname === '/api/spansh-route' ? 60000 : 3000), headers:{Accept:'application/json'}})
      if (!response.ok) throw Error('upstream')
      const length = Number(response.headers.get('content-length'))
      if (length > 2_000_000) throw Error('large')
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > 2_000_000) throw Error('large')
      res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'}); return res.end(bytes)
    } catch { res.writeHead(503, {'Content-Type':'application/json'}); return res.end('{"error":"Cockpit data unavailable"}') }
  }
  deny(res, 404)
}
async function start() {
  const input = readline.createInterface({input:process.stdin, crlfDelay:Infinity})
  const token = await new Promise(resolve => input.once('line', resolve))
  input.close()
  if (!/^[a-f0-9]{64}$/i.test(token)) process.exit(2)
  const server = http.createServer((req, res) => { serve(req, res, token).catch(() => deny(res, 503)) })
  server.on('error', error => { console.error(`iPad touch gateway unavailable: ${error.code || 'listen error'}`); process.exit(1) })
  // Listening on every interface lets a cable or hotspot link reach the panel; serve() refuses anything that is not a private address.
  server.listen(port, host.startsWith('127.') ? host : '0.0.0.0', () => console.log('iPad touch gateway ready'))
  process.on('SIGTERM', () => server.close())
}
start()
