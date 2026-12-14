'use strict'
// Live view of the game window for the fly-by-wire deck. A small helper (native/gameview.swift) captures the
// Elite window only, and only while a deck is asking for frames: it starts on the first request and is
// stopped a few seconds after the last one. Frames are held in memory, never written to disk.
const path = require('path'), fs = require('fs'), childProcess = require('child_process')
const MAX_FRAME = 4_000_000

function createFrameParser(onFrame) {
  let pending = Buffer.alloc(0)
  return chunk => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    while (pending.length >= 4) {
      const length = pending.readUInt32BE(0)
      if (length > MAX_FRAME) throw new Error('Frame too large')
      if (pending.length < 4 + length) return
      onFrame(pending.subarray(4, 4 + length)); pending = pending.subarray(4 + length)
    }
  }
}

function createView({binary = path.join(__dirname, '..', '..', '..', 'bin', 'gameview'), fps = 20, width = 960, idleMs = 5000, staleMs = 3000, retryMs = 15000,
  spawn = (cmd, args) => childProcess.spawn(cmd, args, {stdio: ['pipe', 'pipe', 'pipe']}), ready = () => fs.existsSync(binary),
  now = Date.now, setTimer = setInterval, clearTimer = clearInterval} = {}) {
  let child = null, latest = null, latestAt = 0, reason = 'starting', lastAsked = 0, timer = null, failedAt = -Infinity
  const watchers = new Set()

  function stop() {
    if (timer != null) { clearTimer(timer); timer = null }
    if (child) { const c = child; child = null; try { c.stdin.end() } catch {} try { c.kill('SIGTERM') } catch {} }
    latest = null
  }
  function start() {
    reason = 'starting'; latest = null
    const c = child = spawn(binary, ['--fps', String(fps), '--width', String(width)])
    const parse = createFrameParser(frame => { latest = Buffer.from(frame); latestAt = now(); reason = 'ok'; for (const w of watchers) { try { w(latest) } catch {} } })
    c.stdout.on('data', chunk => { try { parse(chunk) } catch { if (child === c) stop() } })
    c.stderr.on('data', chunk => { const word = String(chunk).trim().split(/\s+/).pop(); if (['ok', 'nowindow', 'permission'].includes(word)) reason = word })
    c.stdin.on('error', () => {})
    const gone = () => { if (child === c) { child = null; latest = null; failedAt = now(); if (reason === 'ok' || reason === 'starting') reason = 'stopped' } }
    c.on('exit', gone); c.on('error', gone)
    if (timer == null) timer = setTimer(() => {
      if (watchers.size) { if (!child && now() - failedAt >= retryMs) start(); return }
      if (now() - lastAsked > idleMs) stop()
    }, 1000)
    if (timer && timer.unref) timer.unref()
  }
  // -> {status: 'ok', jpeg} or {status: 'starting' | 'nowindow' | 'permission' | 'stopped' | 'missing'}
  function frame() {
    if (!ready()) return {status: 'missing'}
    lastAsked = now()
    if (!child) { if (now() - failedAt < retryMs) return {status: reason}; start() }
    if (latest && now() - latestAt <= staleMs) return {status: 'ok', jpeg: latest}
    return {status: reason === 'ok' ? 'starting' : reason}
  }
  // Hands every new frame to fn until the returned function is called. Capture runs for as long as anyone watches.
  function subscribe(fn) {
    watchers.add(fn)
    const f = frame()
    if (f.status === 'ok') { try { fn(f.jpeg) } catch {} }
    return () => { if (watchers.delete(fn)) lastAsked = now() }
  }
  return {frame, stop, subscribe}
}

module.exports = {createFrameParser, createView}
