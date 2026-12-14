const test = require('node:test'), assert = require('node:assert/strict')
const {ACTIONS, resolveBindings, keycodeFor, createDeck, activePreset} = require('../src/service/flight-deck')

const BINDS = `<?xml version="1.0" encoding="UTF-8" ?>
<Root PresetName="Custom" MajorVersion="4" MinorVersion="2">
  <HyperSuperCombination><Primary Device="Keyboard" Key="Key_J" /><Secondary Device="{NoDevice}" Key="" /></HyperSuperCombination>
  <YawLeftButton><Primary Device="Keyboard" Key="Key_A" /><Secondary Device="{NoDevice}" Key="" /></YawLeftButton>
  <TargetNextRouteSystem><Primary Device="231D0200" Key="Joy_5" /><Secondary Device="Keyboard" Key="Key_R"><Modifier Device="Keyboard" Key="Key_LeftControl" /></Secondary></TargetNextRouteSystem>
  <SetSpeedZero><Primary Device="Mouse" Key="Mouse_3" /><Secondary Device="{NoDevice}" Key="" /></SetSpeedZero>
  <SelfDestruct><Primary Device="Keyboard" Key="Key_Backspace" /><Secondary Device="{NoDevice}" Key="" /></SelfDestruct>
</Root>`

test('bindings resolve to keyboard keys only, taking the secondary when the primary is another device', async () => {
  const b = await resolveBindings(BINDS)
  assert.deepEqual(b.HyperSuperCombination, {key: 'Key_J', modifiers: [], keycode: 38, modifierCodes: []})
  assert.deepEqual(b.TargetNextRouteSystem, {key: 'Key_R', modifiers: ['Key_LeftControl'], keycode: 15, modifierCodes: [59]})
  assert.equal(b.SetSpeedZero, null)
  assert.equal(b.SelfDestruct, undefined, 'actions off the flight deck are never resolved')
})

test('key names map to macOS key codes and unknown names map to nothing', () => {
  assert.deepEqual(['Key_A', 'Key_0', 'Key_Space', 'Key_UpArrow', 'Key_Numpad_5', 'Key_F3', 'Key_Whatever'].map(keycodeFor), [0, 29, 49, 126, 87, 99, null])
})

test('the flight deck lists only flying actions, none that fire weapons or destroy the ship', () => {
  const ids = ACTIONS.map(a => a.id)
  for (const need of ['HyperSuperCombination', 'TargetNextRouteSystem', 'SetSpeedZero', 'SetSpeed100', 'PitchUpButton', 'YawLeftButton']) assert.ok(ids.includes(need), need)
  for (const never of ['SelfDestruct', 'SecondaryFire', 'EjectAllCargo', 'DeployHardpointToggle']) assert.ok(!ids.includes(never), never)
})

test('the start preset names the ship bindings file to read', () => {
  assert.equal(activePreset('KeyboardMouseOnly\nCustom\nKeyboardMouseOnly\nKeyboardMouseOnly'), 'Custom')
  assert.equal(activePreset('Custom'), 'Custom')
})

function deck(over = {}) {
  let t = 1000
  const sent = [], timers = []
  const d = createDeck({bindings: async () => resolveBindings(BINDS), sender: {send: e => sent.push(e)}, frontmost: async () => over.front ?? 'Elite - Dangerous (CLIENT)',
    now: () => t, setTimer: (fn, ms) => { const h = {fn, at: t + ms}; timers.push(h); return h }, clearTimer: h => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1) }, ...over})
  const advance = ms => { t += ms; for (const h of [...timers]) if (h.at <= t) { timers.splice(timers.indexOf(h), 1); h.fn() } }
  return {d, sent, advance}
}

test('nothing is sent until the deck is armed', async () => {
  const {d, sent} = deck()
  await assert.rejects(d.press({action: 'HyperSuperCombination', phase: 'tap'}), e => e.status === 423)
  assert.equal(sent.length, 0)
})

test('a tap sends the key down and up, with modifiers around it', async () => {
  const {d, sent, advance} = deck()
  d.arm(60000)
  await d.press({action: 'TargetNextRouteSystem', phase: 'tap'})
  advance(100)
  assert.deepEqual(sent, [{keycode: 59, down: true}, {keycode: 15, down: true}, {keycode: 15, down: false}, {keycode: 59, down: false}])
})

test('a held key is released by itself when the phone stops renewing it', async () => {
  const {d, sent, advance} = deck()
  d.arm(60000)
  await d.press({action: 'YawLeftButton', phase: 'down'})
  advance(400); await d.press({action: 'YawLeftButton', phase: 'down'})
  assert.deepEqual(sent, [{keycode: 0, down: true}], 'a renewal does not press again')
  advance(400); assert.equal(sent.length, 1, 'still held: renewed 400 ms ago')
  advance(400)
  assert.deepEqual(sent.at(-1), {keycode: 0, down: false})
})

test('disarming releases everything held, and the arm expires on its own', async () => {
  const {d, sent, advance} = deck()
  d.arm(60000)
  await d.press({action: 'YawLeftButton', phase: 'down'})
  d.disarm()
  assert.deepEqual(sent.at(-1), {keycode: 0, down: false})
  d.arm(1000); advance(1500)
  await assert.rejects(d.press({action: 'YawLeftButton', phase: 'down'}), e => e.status === 423)
})

test('unknown, unbound and off-deck actions are refused, and so is everything while Elite is not in front', async () => {
  const {d, sent} = deck()
  d.arm(60000)
  await assert.rejects(d.press({action: 'SelfDestruct', phase: 'tap'}), e => e.status === 400)
  await assert.rejects(d.press({action: 'SetSpeedZero', phase: 'tap'}), e => e.status === 409 && /not bound/.test(e.message))
  await assert.rejects(d.press({action: 'YawLeftButton', phase: 'sideways'}), e => e.status === 400)
  const other = deck({front: 'Safari'}); other.d.arm(60000)
  await assert.rejects(other.d.press({action: 'YawLeftButton', phase: 'tap'}), e => e.status === 409 && /front/.test(e.message))
  assert.equal(sent.length + other.sent.length, 0)
})

test('a flood of presses is cut off', async () => {
  const {d} = deck()
  d.arm(60000)
  let refused = 0
  for (let i = 0; i < 80; i++) await d.press({action: 'HyperSuperCombination', phase: 'tap'}).catch(e => { if (e.status === 429) refused++ })
  assert.ok(refused > 0)
})

test('status reports the arm state and which deck actions have a keyboard binding', async () => {
  const {d} = deck()
  const s = await d.status()
  assert.equal(s.armed, false)
  assert.equal(s.actions.find(a => a.id === 'HyperSuperCombination').bound, true)
  assert.equal(s.actions.find(a => a.id === 'SetSpeedZero').bound, false)
})
