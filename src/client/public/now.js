// Now: the safety watch first, then the expedition's one next step. It reads and speaks; it never sends a key.
;(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname), base = local ? '/cockpit' : '/api'
  const el = id => document.getElementById(id)
  const make = (tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n }

  let voice = false
  try { voice = localStorage.getItem('now-voice') === 'on' } catch {}
  const showVoice = () => { el('voice').setAttribute('aria-pressed', String(voice)); el('voice').textContent = voice ? 'Voice on' : 'Voice off' }
  // Danger interrupts whatever is being said; a step waits its turn.
  const speak = (text, urgent) => {
    if (!voice || !('speechSynthesis' in window)) return
    if (urgent) speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u)
  }
  el('voice').addEventListener('click', () => {
    voice = !voice; try { localStorage.setItem('now-voice', voice ? 'on' : 'off') } catch {}
    showVoice(); if (voice) speak('Voice on.', true); else if ('speechSynthesis' in window) speechSynthesis.cancel()
  })
  showVoice()

  let plan = null, safety = null, said = new Map(), lastStep = ''
  const rank = {critical: 3, warn: 2, note: 1}

  function drawSafety() {
    const loud = (safety?.alerts || []).filter(a => a.level !== 'note')
    document.body.dataset.level = loud[0]?.level || 'clear'
    el('alerts').replaceChildren(...loud.map(a => { const box = make('div'); box.className = 'alert'; box.dataset.level = a.level; box.append(make('strong', a.title), make('p', a.text)); return box }))
    el('clear').hidden = !(safety?.live && !loud.length)
    // Say each alert once, again only if it gets worse, and forget it once it clears.
    const now = new Map(loud.map(a => [a.key, a.level]))
    for (const a of loud) if (!said.has(a.key) || rank[a.level] > rank[said.get(a.key)]) speak(a.say || a.title, a.level === 'critical')
    said = now
    drawNotes()
  }

  function drawNotes() {
    const items = []
    for (const a of safety?.alerts || []) if (a.level === 'note') { const li = make('li'); li.append(make('b', a.title + '. '), a.text); items.push(li) }
    for (const n of plan?.step?.notes || []) items.push(make('li', n.text))
    el('notes').replaceChildren(...items)
  }

  function drawPlan() {
    const g = plan, live = !!g?.health?.live
    const s = g?.step || {kind: 'wait', level: 'idle', title: 'Guidance paused', text: 'Reconnecting to the Mac.'}
    el('system').textContent = g?.system || 'Waiting for Elite'
    el('fresh').textContent = !g ? 'Not connected to the Mac' : live ? `${g.plan?.objective || 'Expedition'} plan · live` : g.health?.reason || 'Not live'
    el('step').dataset.level = live ? s.level || 'info' : 'idle'
    el('title').textContent = s.title
    el('text').textContent = s.text || ''
    const b = el('copy'); b.hidden = !s.copy; b.dataset.name = s.copy || ''; b.textContent = local ? 'Copy name' : 'Copy to Mac'
    drawNotes()
    const phrase = s.title
    const busy = document.body.dataset.level === 'critical'
    if (live && !['wait', 'survey'].includes(s.kind) && phrase !== lastStep && !busy) speak(phrase + '.')
    lastStep = live ? phrase : ''
  }

  window.addEventListener('expedition-state', ({detail}) => { plan = detail; drawPlan() })

  async function pollSafety() {
    if (document.hidden) return
    try {
      const r = await fetch(`${base}/safety`, {cache: 'no-store', signal: AbortSignal.timeout(4000)})
      if (!r.ok) throw Error()
      safety = await r.json()
    } catch { safety = null }
    drawSafety()
  }
  pollSafety(); setInterval(pollSafety, 2000)

  el('copy').addEventListener('click', async () => {
    const b = el('copy'), text = b.dataset.name; if (!text) return
    let ok = false
    try {
      if (local && navigator.clipboard) { await navigator.clipboard.writeText(text); ok = true }
      else { const r = await fetch(`${base}/clipboard`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text})}); ok = r.ok }
    } catch {}
    b.textContent = ok ? (local ? 'Copied' : 'On the Mac clipboard') : 'Copy failed'
    setTimeout(() => { b.textContent = local ? 'Copy name' : 'Copy to Mac' }, 1800)
  })

  // A tablet keeps this page open all session: keep the screen awake, and load a newer build when one is served.
  let lock = null
  async function stayAwake() { try { if (!lock && navigator.wakeLock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null }) } } catch {} }
  addEventListener('pointerdown', stayAwake, {once: true}); document.addEventListener('visibilitychange', () => { stayAwake(); if (!document.hidden) pollSafety() })
  let build = null
  async function checkBuild() {
    try {
      const tags = await Promise.all(['now.html', 'now.js', 'now.css'].map(async f => (await fetch(f, {method: 'HEAD', cache: 'no-store'})).headers.get('etag')))
      const t = tags.join('|'); if (build && t !== build && !tags.includes(null)) location.reload(); if (!tags.includes(null)) build = t
    } catch {}
  }
  checkBuild(); setInterval(checkBuild, 60000)
})()
