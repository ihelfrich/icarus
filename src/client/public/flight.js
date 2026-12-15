// Fly-by-wire page for a phone or tablet. Every key press Elite receives starts with a touch here: a tap
// sends one press, and a held button or the steering pad holds a key only while the finger is down.
(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  const base = local ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  let sayTimer = 0
  const say = (text, bad = false) => {
    el('status').textContent = text; el('status').dataset.kind = bad ? 'bad' : ''
    // A refusal stays up for a few seconds, then gets out of the way of the picture.
    clearTimeout(sayTimer); if (bad) sayTimer = setTimeout(() => { el('status').dataset.kind = '' }, 4500)
  }
  // Every screen gets one layout with no scrolling: the picture, the keys used on every jump, and the rest in tabs.
  el('viewslot').append(el('steer'))
  // One key's height is whatever lets the open tab fill its area without scrolling, within a comfortable range.
  const deckEl = document.querySelector('.deck'), wide = matchMedia('(min-width:900px) and (min-height:521px)')
  function sizeKeys() {
    const rows = {fly: 2, jump: 3, dock: 4, menus: 4, ship: 3, target: 2}[document.body.dataset.tab] || 3, gap = wide.matches ? 10 : 6
    const fit = Math.floor((deckEl.clientHeight - rows * gap - 12) / rows)
    deckEl.style.setProperty('--k', Math.max(wide.matches ? 38 : 34, Math.min(wide.matches ? 116 : 92, fit)) + 'px')
  }
  new ResizeObserver(sizeKeys).observe(deckEl)
  function showTab(name) {
    document.body.dataset.tab = name; localStorage.setItem('deck.tab', name); sizeKeys()
    for (const b of el('tabs').children) b.setAttribute('aria-current', String(b.dataset.tab === name))
  }
  for (const b of el('tabs').children) b.addEventListener('click', () => showTab(b.dataset.tab))
  showTab(['fly', 'jump', 'menus', 'ship', 'target','dock'].includes(localStorage.getItem('deck.tab')) ? localStorage.getItem('deck.tab') : 'fly')
  // The gateway forgets a device when the touch panel restarts on the Mac.
  let unpaired = false
  const lostPairing = r => { unpaired = r.status === 401; return unpaired }
  const PAIR = 'Pairing ended. Scan the QR code on the Mac again.'
  let actions = new Map(), armed = false

  async function post(path, body) {
    const r = await fetch(`${base}/flight/${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(4000)})
    const data = await r.json().catch(() => ({}))
    if (lostPairing(r)) throw Object.assign(new Error(PAIR), {status: 401})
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
  let origin = null
  const pad = el('pad'), dot = el('pad-dot'), AXES = [['YawLeftButton', 'YawRightButton'], ['PitchUpButton', 'PitchDownButton']]
  function steer(e) {
    const r = pad.getBoundingClientRect()
    let x, y, cx, cy
    if (small.matches && origin) {
      // On a phone the stick is wherever the thumb lands: push 22 px or more from that point in any direction.
      x = (e.clientX - origin.x) / 70; y = (e.clientY - origin.y) / 70
      const len = Math.hypot(x, y) || 1; cx = len > 1 ? x / len : x; cy = len > 1 ? y / len : y
      dot.style.transform = `translate(${origin.x - r.left - r.width / 2 + cx * 70}px,${origin.y - r.top - r.height / 2 + cy * 70}px)`
    } else {
      x = (e.clientX - r.left) / r.width * 2 - 1; y = (e.clientY - r.top) / r.height * 2 - 1
      const len = Math.hypot(x, y) || 1; cx = len > 1 ? x / len : x; cy = len > 1 ? y / len : y
      dot.style.transform = `translate(${cx * r.width / 2}px,${cy * r.height / 2}px)`
    }
    // Pushing the pad up pitches the nose down, as a stick does.
    const want = new Set()
    if (cx < -.28) want.add('YawLeftButton'); if (cx > .28) want.add('YawRightButton')
    if (cy < -.28) want.add('PitchDownButton'); if (cy > .28) want.add('PitchUpButton')
    for (const a of AXES.flat()) want.has(a) && actions.get(a)?.bound ? hold(a, null) : letGo(a, null)
  }
  function center() { origin = null; dot.style.transform = ''; for (const a of AXES.flat()) letGo(a, null) }
  pad.addEventListener('pointerdown', e => { e.preventDefault(); if (pad.dataset.off === 'true') return; pad.setPointerCapture(e.pointerId); origin = {x: e.clientX, y: e.clientY}; steer(e) })
  pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) steer(e) })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(end, center)
  addEventListener('blur', () => { letGoAll(); center() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { letGoAll(); center() } })

  // ---- arm state and bindings ----
  async function refresh() {
    try {
      const r = await fetch(`${base}/flight/status`, {cache: 'no-store', signal: AbortSignal.timeout(4000)})
      if (lostPairing(r)) throw Error(PAIR)
      const s = await r.json(); if (!r.ok) throw Error(s.error)
      actions = new Map(s.actions.map(a => [a.id, a])); armed = s.armed
      for (const button of document.querySelectorAll('.key')) {
        const a = actions.get(button.dataset.action)
        button.disabled = !a?.bound
        button.title = a?.bound ? `Sends ${a.key}` : 'Not bound to a keyboard key in Elite'
      }
      const steerable = AXES.flat().filter(a => actions.get(a)?.bound).length
      pad.dataset.off = String(!steerable); if (!(typeof viewing !== 'undefined' && viewing)) el('pad-hint').textContent = steerable === 4 ? 'Drag to steer' : steerable ? 'Some steering keys are not bound' : 'Bind pitch and yaw keys in Elite to steer'
      const missing = s.actions.filter(a => !a.bound).map(a => a.label)
      el('unbound').hidden = !missing.length
      el('unbound').textContent = missing.length ? `Not bound to a keyboard key in Elite, so switched off here: ${missing.join(', ')}. Bind each one under Options, Controls, then reload.` : ''
      const state = !s.senderReady || s.problem ? 'blocked' : armed ? 'on' : 'off'
      el('arm').dataset.state = state
      el('arm-text').textContent = state === 'blocked' ? (s.problem || 'Key sender not built') : armed ? `Armed until ${new Date(s.armedUntil).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}` : local ? 'Disarmed' : 'Disarmed. Arm it on the Mac.'
      el('arm-on').hidden = !local || armed; el('arm-off').hidden = !armed
      if (!armed) { letGoAll(); center() }
    } catch { el('arm').dataset.state = 'blocked'; el('arm-text').textContent = unpaired ? PAIR : 'No connection to the Mac'; letGoAll() }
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
  // ---- flight instruments: what the game's own files say, turned into one line of advice ----
  let guidanceLive=false;let voice = localStorage.getItem('deck.voice') === 'on', spokenKey = '', spokenAt = 0
  const voiceButton = el('voice')
  function showVoice() { voiceButton.setAttribute('aria-pressed', String(voice)); voiceButton.textContent = voice ? 'Voice on' : 'Voice off' }
  function speak(text) {
    if (!voice || !text || !('speechSynthesis' in window)) return
    speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u)
  }
  voiceButton.addEventListener('click', () => {
    voice = !voice; localStorage.setItem('deck.voice', voice ? 'on' : 'off'); showVoice()
    if (voice) speak('Voice on.'); else if ('speechSynthesis' in window) speechSynthesis.cancel()
  })
  showVoice()
  const chip = (text, cls = '') => { const s = document.createElement('span'); s.textContent = text; if (cls) s.className = cls; return s }
  async function instruments() {
    let d
    try { const r = await fetch(`${base}/flight/instruments`, {cache: 'no-store', signal: AbortSignal.timeout(3000)}); if (lostPairing(r)) throw Error(PAIR); d = await r.json(); if (!r.ok) throw Error(d.error) }
    catch { el('coach').dataset.level = unpaired ? 'danger' : 'idle'; el('c-title').textContent = unpaired ? 'Pairing ended' : 'No instruments'; el('c-text').textContent = unpaired ? 'Scan the QR code on the Mac again.' : 'The Mac is not answering.'; return }
    el('coach').style.opacity=guidanceLive?'1':'.58'
    if(!guidanceLive){
      el('c-title').textContent='Last instruments'
      el('c-text').textContent='Waiting for a fresh game status.'
      el('c-chips').replaceChildren()
      return
    }
    const a = d.advice, f = d.flags
    el('coach').dataset.level = a.level; el('c-title').textContent = a.title; el('c-text').textContent = a.text; document.body.dataset.advice = a.key
    // A new piece of advice is spoken once; danger repeats until it clears.
    if (guidanceLive && a.say && (a.key !== spokenKey || (a.level === 'danger' && Date.now() - spokenAt > 6000))) { speak(a.say); spokenAt = Date.now() }
    spokenKey = a.key
    const star = d.incoming || d.star, disc = el('c-disc')
    disc.dataset.lit = String(!!star); disc.dataset.fuel = String(star ? star.scoopable !== false : true)
    disc.style.background = star ? star.color : ''; disc.style.boxShadow = star ? `0 0 22px ${star.color}` : ''
    el('c-kind').textContent = star ? `${d.incoming ? 'Ahead: ' : ''}${star.kind}${star.scoopable ? ' · fuel' : star.scoopable === false ? ' · no fuel' : ''}` : 'No star yet'
    const fuel = el('c-fuel'); fuel.style.width = `${d.fuel.percent ?? 0}%`; fuel.dataset.low = String(f.lowFuel)
    el('c-fuel-text').textContent = d.fuel.main == null ? 'no reading' : `${d.fuel.main.toFixed(1)}${d.fuel.capacity ? ` / ${d.fuel.capacity}` : ''} t`
    const s = d.scoop, sc = el('c-scoop')
    sc.style.width = `${s.active ? Math.round((s.closeness ?? 0) * 100) : 0}%`; sc.dataset.hold = String(s.closeness != null && s.closeness >= .85)
    el('c-scoop-text').textContent = !s.active ? 'idle' : s.rate == null ? 'starting' : `${Math.round(s.rate * 1000)} kg/s${s.closeness != null ? ` · ${Math.round(s.closeness * 100)}%` : ''}`
    el('c-next').textContent = d.next && d.next.name ? `${d.next.name} · ${d.next.kind}${d.next.scoopable ? ' · fuel' : d.next.scoopable === false ? ' · no fuel' : ''}${d.next.remaining != null ? ` · ${d.next.remaining} left` : ''}` : 'no target'
    // Buttons that only do something in supercruise are dimmed outside it.
    for (const b of document.querySelectorAll('[data-needs=supercruise]')) b.classList.toggle('notnow', d.live && !f.supercruise)
    for (const b of document.querySelectorAll('[data-needs=scanner]')) b.classList.toggle('notnow', d.live && d.gui !== 9)
    const chips = el('c-chips'); chips.replaceChildren()
    if (d.live) {
      if (f.overheating) chips.append(chip('Overheating', 'bad'))
      if (f.hyperspace) chips.append(chip('Hyperspace')); else if (f.supercruise) chips.append(chip('Supercruise')); else if (f.docked) chips.append(chip('Docked')); else chips.append(chip('Normal space'))
      if (f.scooping) chips.append(chip('Scooping', 'good'))
      if (f.charging) chips.append(chip('Drive charging', 'good'))
      if (f.cooldown) chips.append(chip('Cooldown'))
      if (f.massLocked) chips.append(chip('Mass locked', 'warn'))
      if (f.lowFuel) chips.append(chip('Fuel low', 'bad'))
      // Any of these three stops the drive from charging.
      if (f.landingGear && !f.docked) chips.append(chip('Gear down', 'warn'))
      if (f.cargoScoop) chips.append(chip('Cargo scoop open', 'warn'))
      if (f.hardpoints) chips.append(chip('Hardpoints out', 'warn'))
    }
  }
  // ---- live view: the game window behind the steering pad, fetched only while switched on and visible ----
  let viewing = localStorage.getItem('deck.view') === 'on', viewTimer = 0, viewNote = '', viewMode = 'stream'
  const viewImage = el('view'), viewButton = el('view-toggle')
  const painted = () => { viewImage.hidden = false; viewNote = ''; if (pad.dataset.off !== 'true') el('pad-hint').textContent = 'Drag on the picture to steer' }
  // Why there is no picture, in the Mac's words; empty when a picture is in fact available.
  async function explain() {
    try { const r = await fetch(`${base}/flight/view.jpg`, {cache: 'no-store', signal: AbortSignal.timeout(4000)}); viewNote = r.ok ? '' : (await r.json()).error || 'Live view unavailable' } catch { viewNote = 'No connection to the Mac' }
    if (viewNote) { viewImage.hidden = true; el('pad-hint').textContent = viewNote }
  }
  // The Mac pushes pictures down one connection as it captures them. A browser that cannot show such a stream
  // falls back to asking for one picture after another.
  function startView() {
    clearTimeout(viewTimer)
    if (!viewing || document.hidden) return
    if (viewMode === 'poll') { viewImage.src = `${base}/flight/view.jpg?t=${Date.now()}`; return }
    viewImage.src = `${base}/flight/view.mjpeg?t=${Date.now()}`
    let waited = 0
    const watch = async () => {
      if (!viewing || viewMode !== 'stream') return
      if (viewImage.naturalWidth) return painted()
      if ((waited += 300) < 3000) { viewTimer = setTimeout(watch, 300); return }
      await explain()
      if (!viewNote) viewMode = 'poll'
      viewTimer = setTimeout(startView, viewNote ? 2000 : 0)
    }
    viewTimer = setTimeout(watch, 300)
  }
  viewImage.addEventListener('load', () => { painted(); if (viewMode === 'poll') viewTimer = setTimeout(startView, 15) })
  viewImage.addEventListener('error', async () => {
    if (!viewing || !viewImage.getAttribute('src')) return
    clearTimeout(viewTimer); await explain()
    // A picture exists but the stream failed: this Mac or browser cannot stream, so ask picture by picture.
    if (!viewNote && viewMode === 'stream') { viewMode = 'poll'; return startView() }
    viewTimer = setTimeout(startView, 2000)
  })
  function showView() {
    viewButton.setAttribute('aria-pressed', String(viewing)); viewButton.textContent = viewing ? 'Live view on' : 'Live view off'
    pad.classList.toggle('live', viewing); document.body.classList.toggle('viewing', viewing)
    if (viewing) startView(); else { clearTimeout(viewTimer); viewImage.hidden = true; viewImage.removeAttribute('src'); viewNote = ''; refresh() }
  }
  viewButton.addEventListener('click', () => { viewing = !viewing; localStorage.setItem('deck.view', viewing ? 'on' : 'off'); showView() })
  // A hidden page drops the stream so the Mac stops capturing, and picks it up again when shown.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(viewTimer); viewImage.removeAttribute('src') } else startView() })
  showView()

  // Keep the screen awake while the deck is open, where the browser allows it.
  let lock = null
  async function stayAwake() { try { if (!lock && navigator.wakeLock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null }) } } catch {} }
  addEventListener('pointerdown', stayAwake, {once: true}); document.addEventListener('visibilitychange', stayAwake)

  // The discovery guide: the one best next step from the journal and the unseen census. It only advises.
  let guideKey='',lastSpeech=''
  // The safety watch outranks the plan: a warning or danger takes the strip until it clears.
  let lastPlan=null,danger=null,saidDanger=new Map()
  async function watch(){
    if(document.hidden)return
    let top=null
    try{const r=await fetch(`${base}/safety`,{cache:'no-store',signal:AbortSignal.timeout(4000)});if(r.ok){const w=await r.json();const loud=(w.alerts||[]).filter(a=>a.level!=='note');top=loud[0]||null;const now=new Map(loud.map(a=>[a.key,a.level]));for(const a of loud)if(!saidDanger.has(a.key)||(a.level==='critical'&&saidDanger.get(a.key)!=='critical'))speak(a.say||a.title);saidDanger=now}}catch{}
    if(JSON.stringify(top)!==JSON.stringify(danger)){danger=top;guideKey='';drawPlan(lastPlan)}
  }
  setInterval(watch,2000);watch()
  window.addEventListener('expedition-state',({detail})=>{lastPlan=detail;drawPlan(detail)})
  function drawPlan(g){
    guidanceLive=!!g?.health.live
    const s=danger?{kind:'danger',level:'warn',title:danger.title,text:danger.text}:g?.step||{kind:'wait',level:'idle',title:'Guidance paused',text:'Reconnect to the Mac.'}
    const key=JSON.stringify([g?.system,s,g?.health.reason,g?.plan.revision])
    if(key===guideKey)return
    guideKey=key
    el('guide').dataset.level=s.level
    el('g-reason').textContent=s.text
    el('tabs').querySelector('[data-tab=dock]').dataset.hint=String(['request','land','denied'].includes(s.kind))
    el('g-eyebrow').textContent=danger?(danger.level==='critical'?'Danger':'Warning'):g?.plan.objective||'Offline'
    el('g-title').textContent=s.title
    const b=el('g-copy'); b.hidden=!s.copy;b.dataset.name=s.copy||'';b.textContent=local?'Copy name':'Copy to Mac'
    const phrase=s.title+(s.kind==='denied'?' · '+s.text:'')
    if(guidanceLive && !['wait','survey','danger'].includes(s.kind)&&phrase!==lastSpeech)speak(phrase)
    lastSpeech=guidanceLive?phrase:''
    if(!guidanceLive&&!danger&&voice&&'speechSynthesis' in window)speechSynthesis.cancel()
  }
  el('g-copy').addEventListener('click', async () => {
    const b = el('g-copy'), text = b.dataset.name; if (!text) return
    let ok = false
    try { const r = await fetch(`${base}/clipboard`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text})}); ok = r.ok } catch {}
    b.textContent = ok ? 'On the Mac clipboard' : 'Copy failed'; setTimeout(() => { b.textContent = local ? 'Copy name' : 'Copy to Mac' }, 1800)
  })


  // A phone keeps this page open for days. When a newer build is served, load it, but never while a key is held.
  let build = null
  async function checkBuild() {
    try {
      const tags = await Promise.all(['flight.html', 'flight.js', 'flight.css'].map(async f => (await fetch(f, {method: 'HEAD', cache: 'no-store'})).headers.get('etag')))
      const now = tags.join('|'); if (build && now !== build && !tags.includes(null) && !document.querySelector('.held')) location.reload(); if (!tags.includes(null)) build = now
    } catch {}
  }
  checkBuild(); setInterval(checkBuild, 60000)

  refresh(); readouts(); instruments(); setInterval(refresh, 5000); setInterval(readouts, 5000); setInterval(instruments, 700)
})()
