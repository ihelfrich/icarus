// Shared by the planning pages: copy buttons, capped lists, a bar of views, and a reload when a newer build is served.
window.Desk = (() => {
  async function copyText(text) {
    let sent = false
    const remote = !['localhost', '127.0.0.1'].includes(location.hostname)
    if (remote) { try { const r = await fetch('/api/clipboard', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text})}); if (r.ok) sent = true } catch {} }
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return sent ? 'mac' : true } } catch {}
    const box = document.createElement('textarea'); box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
    document.body.append(box); box.select(); box.setSelectionRange(0, text.length)
    let ok = false; try { ok = document.execCommand('copy') } catch {}
    box.remove(); return sent ? 'mac' : ok
  }
  function copyButton(name, label = 'Copy name') {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'copy'; b.textContent = label; b.title = `Copy "${name}"`
    b.addEventListener('click', async () => { const done = await copyText(name); b.textContent = done === 'mac' ? 'On the Mac clipboard' : done ? 'Copied' : 'Copy failed'; setTimeout(() => { b.textContent = label }, 1500) })
    return b
  }

  // A long list shows its first rows and grows on request. It keeps its size when the page redraws it.
  function cap(ol, size) {
    let shown = size
    const draw = () => {
      ol.querySelector(':scope > .more-row')?.remove()
      const rows = [...ol.children]
      rows.forEach((r, i) => { r.hidden = i >= shown })
      const left = rows.length - shown
      if (left <= 0) return
      const more = document.createElement('li'), b = document.createElement('button'); more.className = 'more-row'; b.type = 'button'
      b.textContent = `Show ${Math.min(size, left)} more (${left} left)`; b.addEventListener('click', () => { shown += size; redraw() }); more.append(b); ol.append(more)
    }
    const watcher = new MutationObserver(() => redraw())
    function redraw() { watcher.disconnect(); draw(); watcher.observe(ol, {childList: true}) }
    redraw()
  }

  // One section on screen at a time, chosen from the bar that stays at the top.
  let show = () => {}
  function views(fallback) {
    const panels = [...document.querySelectorAll('[data-view-panel]')], tabs = [...document.querySelectorAll('.views button')], key = 'desk-view' + location.pathname
    show = (name, scroll = true) => {
      if (!panels.some(v => v.dataset.viewPanel === name)) name = fallback
      for (const v of panels) v.hidden = v.dataset.viewPanel !== name
      for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.view === name))
      try { localStorage.setItem(key, name) } catch {}
      if (scroll) window.scrollTo(0, 0)
    }
    for (const t of tabs) t.addEventListener('click', () => show(t.dataset.view))
    let stored = null; try { stored = localStorage.getItem(key) } catch {}
    show(stored || fallback, false)
  }

  // The app keeps a page open for days. When a newer build is served, load it, so an update is never invisible.
  function selfRefresh(files) {
    let build = null
    async function check() {
      try {
        const tags = await Promise.all(files.map(async f => (await fetch(f, {method: 'HEAD', cache: 'no-store'})).headers.get('etag')))
        if (tags.includes(null)) return
        const now = tags.join('|'); if (build && now !== build) location.reload(); build = now
      } catch {}
    }
    check(); setInterval(check, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) check() })
  }
  // A guide card: one next step from the service, redrawn only when it changes, spoken when voice is on.
  function guide({url, box, voiceKey = 'desk-voice', heads = {}}) {
    const q = sel => box.querySelector(sel), make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
    let key = '', voice = false; try { voice = localStorage.getItem(voiceKey) === 'on' } catch {}
    const speak = text => { if (!voice || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u) }
    const vb = q('.g-voice'), showVoice = () => { vb.textContent = voice ? 'Voice on' : 'Voice off'; vb.setAttribute('aria-pressed', String(voice)) }
    vb.addEventListener('click', () => { voice = !voice; try { localStorage.setItem(voiceKey, voice ? 'on' : 'off') } catch {}; showVoice(); if (voice) speak('Voice on.'); else if ('speechSynthesis' in window) speechSynthesis.cancel() })
    showVoice()
    function draw(g) {
      const s = g.step, now = JSON.stringify(s); if (now === key) return; key = now
      box.dataset.level = s.level
      q('.g-eyebrow').textContent = s.kind === 'wait' ? 'Guide' : heads[s.kind] || 'Do this next'
      q('.g-title').textContent = s.title; q('.g-text').textContent = s.text
      const slot = q('.g-copy-slot'); slot.replaceChildren(); if (s.copy) { const b = copyButton(s.copy, 'Copy system'); b.classList.add('big'); slot.append(b) }
      q('.g-items').replaceChildren(...s.items.map(i => { const li = make('li'); li.append(make('b', '', i.name), make('span', '', i.detail)); if (i.copy) li.append(copyButton(i.copy, 'Copy system')); return li }))
      q('.g-items-head').hidden = !s.items.length
      q('.g-notes').replaceChildren(...s.notes.map(n => make('li', n.kind, n.text)))
      if (s.kind !== 'wait' && live) speak(s.title + '.')
    }
    let live=false
    window.addEventListener('expedition-state',({detail})=>{
      live=!!detail?.health.live
      if(!live){key='';box.dataset.level='idle';q('.g-title').textContent='Planning only';q('.g-text').textContent=detail?.health.reason||'Reconnecting to the Mac';q('.g-copy-slot').replaceChildren();q('.g-items').replaceChildren();q('.g-notes').replaceChildren();q('.g-items-head').hidden=true}
    })
    async function poll(){if(!live)return;try{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error();const g=await r.json();if(live)draw(g)}catch{draw({step:{kind:'wait',title:'Trade guide paused',text:'Price book unavailable',items:[],notes:[]}})}}
    poll(); setInterval(() => { if (!document.hidden) poll() }, 3000)
  }
  return {copyButton, cap, views, show: (...a) => show(...a), selfRefresh, guide}
})()
