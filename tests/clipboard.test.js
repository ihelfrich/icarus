'use strict'
const test = require('node:test'), assert = require('node:assert/strict'), {Readable} = require('node:stream')
const {createClipboardHandler} = require('../src/service/clipboard')

function call(handler, {method = 'POST', type = 'application/json', body = ''} = {}) {
  return new Promise(resolve => {
    const req = Object.assign(Readable.from([Buffer.from(body)]), {url: '/cockpit/clipboard', method, headers: {'content-type': type}})
    const res = {statusCode: 200, setHeader() {}, writeHead(s) { this.statusCode = s }, end(b) { resolve({status: this.statusCode, body: b ? JSON.parse(b) : null}) }}
    handler(req, res, () => resolve({status: 'next'}))
  })
}

test('a system name is put on the Mac clipboard', async () => {
  const wrote = [], handler = createClipboardHandler({write: async t => { wrote.push(t) }})
  const r = await call(handler, {body: JSON.stringify({text: "M7 Sector PT-X b15-2"})})
  assert.equal(r.status, 200); assert.deepEqual(wrote, ['M7 Sector PT-X b15-2'])
  assert.equal((await call(handler, {body: JSON.stringify({text: "Sgr A*"})})).status, 200)
})

test('anything that is not a short plain name is refused, and so is a request a web page could forge', async () => {
  const wrote = [], handler = createClipboardHandler({write: async t => { wrote.push(t) }})
  for (const text of ['', 'x'.repeat(101), 'rm -rf ~; echo', 'line\nbreak', '<script>', 42]) assert.equal((await call(handler, {body: JSON.stringify({text})})).status, 400, String(text).slice(0, 12))
  assert.equal((await call(handler, {body: 'not json'})).status, 400)
  assert.equal((await call(handler, {type: 'text/plain', body: JSON.stringify({text: 'Sol'})})).status, 415)
  assert.equal((await call(handler, {method: 'GET'})).status, 405)
  assert.equal((await call(handler, {body: JSON.stringify({text: 'Sol', pad: 'y'.repeat(600)})})).status, 413)
  assert.deepEqual(wrote, [])
})

test('a failed write is reported', async () => {
  const handler = createClipboardHandler({write: async () => { throw Error('no pasteboard') }})
  assert.equal((await call(handler, {body: JSON.stringify({text: 'Sol'})})).status, 500)
})
