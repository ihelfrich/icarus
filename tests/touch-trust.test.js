const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), {spawn} = require('node:child_process')
const {createTrust, privateAddress, deviceLabel, localHostName} = require('../src/service/touch-trust')
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touch-trust-')), 'trusted-devices.json')

test('a paired device is remembered on disk by a hash, never by its secret', () => {
  const file = tmp(), trust = createTrust({file, now: () => 1000})
  const secret = trust.issue('iPhone')
  assert.match(secret, /^[a-f0-9]{64}$/)
  assert.equal(trust.check(secret), true); assert.equal(trust.check('0'.repeat(64)), false); assert.equal(trust.check(''), false); assert.equal(trust.check(undefined), false)
  const text = fs.readFileSync(file, 'utf8')
  assert.ok(!text.includes(secret), 'the secret itself is not stored'); assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.equal(createTrust({file, now: () => 2000}).check(secret), true, 'a new process still knows the device')
  assert.deepEqual(trust.list().map(d => d.label), ['iPhone'])
})

test('trust expires after a year, keeps at most eight devices and survives a damaged file', () => {
  const file = tmp(); let t = 0
  const trust = createTrust({file, now: () => t})
  const first = trust.issue('iPad')
  t = 366 * 864e5; assert.equal(trust.check(first), false, 'expired')
  const secrets = []; for (let i = 0; i < 9; i++) { t += 1000; secrets.push(trust.issue('iPhone')) }
  assert.equal(trust.list().length, 8); assert.equal(trust.check(secrets[0]), false, 'the oldest was dropped'); assert.equal(trust.check(secrets[8]), true)
  fs.writeFileSync(file, '{not json'); assert.equal(createTrust({file}).check(secrets[8]), false)
  assert.equal(createTrust({file}).issue('iPad').length, 64)
})

test('only home-network and cable addresses count as private, and devices get a plain label', () => {
  for (const a of ['192.168.1.20', '10.0.0.5', '172.20.10.2', '169.254.3.4', '127.0.0.1', '::ffff:192.168.1.20']) assert.equal(privateAddress(a), true, a)
  for (const a of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '', undefined, '2001:db8::1']) assert.equal(privateAddress(a), false, String(a))
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)'), 'iPhone')
  assert.equal(deviceLabel('Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X)'), 'iPad'); assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac or iPad'); assert.equal(deviceLabel(undefined), 'Device')
})

const get = (port, pathname, headers = {}) => new Promise((resolve, reject) => {
  http.get({host: '127.0.0.1', port, path: pathname, headers: {Host: `127.0.0.1:${port}`, ...headers}}, res => { res.resume(); res.on('end', () => resolve(res)) }).on('error', reject)
})
function gateway(port, file, token) {
  const child = spawn(process.execPath, [path.join(__dirname, '../src/service/ipad-gateway.js'), '--host', '127.0.0.1', '--port', String(port)], {env: {...process.env, ELITE_TOUCH_TRUST_FILE: file}, stdio: ['pipe', 'pipe', 'inherit']})
  child.stdin.write(token + '\n')
  return new Promise((resolve, reject) => { child.stdout.once('data', () => resolve(child)); child.once('exit', c => reject(Error('gateway exited ' + c))) })
}

test('a device paired once is still paired after the panel restarts with a new code', async () => {
  const file = tmp(), port = 41000 + Math.floor(Math.random() * 2000)
  let g = await gateway(port, file, 'a'.repeat(64))
  let device
  try {
    assert.equal((await get(port, '/touch.css')).statusCode, 401)
    const paired = await get(port, '/pair/' + 'a'.repeat(64), {'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)'})
    assert.equal(paired.statusCode, 302)
    device = paired.headers['set-cookie'].map(c => c.split(';')[0]).find(c => c.startsWith('elite_device='))
    assert.ok(device, 'a device cookie is set'); assert.match(paired.headers['set-cookie'].find(c => c.startsWith('elite_device=')), /HttpOnly; SameSite=Strict; Path=\/; Max-Age=31536000/)
    assert.equal((await get(port, '/touch.css', {Cookie: device})).statusCode, 200)
  } finally { g.kill('SIGKILL') }
  await new Promise(r => setTimeout(r, 300))
  g = await gateway(port, file, 'b'.repeat(64))
  try {
    assert.equal((await get(port, '/touch.css', {Cookie: device})).statusCode, 200, 'the remembered device needs no new scan')
    assert.equal((await get(port, '/touch.css', {Cookie: 'elite_device=' + 'f'.repeat(64)})).statusCode, 401)
    assert.equal((await get(port, '/pair/' + 'a'.repeat(64))).statusCode, 401, 'the old pairing code is dead')
    const name = `${localHostName()}:${port}`
    assert.equal((await get(port, '/touch.css', {Cookie: device, Host: name})).statusCode, 200, "the Mac's own network name is accepted")
    assert.equal((await get(port, '/touch.css', {Cookie: device, Host: 'evil.example:' + port})).statusCode, 403)
    const stay = await get(port, '/stay-paired', {Cookie: device})
    assert.equal(stay.statusCode, 302); assert.ok(stay.headers.location.startsWith(`http://${name}/adopt/`), stay.headers.location)
    const code = stay.headers.location.split('/adopt/')[1]
    const adopted = await get(port, '/adopt/' + code, {Host: name})
    assert.equal(adopted.statusCode, 302); assert.ok(adopted.headers['set-cookie'].some(c => c.startsWith('elite_device=')))
    assert.equal((await get(port, '/adopt/' + code, {Host: name})).statusCode, 401, 'a code works once')
    assert.equal((await get(port, '/stay-paired')).statusCode, 401)
  } finally { g.kill('SIGKILL') }
})

test("the Mac's network name comes from the system, with Node's host name as the fallback", () => {
  assert.equal(localHostName({run: () => 'Ians-MacBook-Pro\n'}), 'ians-macbook-pro.local')
  assert.equal(localHostName({run: () => { throw Error('no scutil') }, fallback: () => 'Studio.lan'}), 'studio.local')
  assert.equal(localHostName({run: () => 'bad name;rm', fallback: () => 'mac.search.chart'}), 'mac.local')
})
