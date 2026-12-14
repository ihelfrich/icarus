'use strict'
// EDDN subscriber: decodes each message, normalizes it and writes the records into the galaxy store and live feed.
const zlib = require('zlib')

const EDDN = 'tcp://eddn.edcd.io:9500'
const HEAT_KINDS = new Set(['scan', 'organic', 'codex'])

function zmqConnect() {
  const zmq = require('zeromq')
  const sock = new zmq.Subscriber()
  sock.connect(EDDN)
  sock.subscribe('')
  return {
    close() { try { sock.close() } catch {} },
    async *[Symbol.asyncIterator]() {
      try { for await (const [buf] of sock) yield buf } catch (e) { if (!sock.closed) throw e }
    },
  }
}

const LIVE_LATE_MS = 600000

function startEddnListener({store, live, normalize, connect = zmqConnect, now = () => Date.now(), silenceMs = 120000, checkMs = 15000, retryMs = 10000, paused = false, log = () => {}}) {
  let receivedAtConnect = 0
  let stopped = false, conn = null, lastMessageAt = 0, connectedAt = 0, received = 0, reconnects = 0, lastError = null
  const minute = []

  // Live tracers show arrival here, so they carry receive time; uploads more than LIVE_LATE_MS late are history, not live.
  function route(r, t) {
    switch (r.kind) {
      case 'market': return store.upsertMarket(r)
      case 'station': return store.upsertStation(r)
      case 'system': return store.upsertSystem(r)
      case 'lane': return store.addLane(r)
      case 'event':
        if (!(t - r.at > LIVE_LATE_MS)) live.push({...r, at: t})
        if (HEAT_KINDS.has(r.type)) store.addHeat({position: r.position, kind: r.type, at: r.at})
    }
  }

  function handle(buf) {
    const t = now()
    received++
    lastMessageAt = t
    minute.push(t)
    while (minute.length && minute[0] < t - 60000) minute.shift()
    if (paused) return
    let envelope
    try { envelope = JSON.parse(zlib.inflateSync(buf).toString('utf8')) } catch { return }
    for (const r of normalize(envelope)) {
      try { route(r, t) } catch (e) { lastError = e.message }
    }
  }

  async function run() {
    while (!stopped) {
      try {
        conn = connect()
        connectedAt = now(); receivedAtConnect = received
        for await (const buf of conn) { if (stopped) break; handle(buf) }
      } catch (e) { lastError = e.message; log('EDDN connection error: ' + e.message) }
      conn = null
      if (stopped) break
      reconnects++
      await new Promise(r => { const t = setTimeout(r, retryMs); t.unref && t.unref() })
    }
  }

  const watchdog = setInterval(() => {
    if (conn && now() - Math.max(lastMessageAt, connectedAt) > silenceMs) { log('EDDN silent, reconnecting'); const c = conn; conn = null; c.close() }
  }, checkMs)
  watchdog.unref && watchdog.unref()
  run()

  return {
    pause() { paused = true },
    resume() { paused = false },
    stop() { stopped = true; clearInterval(watchdog); if (conn) conn.close() },
    status() {
      const t = now()
      while (minute.length && minute[0] < t - 60000) minute.shift()
      return {connected: !!conn && received > receivedAtConnect && t - lastMessageAt < silenceMs, paused, received, perMinute: minute.length,
        lastMessageAt: lastMessageAt ? new Date(lastMessageAt).toISOString() : null, reconnects, lastError}
    },
  }
}

module.exports = {startEddnListener}
