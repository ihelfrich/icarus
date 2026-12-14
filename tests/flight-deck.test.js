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
  // Hardpoints are on the deck because a ship cannot jump until they are retracted.
  for (const never of ['SelfDestruct', 'SecondaryFire', 'EjectAllCargo']) assert.ok(!ids.includes(never), never)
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

test('binding a key fills the first empty slot of an action and leaves every other line alone', () => {
  const {bindKeys} = require('../src/service/flight-deck')
  const src = BINDS.replace('</Root>', '  <PitchUpButton>\r\n\t\t<Primary Device="{NoDevice}" Key="" />\r\n\t\t<Secondary Device="{NoDevice}" Key="" />\r\n\t</PitchUpButton>\r\n  <SetSpeed25>\r\n\t\t<Primary Device="{NoDevice}" Key="" />\r\n\t\t<Secondary Device="{NoDevice}" Key="" />\r\n\t</SetSpeed25>\r\n</Root>')
  const r = bindKeys(src, {PitchUpButton: {key: 'Key_I'}, SetSpeed25: {key: 'Key_2', modifiers: ['Key_RightControl']}, SetSpeedZero: {key: 'Key_K'}, YawLeftButton: {key: 'Key_K'}, Missing: {key: 'Key_K'}})
  assert.match(r.xml, /<PitchUpButton>\r\n\t\t<Primary Device="Keyboard" Key="Key_I" \/>\r\n\t\t<Secondary Device="\{NoDevice\}" Key="" \/>/)
  assert.match(r.xml, /<SetSpeed25>\r\n\t\t<Primary Device="Keyboard" Key="Key_2">\r\n\t\t\t<Modifier Device="Keyboard" Key="Key_RightControl" \/>\r\n\t\t<\/Primary>/)
  assert.match(r.xml, /<SetSpeedZero><Primary Device="Mouse" Key="Mouse_3" \/><Secondary Device="Keyboard" Key="Key_K" \/>/, 'the mouse binding is kept and the key goes in the free slot')
  assert.deepEqual(r.bound.sort(), ['PitchUpButton', 'SetSpeed25', 'SetSpeedZero'])
  assert.deepEqual(r.skipped, {YawLeftButton: 'already has a keyboard key', Missing: 'not in this bindings file'})
  assert.equal(r.xml.replace(/<(PitchUpButton|SetSpeed25|SetSpeedZero)>[\s\S]*?<\/\1>/g, ''), src.replace(/<(PitchUpButton|SetSpeed25|SetSpeedZero)>[\s\S]*?<\/\1>/g, ''))
})

test('a key already used on its own elsewhere in the file is refused, so nothing gets a second meaning', () => {
  const {bindKeys} = require('../src/service/flight-deck')
  const src = BINDS.replace('</Root>', '<PitchUpButton><Primary Device="{NoDevice}" Key="" /><Secondary Device="{NoDevice}" Key="" /></PitchUpButton></Root>')
  const r = bindKeys(src, {PitchUpButton: {key: 'Key_J'}})
  assert.deepEqual(r.skipped, {PitchUpButton: 'Key_J is already used'})
  assert.equal(r.xml, src)
})

test('with the window title known, Steam and other Wine windows are not the game', () => {
  const {GAME_PATTERN} = require('../src/service/flight-deck')
  assert.ok(GAME_PATTERN.test('wine | Elite - Dangerous (CLIENT)'))
  assert.ok(GAME_PATTERN.test('wine'), 'title unknown: fall back to the app name')
  for (const front of ['wine | Steam', 'wine | Friends List', 'wine | elite launcher', 'wine | ', 'Claude | Elite Dangerous notes', 'Safari | Elite - Dangerous (CLIENT) wiki'])
    assert.ok(!GAME_PATTERN.test(front), front)
})

test('menu arrows are refused in flight with no menu open, since they share keys with the throttle', async () => {
  let state = {live: true, docked: false, landed: false, gui: 0}
  const sent = []
  const keys = await resolveBindings(BINDS)
  const d = createDeck({bindings: async () => ({YawLeftButton: keys.YawLeftButton, UI_Down: keys.YawLeftButton}), sender: {send: e => sent.push(e)}, frontmost: async () => 'wine | Elite - Dangerous (CLIENT)', flightState: () => state, setTimer: () => 0, clearTimer: () => {}})
  d.arm()
  await assert.rejects(d.press({action: 'UI_Up', phase: 'tap'}), e => e.status === 409 && /menu/i.test(e.message))
  assert.equal(sent.length, 0)
  await d.press({action: 'YawLeftButton', phase: 'tap'}); assert.equal(sent.length, 1, 'flying keys still work')
  for (const ok of [{live: true, docked: true, gui: 0}, {live: true, docked: false, gui: 1}, {live: false, docked: false, gui: 0}, null]) {
    state = ok; const before = sent.length
    await d.press({action: 'UI_Down', phase: 'tap'}); assert.ok(sent.length > before, JSON.stringify(ok))
    await d.press({action: 'UI_Down', phase: 'up'})
  }
})

test('the deck carries thrusters, targeting, power and scanner controls, and still no way to drop cargo or self-destruct', () => {
  const ids = new Set(ACTIONS.map(a => a.id))
  for (const id of ['LeftThrustButton', 'RightThrustButton', 'UpThrustButton', 'DownThrustButton', 'ToggleFlightAssist', 'DeployHardpointToggle',
    'SelectTarget', 'CycleNextTarget', 'SelectHighestThreat', 'IncreaseEnginesPower', 'IncreaseSystemsPower', 'IncreaseWeaponsPower', 'ResetPowerDistribution',
    'PlayerHUDModeToggle', 'OrbitLinesToggle', 'QuickCommsPanel', 'ExplorationFSSQuit', 'ExplorationFSSRadioTuningX_Increase', 'ExplorationFSSRadioTuningX_Decrease', 'ExplorationFSSTarget']) assert.ok(ids.has(id), id)
  for (const a of ACTIONS) assert.doesNotMatch(a.id, /Eject|SelfDestruct|SecondaryFire|Chaff|ShieldCell|FireGroup/i)
  const kinds = Object.fromEntries(ACTIONS.map(a => [a.id, a.kind]))
  assert.equal(kinds.LeftThrustButton, 'hold'); assert.equal(kinds.ExplorationFSSRadioTuningX_Increase, 'hold'); assert.equal(kinds.SelectTarget, 'tap')
})

test('a key pressed while another window is in front brings the game forward first, and is refused if that fails', async () => {
  const keys = await resolveBindings(BINDS)
  const make = raiseWorks => {
    let front = 'Safari | Notes', raised = 0; const sent = []
    const d = createDeck({bindings: async () => keys, sender: {send: e => sent.push(e)}, setTimer: () => 0, clearTimer: () => {},
      frontmost: async () => front, raise: async () => { raised++; if (raiseWorks) front = 'wine | Elite - Dangerous (CLIENT)' }})
    d.arm({minutes: 5})
    return {d, sent, raised: () => raised}
  }
  const ok = make(true)
  await ok.d.press({action: 'YawLeftButton', phase: 'tap'})
  assert.equal(ok.raised(), 1); assert.ok(ok.sent.length > 0, 'the key goes out once the game is in front')
  await ok.d.press({action: 'YawLeftButton', phase: 'up'}); await ok.d.press({action: 'YawLeftButton', phase: 'tap'})
  assert.equal(ok.raised(), 1, 'no raise when the game is already in front')
  const bad = make(false)
  await assert.rejects(bad.d.press({action: 'YawLeftButton', phase: 'tap'}), e => e.status === 409 && /front/i.test(e.message))
  assert.equal(bad.sent.length, 0, 'nothing is typed into another app')
})

test('every new press reads the front window fresh, never from a cached answer', async () => {
  const keys = await resolveBindings(BINDS), asked = []
  const d = createDeck({bindings: async () => keys, sender: {send() {}}, setTimer: () => 0, clearTimer: () => {}, frontmost: async fresh => { asked.push(fresh); return 'wine | Elite - Dangerous (CLIENT)' }})
  d.arm({minutes: 5}); await d.press({action: 'YawLeftButton', phase: 'tap'})
  assert.deepEqual(asked, [true])
})

test('the docking tab has forward and back thrusters to hold, and every key on the page is a deck action', () => {
  const kinds = Object.fromEntries(ACTIONS.map(a => [a.id, a.kind])), groups = Object.fromEntries(ACTIONS.map(a => [a.id, a.group]))
  assert.equal(kinds.ForwardThrustButton, 'hold'); assert.equal(kinds.BackwardThrustButton, 'hold'); assert.equal(groups.ForwardThrustButton, 'thrust')
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'client', 'public', 'flight.html'), 'utf8')
  const dock = html.match(/<section class="pane dock"[\s\S]*?<\/section>/)
  assert.ok(dock, 'a docking pane exists'); assert.match(html, /data-tab="dock"/)
  for (const id of ['UpThrustButton', 'DownThrustButton', 'LeftThrustButton', 'RightThrustButton', 'ForwardThrustButton', 'BackwardThrustButton', 'LandingGearToggle', 'SetSpeedZero', 'FocusLeftPanel']) assert.match(dock[0], new RegExp(`data-action="${id}"`), id)
  assert.doesNotMatch(dock[0], /UseBoostJuice/, 'no boost beside the landing keys')
  for (const m of html.matchAll(/data-action="([^"]+)"/g)) assert.ok(m[1] in kinds, m[1])
})
