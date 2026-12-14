'use strict'
// Fly-by-wire: a phone or tablet as a remote control for the ship. One touch sends one key press, using the
// keys the commander bound in Elite. Nothing here decides when to press anything: there is no sequencing, no
// timing loop and no reading of game state to trigger input. That line is deliberate. Automated flight is
// what Frontier's rules forbid, and this must stay an input device.
const fs = require('fs'), path = require('path'), xml = require('xml2js')
const fail = (status, message) => Object.assign(new Error(message), {status})

// The whole deck. Weapons, cargo ejection, self-destruct and the like are left off on purpose.
const ACTIONS = [
  ['HyperSuperCombination', 'Jump', 'jump', 'tap'], ['Hyperspace', 'Hyperspace', 'jump', 'tap'], ['Supercruise', 'Supercruise', 'jump', 'tap'],
  ['TargetNextRouteSystem', 'Next route target', 'jump', 'tap'], ['GalaxyMapOpen', 'Galaxy map', 'jump', 'tap'], ['SystemMapOpen', 'System map', 'jump', 'tap'],
  ['SetSpeedZero', '0%', 'throttle', 'tap'], ['SetSpeed25', '25%', 'throttle', 'tap'], ['SetSpeed50', '50%', 'throttle', 'tap'], ['SetSpeed75', '75%', 'throttle', 'tap'], ['SetSpeed100', '100%', 'throttle', 'tap'],
  ['ForwardKey', 'Throttle up', 'throttle', 'hold'], ['BackwardKey', 'Throttle down', 'throttle', 'hold'], ['UseBoostJuice', 'Boost', 'throttle', 'tap'],
  ['PitchUpButton', 'Pitch up', 'steer', 'hold'], ['PitchDownButton', 'Pitch down', 'steer', 'hold'], ['YawLeftButton', 'Yaw left', 'steer', 'hold'], ['YawRightButton', 'Yaw right', 'steer', 'hold'],
  ['RollLeftButton', 'Roll left', 'steer', 'hold'], ['RollRightButton', 'Roll right', 'steer', 'hold'],
  ['PrimaryFire', 'Primary fire (hold)', 'ship', 'hold'], ['ExplorationFSSEnter', 'System scanner', 'ship', 'tap'], ['DeployHeatSink', 'Heat sink', 'ship', 'tap'],
  ['ToggleCargoScoop', 'Cargo scoop', 'ship', 'tap'], ['LandingGearToggle', 'Landing gear', 'ship', 'tap'], ['ShipSpotLightToggle', 'Lights', 'ship', 'tap'], ['NightVisionToggle', 'Night vision', 'ship', 'tap'],
  ['LeftThrustButton', 'Thrust left', 'thrust', 'hold'], ['RightThrustButton', 'Thrust right', 'thrust', 'hold'], ['UpThrustButton', 'Thrust up', 'thrust', 'hold'], ['DownThrustButton', 'Thrust down', 'thrust', 'hold'],
  ['ForwardThrustButton', 'Thrust forward', 'thrust', 'hold'], ['BackwardThrustButton', 'Thrust back', 'thrust', 'hold'],
  ['ToggleFlightAssist', 'Flight assist', 'ship', 'tap'], ['DeployHardpointToggle', 'Hardpoints', 'ship', 'tap'], ['PlayerHUDModeToggle', 'HUD mode', 'ship', 'tap'], ['OrbitLinesToggle', 'Orbit lines', 'ship', 'tap'],
  ['SelectTarget', 'Target ahead', 'target', 'tap'], ['CycleNextTarget', 'Next target', 'target', 'tap'], ['SelectHighestThreat', 'Highest threat', 'target', 'tap'], ['QuickCommsPanel', 'Quick comms', 'target', 'tap'],
  ['IncreaseSystemsPower', 'Power to systems', 'power', 'tap'], ['IncreaseEnginesPower', 'Power to engines', 'power', 'tap'], ['IncreaseWeaponsPower', 'Power to weapons', 'power', 'tap'], ['ResetPowerDistribution', 'Balance power', 'power', 'tap'],
  ['ExplorationFSSQuit', 'Leave scanner', 'scan', 'tap'], ['ExplorationFSSRadioTuningX_Decrease', 'Tune down', 'scan', 'hold'], ['ExplorationFSSRadioTuningX_Increase', 'Tune up', 'scan', 'hold'], ['ExplorationFSSTarget', 'Zoom to signal', 'scan', 'tap'],
  ['UI_Up', 'Up', 'menu', 'tap'], ['UI_Down', 'Down', 'menu', 'tap'], ['UI_Left', 'Left', 'menu', 'tap'], ['UI_Right', 'Right', 'menu', 'tap'], ['UI_Select', 'Select', 'menu', 'tap'], ['UI_Back', 'Back', 'menu', 'tap'],
  ['CycleNextPanel', 'Next tab', 'menu', 'tap'], ['CyclePreviousPanel', 'Previous tab', 'menu', 'tap'],
  ['FocusLeftPanel', 'Left panel', 'menu', 'tap'], ['FocusRightPanel', 'Right panel', 'menu', 'tap'], ['FocusCommsPanel', 'Comms', 'menu', 'tap'], ['FocusRadarPanel', 'Role panel', 'menu', 'tap'],
].map(([id, label, group, kind]) => ({id, label, group, kind}))
const BY_ID = new Map(ACTIONS.map(a => [a.id, a]))

// Elite key names -> macOS virtual key codes (US layout positions, which is what the game sees).
const KEYCODES = {A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, Equals: 24, 9: 25, 7: 26, Minus: 27, 8: 28, 0: 29,
  RightBracket: 30, O: 31, U: 32, LeftBracket: 33, I: 34, P: 35, Enter: 36, L: 37, J: 38, Apostrophe: 39, K: 40, SemiColon: 41, BackSlash: 42, Comma: 43, Slash: 44, N: 45, M: 46, Period: 47, Tab: 48, Space: 49, Grave: 50,
  Backspace: 51, Escape: 53, LeftShift: 56, CapsLock: 57, LeftAlt: 58, LeftControl: 59, RightShift: 60, RightAlt: 61, RightControl: 62,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
  Insert: 114, Home: 115, PageUp: 116, Delete: 117, End: 119, PageDown: 121, LeftArrow: 123, RightArrow: 124, DownArrow: 125, UpArrow: 126,
  Numpad_0: 82, Numpad_1: 83, Numpad_2: 84, Numpad_3: 85, Numpad_4: 86, Numpad_5: 87, Numpad_6: 88, Numpad_7: 89, Numpad_8: 91, Numpad_9: 92,
  Numpad_Decimal: 65, Numpad_Multiply: 67, Numpad_Add: 69, Numpad_Divide: 75, Numpad_Enter: 76, Numpad_Subtract: 78}
const keycodeFor = name => typeof name === 'string' && name.startsWith('Key_') && Object.hasOwn(KEYCODES, name.slice(4)) ? KEYCODES[name.slice(4)] : null

// StartPreset lists the preset per context; the second line is the ship's. Older files have one line.
function activePreset(text) {
  const lines = String(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  return lines[1] || lines[0] || null
}

// -> {actionId: {key, modifiers, keycode, modifierCodes} | null} for deck actions only.
async function resolveBindings(xmlText) {
  const root = (await xml.parseStringPromise(xmlText)).Root || {}
  const out = {}
  for (const {id} of ACTIONS) {
    out[id] = null
    for (const slot of ['Primary', 'Secondary']) {
      const b = root[id]?.[0]?.[slot]?.[0]
      if (!b?.$ || b.$.Device !== 'Keyboard') continue
      const modifiers = (b.Modifier || []).filter(m => m.$?.Device === 'Keyboard').map(m => m.$.Key)
      if (modifiers.length !== (b.Modifier || []).length) continue
      const keycode = keycodeFor(b.$.Key), modifierCodes = modifiers.map(keycodeFor)
      if (keycode == null || modifierCodes.includes(null)) continue
      out[id] = {key: b.$.Key, modifiers, keycode, modifierCodes}
      break
    }
  }
  return out
}

// Adds keyboard keys to actions that have none, by editing only those actions' lines. plan: {actionId: {key,
// modifiers}}. An action that already has a keyboard key is left alone, and a key already in use on its own
// is refused. -> {xml, bound: [ids], skipped: {id: reason}}
function bindKeys(xmlText, plan) {
  const used = new Set()
  for (const m of xmlText.matchAll(/<(Primary|Secondary|Binding) Device="Keyboard" Key="(Key_[A-Za-z_0-9]+)"\s*(\/>|>)([\s\S]*?)(?=<\/\1>|\n|$)/g)) {
    const mods = m[3] === '>' ? [...m[4].matchAll(/<Modifier Device="Keyboard" Key="(Key_[A-Za-z_0-9]+)"/g)].map(x => x[1]) : []
    used.add([...mods.sort(), m[2]].join('+'))
  }
  const EMPTY = /<(Primary|Secondary) Device="\{NoDevice\}" Key="" \/>/
  const bound = [], skipped = {}
  let xml = xmlText
  for (const [id, want] of Object.entries(plan)) {
    const block = new RegExp(`<${id}>[\\s\\S]*?</${id}>`).exec(xml)
    if (!block) { skipped[id] = 'not in this bindings file'; continue }
    if (/Device="Keyboard"/.test(block[0])) { skipped[id] = 'already has a keyboard key'; continue }
    const slot = EMPTY.exec(block[0])
    if (!slot) { skipped[id] = 'no free slot'; continue }
    const mods = want.modifiers || [], combo = [...[...mods].sort(), want.key].join('+')
    if (keycodeFor(want.key) == null || mods.some(m => keycodeFor(m) == null)) { skipped[id] = `${want.key} is not a key this deck can send`; continue }
    if (used.has(combo)) { skipped[id] = `${combo.replace(/\+/g, ' + ')} is already used`; continue }
    const indent = (/(^|\n)([ \t]*)$/.exec(block[0].slice(0, slot.index)) || [])[2] || '', nl = /\r\n/.test(block[0]) ? '\r\n' : '\n'
    const filled = mods.length
      ? `<${slot[1]} Device="Keyboard" Key="${want.key}">${nl}${mods.map(m => `${indent}\t<Modifier Device="Keyboard" Key="${m}" />${nl}`).join('')}${indent}</${slot[1]}>`
      : `<${slot[1]} Device="Keyboard" Key="${want.key}" />`
    const next = block[0].slice(0, slot.index) + filled + block[0].slice(slot.index + slot[0].length)
    xml = xml.slice(0, block.index) + next + xml.slice(block.index + block[0].length)
    used.add(combo); bound.push(id)
  }
  return {xml, bound, skipped}
}

// Reads the ship preset named by StartPreset from the game's Bindings folder; rereads when the file changes.
function createBindingsReader(dir) {
  let cache = null
  return async () => {
    const start = fs.readdirSync(dir).filter(n => /^StartPreset\..*start$/.test(n)).sort().pop()
    const preset = start ? activePreset(fs.readFileSync(path.join(dir, start), 'utf8')) : null
    const file = preset && fs.readdirSync(dir).filter(n => n.startsWith(preset + '.') && n.endsWith('.binds')).sort().pop()
    if (!file) throw fail(409, 'No custom ship bindings file found. Save a custom control preset in Elite first.')
    const full = path.join(dir, file), mtime = fs.statSync(full).mtimeMs
    if (!cache || cache.full !== full || cache.mtime !== mtime) cache = {full, mtime, preset, map: await resolveBindings(fs.readFileSync(full, 'utf8'))}
    return cache.map
  }
}

const HOLD_MS = 600, TAP_MS = 60, MAX_PER_SECOND = 30

// The front application's name when the game has focus. Under Highball the game is a Wine process, and
// macOS reports it simply as "wine".
// With the window title known the string is "app | title", and only the game client's own window counts.
const GAME_PATTERN = /^(wine|elite.{0,3}dangerous(64)?( \(client\))?)$|^(wine|[^|]*elite[^|]*) \| elite.{0,3}dangerous( \(client\))?$/i

function createDeck({bindings, sender, frontmost, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, gamePattern = GAME_PATTERN, flightState = null, raise = null}) {
  let armedUntil = 0, recent = []
  const held = new Map() // action id -> {binding, timer}
  const armed = () => now() < armedUntil
  const down = b => { for (const m of b.modifierCodes) sender.send({keycode: m, down: true}); sender.send({keycode: b.keycode, down: true}) }
  const up = b => { sender.send({keycode: b.keycode, down: false}); for (const m of [...b.modifierCodes].reverse()) sender.send({keycode: m, down: false}) }
  function release(id) {
    const h = held.get(id); if (!h) return
    clearTimer(h.timer); held.delete(id); up(h.binding)
  }
  function releaseAll() { for (const id of [...held.keys()]) release(id) }

  async function press({action, phase}) {
    const a = BY_ID.get(action)
    if (!a) throw fail(400, 'Not a flight-deck action')
    if (!['tap', 'down', 'up'].includes(phase)) throw fail(400, 'Phase must be tap, down or up')
    if (phase === 'up') { release(action); return {ok: true} }
    if (!armed()) { releaseAll(); throw fail(423, 'Fly-by-wire is not armed. Arm it on the Mac.') }
    const t = now(); recent = recent.filter(x => t - x < 1000)
    if (recent.length >= MAX_PER_SECOND) throw fail(429, 'Too many presses')
    recent.push(t)
    // Menu keys double as flying keys (W and S are also the throttle), so in flight they need an open menu.
    if (/^UI_/.test(action) && flightState) {
      const f = flightState()
      if (f && f.live && !f.docked && !f.landed && !f.gui) throw fail(409, 'No menu is open. Open a panel first: in flight these keys move the ship.')
    }
    const b = (await bindings())[action]
    if (!b) throw fail(409, `${a.label} is not bound to a keyboard key in Elite`)
    if (held.has(action)) { // renewal of a hold: keep it down, push the release out
      const h = held.get(action); clearTimer(h.timer); h.timer = setTimer(() => release(action), HOLD_MS); return {ok: true}
    }
    let front = await frontmost(true)
    // Elite ignores keys while another window has focus, so the deck brings the game forward before the key goes out.
    if (!gamePattern.test(front || '') && raise) { try { await raise() } catch {} front = await frontmost(true) }
    if (!gamePattern.test(front || '')) { releaseAll(); throw fail(409, raise ? 'Could not bring Elite to the front on the Mac' : 'Elite is not the front window on the Mac') }
    down(b)
    // A hold lasts only while the phone keeps renewing it, so a dropped connection lets go of the key.
    held.set(action, {binding: b, timer: setTimer(() => release(action), phase === 'tap' ? TAP_MS : HOLD_MS)})
    return {ok: true}
  }

  function arm(ms = 4 * 3600 * 1000) {
    armedUntil = now() + Math.max(1000, Math.min(8 * 3600 * 1000, Number(ms) || 0))
    setTimer(() => { if (!armed()) releaseAll() }, armedUntil - now() + 5)
    return {armed: true, armedUntil: new Date(armedUntil).toISOString()}
  }
  function disarm() { armedUntil = 0; releaseAll(); return {armed: false} }
  async function status() {
    let map = {}, problem = null
    try { map = await bindings() } catch (e) { problem = e.message }
    return {armed: armed(), armedUntil: armed() ? new Date(armedUntil).toISOString() : null, senderReady: sender.ready ? sender.ready() : true, problem,
      actions: ACTIONS.map(a => ({...a, bound: Boolean(map[a.id]), key: map[a.id] ? [...map[a.id].modifiers, map[a.id].key].map(k => k.replace(/^Key_/, '')).join(' + ') : null}))}
  }
  return {press, arm, disarm, status, releaseAll}
}

module.exports = {GAME_PATTERN, ACTIONS, KEYCODES, keycodeFor, activePreset, resolveBindings, bindKeys, createBindingsReader, createDeck}
