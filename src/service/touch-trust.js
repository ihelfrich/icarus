'use strict'
// Remembers phones and tablets that have been paired, so a restart of the touch panel does not unpair them.
// Only a hash of each device's secret is kept on disk. Delete the file to forget every device.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const YEAR = 365 * 864e5
const hash = secret => crypto.createHash('sha256').update(String(secret)).digest('hex')

function createTrust({file, now = () => Date.now(), max = 8}) {
  const load = () => {
    try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d.devices) ? d.devices.filter(x => x && typeof x.hash === 'string' && Number.isFinite(x.pairedAt)) : [] } catch { return [] }
  }
  const save = devices => {
    fs.mkdirSync(path.dirname(file), {recursive: true})
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({devices}, null, 1), {mode: 0o600}); fs.renameSync(tmp, file); fs.chmodSync(file, 0o600)
  }
  const live = () => load().filter(d => now() - d.pairedAt < YEAR)
  return {
    issue(label) {
      const secret = crypto.randomBytes(32).toString('hex')
      save([...live(), {hash: hash(secret), label: String(label || 'Device').slice(0, 40), pairedAt: now()}].sort((a, b) => a.pairedAt - b.pairedAt).slice(-max))
      return secret
    },
    check(secret) {
      if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return false
      const h = Buffer.from(hash(secret))
      return live().some(d => d.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(d.hash), h))
    },
    list: () => live().map(d => ({label: d.label, pairedAt: d.pairedAt})),
  }
}

// Home Wi-Fi, a cable or hotspot link, and this Mac itself. Nothing routed over the internet.
function privateAddress(address) {
  const a = String(address || '').replace(/^::ffff:/i, ''), m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(a)
  if (!m) return false
  const x = Number(m[1]), y = Number(m[2])
  return x === 10 || x === 127 || (x === 192 && y === 168) || (x === 172 && y >= 16 && y <= 31) || (x === 169 && y === 254)
}

function deviceLabel(agent) {
  const a = String(agent || '')
  return /iPhone/.test(a) ? 'iPhone' : /iPad/.test(a) ? 'iPad' : /Macintosh/.test(a) ? 'Mac or iPad' : 'Device'
}

// The name other devices on the network find this Mac by. Node's own host name can be a router-assigned one.
function localHostName({run = () => require('node:child_process').execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], {encoding: 'utf8', timeout: 2000}), fallback = () => require('node:os').hostname()} = {}) {
  let name = ''
  try { name = String(run()).trim() } catch {}
  if (!/^[a-z0-9-]{1,63}$/i.test(name)) name = String(fallback()).split('.')[0]
  return `${name.toLowerCase()}.local`
}

module.exports = {createTrust, privateAddress, deviceLabel, localHostName}
