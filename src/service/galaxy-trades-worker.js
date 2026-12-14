'use strict'
// Ranks trades on a worker thread with its own database connection. node:sqlite is synchronous, so a wide
// search on the service thread froze the cockpit and the live feed for seconds at a time.
const {Worker, isMainThread, parentPort, workerData} = require('node:worker_threads')

if (!isMainThread && workerData && workerData.galaxyTrades) {
  const {openStore} = require('./galaxy-store')
  const {bestTrades} = require('./galaxy-trades')
  let store
  try {
    store = openStore({dir: workerData.dir})
    parentPort.postMessage({result: bestTrades(store, workerData.args)})
  } catch (e) {
    parentPort.postMessage({error: e.message || 'Trade ranking failed', status: e.status})
  } finally {
    try { if (store) store.close() } catch {}
  }
}

// One ranking at a time: queued requests wait instead of competing for the disk.
let queue = Promise.resolve()

function runTrades(dir, args) {
  const run = () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, {workerData: {galaxyTrades: true, dir, args}})
    let settled = false
    worker.once('message', m => {
      settled = true
      if (m.error) reject(Object.assign(new Error(m.error), {status: m.status}))
      else resolve(m.result)
    })
    worker.once('error', e => { settled = true; reject(e) })
    worker.once('exit', code => { if (!settled) reject(new Error(`Trade worker exited with code ${code}`)) })
  })
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

module.exports = {runTrades}
