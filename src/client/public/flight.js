// Fly-by-wire page for a phone or tablet. Every key press Elite receives starts with a touch here: a tap
// sends one press, and a held button or the steering pad holds a key only while the finger is down.
(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  const base = local ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const say = (text, bad = false) => { el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : '' }
  let actions = new Map(), armed = false

  async function post(path, body) {
    const r = await fetch(`${base}/flight/${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(4000)})
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(data.error || 'Fly-by-wire unavailable'), {status: r.status})
    return data
  }
  const flash = (button, cls) => { if (!button) return; button.classList.add(cls); setTimeout(() => button.classList.remove(cls), 220) }
  async function send(action, phase, button) {
    try { await post('press', {action, phase}); if (phase !== 'up') flash(button, 'sent'); return true }
    catch (e) { if (phase !== 'up') { flash(button, 'refused'); say(e.message, true); if (e.status === 423) refresh() } return false }
  }

  // ---- holds: renewed four times a second; the Mac lets go 0.6 s after the last renewal ----
  const holds = new Map()
  function hold(action, button) {
    if (holds.has(action)) return
    send(action, 'down', button)
    holds.set(action, setInterval(() => send(action, 'down', null), 250))
    button?.classList.add('held')
  }
  function letGo(action, button) {
    if (!holds.has(action)) return
    clearInterval(holds.get(action)); holds.delete(action); send(action, 'up', null)
    button?.classList.remove('held')
  }
  const letGoAll = () => { for (const a of [...holds.keys()]) letGo(a, document.querySelector(`[data-action="${a}"]`)) }

  for (const button of document.querySelectorAll('.key')) {
    const id = button.dataset.action
    button.addEventListener('contextmenu', e => e.preventDefault())
    button.addEventListener('pointerdown', e => {
      e.preventDefault(); if (button.disabled) return
      const a = actions.get(id); if (!a) return
      if (a.kind === 'hold') { button.setPointerCapture(e.pointerId); hold(id, button) } else send(id, 'tap', button)
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(end, () => letGo(id, button))
  }

  // ---- steering pad: direction from the center picks which pitch and yaw keys are held ----
  const pad = el('pad'), dot = el('pad-dot'), AXES = [['YawLeftButton', 'YawRightButton'], ['PitchUpButton', 'PitchDownButton']]
  function steer(e) {
    const r = pad.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1
    const len = Math.hypot(x, y) || 1, cx = len > 1 ? x / len : x, cy = len > 1 ? y / len : y
    dot.style.transform = `translate(${cx * r.width / 2}px,${cy * r.height / 2}px)`
    // Pushing the pad up pitches the nose down, as a stick does.
    const want = new Set()
    if (cx < -.28) want.add('YawLeftButton'); if (cx > .28) want.add('YawRightButton')
    if (cy < -.28) want.add('PitchDownButton'); if (cy > .28) want.add('PitchUpButton')
    for (const a of AXES.flat()) want.has(a) && actions.get(a)?.bound ? hold(a, null) : letGo(a, null)
  }
  function center() { dot.style.transform = ''; for (const a of AXES.flat()) letGo(a, null) }
  pad.addEventListener('pointerdown', e => { e.preventDefault(); if (pad.dataset.off === 'true') return; pad.setPointerCapture(e.pointerId); steer(e) })
  pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) steer(e) })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(end, center)
  addEventListener('blur', () => { letGoAll(); center() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { letGoAll(); center() } })

  // ---- arm state and bindings ----
  async function refresh() {
    try {
      const r = await fetch(`${base}/flight/status`, {cache: 'no-store', signal: AbortSignal.timeout(4000)})
      const s = await r.json(); if (!r.ok) throw Error(s.error)
      actions = new Map(s.actions.map(a => [a.id, a])); armed = s.armed
      for (const button of document.querySelectorAll('.key')) {
        const a = actions.get(button.dataset.action)
        button.disabled = !a?.bound
        button.title = a?.bound ? `Sends ${a.key}` : 'Not bound to a keyboard key in Elite'
      }
      const steerable = AXES.flat().filter(a => actions.get(a)?.bound).length
      pad.dataset.off = String(!steerable); el('pad-hint').textContent = steerable === 4 ? 'Drag to steer' : steerable ? 'Some steering keys are not bound' : 'Bind pitch and yaw keys in Elite to steer'
      const missing = s.actions.filter(a => !a.bound).map(a => a.label)
      el('unbound').hidden = !missing.length
      el('unbound').textContent = missing.length ? `Not bound to a keyboard key in Elite, so switched off here: ${missing.join(', ')}. Bind each one under Options, Controls, then reload.` : ''
      const state = !s.senderReady || s.problem ? 'blocked' : armed ? 'on' : 'off'
      el('arm').dataset.state = state
      el('arm-text').textContent = state === 'blocked' ? (s.problem || 'Key sender not built') : armed ? `Armed until ${new Date(s.armedUntil).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}` : local ? 'Disarmed' : 'Disarmed. Arm it on the Mac.'
      el('arm-on').hidden = !local || armed; el('arm-off').hidden = !armed
      if (!armed) { letGoAll(); center() }
    } catch { el('arm').dataset.state = 'blocked'; el('arm-text').textContent = 'No connection to the Mac'; letGoAll() }
  }
  el('arm-on').addEventListener('click', async () => { try { await post('arm', {minutes: 240}); say('Armed. Keys reach Elite only while it is the front window on the Mac.') } catch (e) { say(e.message, true) } refresh() })
  el('arm-off').addEventListener('click', async () => { letGoAll(); try { await post('disarm', {}); say('Disarmed. No key will be sent.') } catch (e) { say(e.message, true) } refresh() })

  // ---- readouts from the journal ----
  async function readouts() {
    try {
      const r = await fetch(`${base}/journey`, {cache: 'no-store', signal: AbortSignal.timeout(5000)}); const d = await r.json(); if (!r.ok) return
      el('r-system').textContent = d.system || '—'
      el('r-fuel').textContent = d.fuel && Number.isFinite(d.fuel.main) ? `${d.fuel.main.toFixed(1)} / ${d.fuel.capacity} t${d.fuel.usable === false ? ' (old)' : ''}` : '—'
      const next = (d.route || []).find(x => x && x.system && x.system !== d.system)
      el('r-next').textContent = next ? `${next.system}${next.scoopable ? ' · scoop' : ''}` : d.destination || 'No plotted route'
      el('r-jumps').textContent = Number.isFinite(d.remainingJumps) ? String(d.remainingJumps) : '—'
    } catch {}
  }
  refresh(); readouts(); setInterval(refresh, 5000); setInterval(readouts, 5000)
})()
