require('dotenv').config()

const os = require('os')
const fs = require('fs')
const path = require('path')
const exec = require('child_process').exec
const connect = require('connect')
const serveStatic = require('serve-static')
const http = require('http')
const httpProxy = require('http-proxy')
const proxy = httpProxy.createProxyServer({})
const WebSocket = require('ws')
const yargs = require('yargs')
const packageJson = require('../../package.json')

const commandLineArgs = yargs
  .help()
  .usage('Usage: $0 --save-game-dir <directory> [--port <port>]')
  .option('port', {
    type: 'number',
    alias: 'p',
    description: 'Port to listen on (default: 3300)'
  })
  .option('save-game-dir', {
    type: 'string',
    alias: 's',
    description: 'Elite Dangerous Save Game Directory'
  })
  .version(packageJson.version)
  .alias('v', 'version')
  .alias('h', 'help')
  .argv

console.log(`ICARUS Terminal Service ${packageJson.version}`)

// Parse command line arguments
const PORT = commandLineArgs.port || commandLineArgs.p || 3300 // Port to listen on
const DEVELOPMENT = commandLineArgs.dev || false // Development mode
const WEB_DIR = 'build/client'
const LOG_DIR = getLogDir()

if (!fs.existsSync(LOG_DIR)) {
  console.error('ERROR: No save game data found in', LOG_DIR, '\n')
  yargs.showHelp()
  process.exit(1)
} else {
  console.log('Loading save game data from', LOG_DIR)
}

function getLogDir () {
  // Hard coded fallback
  const FALLBACK_LOG_DIR = path.join(os.homedir(), 'Saved Games', 'Frontier Developments', 'Elite Dangerous')
  let logDir = FALLBACK_LOG_DIR

  // For development (or on Unix platforms) you can use the LOG_DIR environment
  // variable to specify the direct path (relative or absolute). You can also
  // use a .env file. This is overriden by command line args.
  if (process.env.LOG_DIR) {
    logDir = process.env.LOG_DIR.startsWith('/') ? process.env.LOG_DIR : path.join(__dirname, process.env.LOG_DIR)
  }
  // Use provided Save Game dir as base path to look for the the files we need
  // This must be obtained via native OS APIs so is typically passed by the client.
  const commandLineSaveGameDir = commandLineArgs.s || commandLineArgs['save-game-dir']
  if (commandLineSaveGameDir) {
    // The option can be a path to a Windows Save Game directory (in which case
    // we append 'Frontier Developments\Elite Dangerous') or the direct path.
    // If it doesn't look like a valid Save Game dir then it is treated it as a
    // direct path.
    const FullPathToSaveGameDir = path.join(commandLineSaveGameDir, 'Frontier Developments', 'Elite Dangerous')
    if (fs.existsSync(FullPathToSaveGameDir)) {
      logDir = FullPathToSaveGameDir
    } else {
      logDir = commandLineSaveGameDir
    }
  }

  return logDir
}

// Export globals BEFORE loading libraries that use them
global.PORT = PORT
global.LOG_DIR = LOG_DIR
global.BROADCAST_EVENT = broadcastEvent

// Initalise simple in-memory object cache (reset when program restarted)
global.CACHE = {
  SYSTEMS: {}
}

// Don't load events till globals are set
const { eventHandlers, init } = require('./lib/events')

let httpServer
if (DEVELOPMENT) {
  // If DEVELOPMENT is specified then HTTP requests other than web socket
  // requests will be forwarded to a web server which is started on localhost
  // to allow UI changes to be tested without rebuilding the app.
  exec('npx next src/client')
  httpServer = http.createServer((req, res) => proxy.web(req, res, { target: 'http://localhost:3000' }))
} else {
  // The default behaviour (i.e. production) is to serve static assets. When the
  // application is compiled to a native executable these assets will be bundled
  // with the executable in a virtual file system.
  const journeyReader = require('./journey').createReader(LOG_DIR)
  const journeyHandler = (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/journey') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(journeyReader())) } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Journey telemetry unavailable'})) }
  }
  const marketReader = require('./market').readMarket
  const marketHandler = (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/market') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(marketReader(LOG_DIR))) } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Market export unavailable'})) }
  }
  const explorerHandler = (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/explorer') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      const journey = journeyReader()
      res.end(JSON.stringify({...journey.explorer, navigation: {
        system: journey.system,
        position: journey.position,
        positionObservedAt: journey.positionObservedAt,
        maxJumpRange: journey.routeProfile?.maxJumpRange ?? null,
        loaded: journey.loaded
      }}))
    } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Explorer telemetry unavailable'})) }
  }
  const operationsHandler = (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/operations') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(journeyReader().operations)) } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Operations telemetry unavailable'})) }
  }
  const economyHandler = (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/economy') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(journeyReader().economy)) } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Economy ledger unavailable'})) }
  }
  const bindingsDir = process.env.ELITE_BINDINGS_DIR || path.join(path.resolve(LOG_DIR, '../../..'), 'AppData', 'Local', 'Frontier Developments', 'Elite Dangerous', 'Options', 'Bindings')
  const controlsReader = require('./controls').createReader(bindingsDir)
  const controlsHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/controls') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { res.end(JSON.stringify(await controlsReader())) } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Control preset unavailable'})) }
  }
  const deriveShipPanel = require('./ship-panel').deriveShipPanel
  const shipHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/ship') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      const journey = journeyReader()
      const ship = journey.loaded ? await eventHandlers.getShipStatus({}) : null
      res.end(JSON.stringify(deriveShipPanel(journey, ship)))
    } catch (e) { res.statusCode = 503; res.end(JSON.stringify({error:'Ship readout unavailable'})) }
  }
  const edsmLookup = require('./edsm').createLookup()
  const edsmBodiesLookup = require('./edsm-bodies').createLookup()
  const edsmRouteLookup = require('./edsm-route').createLookup()
  const edsmRouteHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/edsm-route') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const names = new URL(req.url, 'http://127.0.0.1').searchParams.getAll('name'); res.end(JSON.stringify(await edsmRouteLookup(names))) }
    catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error:e.message||'Route community lookup unavailable'})) }
  }
  const edsmBodiesHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/edsm-bodies') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const name = new URL(req.url, 'http://127.0.0.1').searchParams.get('name'); res.end(JSON.stringify(await edsmBodiesLookup(name))) }
    catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error:e.message||'Community body data unavailable'})) }
  }
  const nearestPortLookup = require('./nearest-port').createLookup()
  const nearestPortHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/nearest-port') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const q = new URL(req.url, 'http://127.0.0.1').searchParams; const current = journeyReader(); if (!current.system) throw Object.assign(new Error('No recorded system position'), {status:409}); const result = await nearestPortLookup({system:current.system,service:q.get('service')||'refuel',pad:Number(q.get('pad')||2)}); res.end(JSON.stringify({...result,originCurrent:current.loaded,originObservedAt:current.positionObservedAt||null})) }
    catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error:e.message||'Port search unavailable'})) }
  }
  const edsmHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/edsm') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const name = new URL(req.url, 'http://127.0.0.1').searchParams.get('name'); res.end(JSON.stringify(await edsmLookup(name))) }
    catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error:e.message||'EDSM unavailable'})) }
  }
  const neighborhoodLookup = require('./edsm-neighborhood').createLookup()
  const neighborhoodHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/neighborhood') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      const query = new URL(req.url, 'http://127.0.0.1').searchParams
      const radius = Number(query.get('radius') || 20)
      const requested = query.get('name')?.trim()
      const journey = journeyReader()
      let position = journey.position
      let origin = {name: journey.system || null, source: 'Elite journal', manual: false, observedAt: journey.positionObservedAt || null}
      if (requested) {
        const found = await edsmLookup(requested)
        if (!found.known || !found.coordinates) throw Object.assign(new Error('No EDSM coordinates for that system'), {status: 404})
        position = [found.coordinates.x, found.coordinates.y, found.coordinates.z]
        origin = {name: found.name, source: 'EDSM community report', manual: true, observedAt: found.checkedAt}
      }
      const result = await neighborhoodLookup(position, radius)
      res.end(JSON.stringify({...result, origin}))
    } catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error: e.message || 'Nearby community map unavailable'})) }
  }
  const tradeLookup = require('./ardent').createTradeLookup()
  const corridorImports = require('./ardent').createTradeLookup()
  const corridorExports = require('./ardent').createTradeLookup()
  const rankTradeCorridors = require('./trade-corridors').rankTradeCorridors
  const tradeScoutHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/trade-scout') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try { const q = new URL(req.url, 'http://127.0.0.1').searchParams; res.end(JSON.stringify(await tradeLookup(Object.fromEntries(q)))) }
    catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error:e.message||'Trade scout unavailable'})) }
  }
  const tradeCorridorsHandler = async (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/trade-corridors') return next()
    if (req.method !== 'GET') { res.writeHead(405); return res.end() }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    try {
      const q = Object.fromEntries(new URL(req.url, 'http://127.0.0.1').searchParams)
      const cargo = Number(q.cargo ?? 12)
      const pad = Number(q.pad ?? 2)
      const rank = q.rank ?? 'gross'
      const fill = Number(q.fill ?? 0)
      rankTradeCorridors([], [], cargo, pad, rank, fill)
      const [buyers, sellers] = await Promise.all([
        corridorImports({...q, side: 'imports'}),
        corridorExports({...q, side: 'exports'})
      ])
      const ranked = rankTradeCorridors(buyers.offers, sellers.offers, cargo, pad, rank, fill)
      res.end(JSON.stringify({system: buyers.system, commodity: buyers.commodity, cargo, requiredPad: pad, checkedAt: new Date().toISOString(), buyerReports: buyers.offers.length, sellerReports: sellers.offers.length, buyerTruncated: buyers.truncated, sellerTruncated: sellers.truncated, offers: {buyers: buyers.offers, sellers: sellers.offers}, source: buyers.source, ...ranked, notice: 'Gross report spread is not a guaranteed profit. Confirm prices, available quantity, route, fuel, pad and legality in Elite.'}))
    } catch (e) { res.statusCode = e.status || 503; res.end(JSON.stringify({error: e.message || 'Trade corridors unavailable'})) }
  }
  const legacyMapRedirect = (req, res, next) => {
    if (req.url.split('?')[0] !== '/nav/map') return next()
    res.writeHead(302, {Location: '/system-atlas.html', 'Cache-Control': 'no-store'})
    res.end()
  }
  let galaxy = null
  try { galaxy = require('./galaxy-service').createGalaxyService({tradeReader: require('./trade-guide').createTradeReader(LOG_DIR), colonyReader: require('./colony').createColonyReader(LOG_DIR), walletReader: () => { try { return {credits: JSON.parse(fs.readFileSync(path.join(LOG_DIR, 'Status.json'), 'utf8')).Balance} } catch { return null } }, journeyReader, bodiesLookup: edsmBodiesLookup, travelReader: require('./travel-history').createTravelReader(LOG_DIR), log: m => console.log(m)}) } catch (e) { console.error('Galaxy map unavailable:', e.message) }
  const exobioHandler = require('./exobio').createExobioHandler({journeyReader})
  const firstDiscoveryHandler = require('./first-discovery').createFirstDiscoveryHandler({journeyReader})
  const discoveryLogHandler = (d => d.createDiscoveryLogHandler({read: d.createDiscoveryLog(LOG_DIR)}))(require('./discovery-log'))
  const galaxyHandler = galaxy ? galaxy.handler : (req, res, next) => next()
  const flight = require('./flight-service').createFlightService({view: require('./flight-view').createView(), instruments: require('./flight-instruments').createInstrumentReader(LOG_DIR), bindingsDir: process.env.ELITE_BINDINGS_DIR || path.join(require('./elite-options').liveOptionsDir({fallback: path.dirname(bindingsDir)}), 'Bindings')})
  const shutdown = () => { try { flight.stop(); if (galaxy) galaxy.stop() } finally { process.exit(0) } }
  process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown)
  // The finder's predictions are kept so the copilot can score them on arrival, and the results tune the finder's odds.
  const copilotParts = (() => {
    const {createCopilot, createPredictionStore, createCopilotHandler} = require('./copilot'), {createCensus, createCensusHandler, estimateReportRate} = require('./unseen-census')
    const store = createPredictionStore(path.join(os.homedir(), 'Library', 'Application Support', 'Elite Cockpit', 'expedition-forecasts.json'))
    const read = createCopilot(LOG_DIR, {predicted: store.get})
    const {createFrontier, createFrontierHandler} = require('./frontier')
    const census = createCensus({owner:()=>read().commanderKey,onPredictions: store.add, reportRate: () => estimateReportRate(read().record.results), visited: () => read().visited})
    return {safetyHandler: require('./safety').createSafety({dir: LOG_DIR, journeyReader, read}).handler, guideHandler: require('./expedition').createExpedition({read,dir:LOG_DIR,file:path.join(os.homedir(),'Library','Application Support','Elite Cockpit','expedition-plans.json'),journeyReader,tradeReader:()=>galaxy?.tradeGuide?.(),census}), frontierHandler: createFrontierHandler({journeyReader, frontier: createFrontier({reportRate: () => estimateReportRate(read().record.results)})}), copilotHandler: createCopilotHandler({read}), censusHandler: createCensusHandler({journeyReader, census})}
  })()
  const webServer = connect().use(legacyMapRedirect).use(journeyHandler).use(shipHandler).use(explorerHandler).use(operationsHandler).use(economyHandler).use(controlsHandler).use(edsmHandler).use(neighborhoodHandler).use(edsmBodiesHandler).use(edsmRouteHandler).use(nearestPortHandler).use(tradeScoutHandler).use(tradeCorridorsHandler).use(galaxyHandler).use(exobioHandler).use(firstDiscoveryHandler).use(require('./boxel-survey').createBoxelSurveyHandler({journeyReader})).use(require('./star-search').createStarSearchHandler({journeyReader})).use(copilotParts.censusHandler).use(copilotParts.copilotHandler).use(copilotParts.frontierHandler).use(copilotParts.guideHandler).use(copilotParts.safetyHandler).use(require('./clipboard').createClipboardHandler()).use(discoveryLogHandler).use(flight.handler).use(marketHandler).use(require('./cockpit-state')(LOG_DIR)).use(serveStatic(WEB_DIR, { extensions: ['html'] }))
  httpServer = http.createServer(webServer)
}

const webSocketServer = new WebSocket.Server({ server: httpServer })

function webSocketDebugMessage () { /* console.log(...arguments) */ }

// Bind message event handler to WebSocket server before starting server
webSocketServer.on('connection', socket => {
  webSocketDebugMessage('WebSocket connection open')
  socket.on('message', async (event) => {
    const { requestId, name, message } = JSON.parse(event)
    webSocketDebugMessage('WebSocket message received', name, event.toString())
    if (eventHandlers[name]) {
      try {
        const data = await eventHandlers[name](message || {})
        socket.send(JSON.stringify({ requestId, name, message: data }))
      } catch (e) {
        console.error('ERROR_SOCKET_NO_EVENT_HANDLER', name, e)
      }
    }
  })
})

// A function for broadcasting events to all connected clients
function broadcastEvent (name, message) {
  // Use try/catch here to suppress errors caused when main window is
  // closed and app is in process of shutting down
  try {
    if (!webSocketServer) return
    webSocketServer.clients.forEach(client => {
      if (client && client !== webSocketServer && client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ name, message }))
      }
    })
    webSocketDebugMessage('WebSocket broadcast sent', name, message)

    // Look for for loadingProgress events and display information about events
    // loaded to the console when loadingProgress indicates loading is complete
    if (name === 'loadingProgress' && message.loadingComplete === true) {
      console.log(`Scanned ${message.numberOfFiles} files`)
      console.log(`Imported ${message.numberOfEventsImported} events`)
    }
  } catch (e) {
    console.error('ERROR_SOCKET_BROADCAST_EVENT_FAILED', name, message, e)
  }
}

webSocketServer.on('error', function (error) {
  if (error.code && error.code === 'EADDRINUSE') {
    console.error(`Failed to start service, port ${PORT} already in use.`)
    process.exit(1)
  }
})

// Start server
httpServer.listen(PORT, '127.0.0.1')
console.log(`Listening on port ${PORT}…`)

// Initialize app - start parsing data and watching for game state changes
setTimeout(() => init(), 500)
