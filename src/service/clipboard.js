'use strict'
// Puts a system name on this Mac's clipboard, so a tap on the phone is a paste away from the galaxy map.
// It takes only a short plain name, and only as JSON, which a page on another site cannot send without permission.
const {execFile} = require('node:child_process')
const NAME = /^[A-Za-z0-9 .'+\-*#,()&/]{1,100}$/

function pbcopy(text) {
  return new Promise((resolve, reject) => {
    const child = execFile('/usr/bin/pbcopy', [], {timeout: 3000}, error => error ? reject(error) : resolve())
    child.stdin.end(text)
  })
}

function createClipboardHandler({write = pbcopy} = {}) {
  return (req, res, next) => {
    if (req.url.split('?')[0] !== '/cockpit/clipboard') return next()
    const answer = (status, body) => { res.writeHead(status); res.end(JSON.stringify(body)) }
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return answer(405, {error: 'Post a name to copy'})
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return answer(415, {error: 'Send JSON'})
    const chunks = []; let size = 0, over = false
    req.on('data', c => { size += c.length; if (size > 512) over = true; else chunks.push(c) })
    req.on('end', () => {
      if (over) return answer(413, {error: 'Too long'})
      let text; try { text = JSON.parse(Buffer.concat(chunks).toString('utf8')).text } catch { return answer(400, {error: 'Not a name'}) }
      if (typeof text !== 'string' || !NAME.test(text)) return answer(400, {error: 'Not a name'})
      Promise.resolve().then(() => write(text)).then(() => answer(200, {copied: text}), () => answer(500, {error: 'The Mac clipboard did not accept it'}))
    })
  }
}

module.exports = {createClipboardHandler}
