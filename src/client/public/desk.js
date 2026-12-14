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
  return {copyButton, cap, views, show: (...a) => show(...a), selfRefresh}
})()
