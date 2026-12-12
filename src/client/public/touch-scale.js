(() => {
  'use strict'
  const key = 'eliteCockpit.textScale.v2'
  const legacyKey = 'eliteTouch.textScale.v1'
  const min = .8, max = 1.8
  const read = () => {
    try {
      const value = localStorage.getItem(key) ?? localStorage.getItem(legacyKey)
      const number = Number(value)
      return value !== null && Number.isFinite(number) && number >= min && number <= max ? number : 1
    } catch { return 1 }
  }
  let scale = read()
  const apply = () => {
    document.body.style.zoom = String(scale)
    for (const value of document.querySelectorAll('[data-text-scale-value], #text-size-value')) value.textContent = `${Math.round(scale * 100)}%`
  }
  const change = step => {
    scale = Math.max(min, Math.min(max, Math.round((scale + step) * 10) / 10))
    try { localStorage.setItem(key, String(scale)) } catch {}
    apply()
  }
  const button = (label, title, step) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.textContent = label
    element.setAttribute('aria-label', title)
    element.addEventListener('click', () => change(step))
    return element
  }
  function installControl () {
    if (document.querySelector('[data-text-size]')) {
      for (const existing of document.querySelectorAll('[data-text-size]')) existing.addEventListener('click', () => change(Number(existing.dataset.textSize)))
      return
    }
    const style = document.createElement('style')
    style.textContent = '.cockpit-scale{position:fixed;z-index:10000;right:16px;bottom:16px;display:flex;align-items:end;gap:7px;font:600 13px system-ui,sans-serif;color:#e9faff}.cockpit-scale button{cursor:pointer;min-width:42px;min-height:42px;border:1px solid #6da8b6;border-radius:8px;background:#103447;color:#e9faff;font:700 14px system-ui,sans-serif;box-shadow:0 4px 20px #0008}.cockpit-scale button:hover,.cockpit-scale button:focus-visible{background:#20546a;outline:2px solid #9de9e2;outline-offset:2px}.cockpit-scale-panel{display:flex;align-items:center;gap:5px;padding:5px;border:1px solid #537d8b;border-radius:10px;background:#071c29f2;box-shadow:0 6px 24px #0009}.cockpit-scale-panel[hidden]{display:none}.cockpit-scale-panel span{min-width:45px;text-align:center;font-variant-numeric:tabular-nums}@media print{.cockpit-scale{display:none}}'
    document.head.append(style)
    const root = document.createElement('div'); root.className = 'cockpit-scale'; root.setAttribute('aria-label', 'Interface text size')
    const panel = document.createElement('div'); panel.className = 'cockpit-scale-panel'; panel.hidden = true
    panel.append(button('A−', 'Decrease interface text size', -.1))
    const value = document.createElement('span'); value.dataset.textScaleValue = ''; panel.append(value)
    panel.append(button('A+', 'Increase interface text size', .1))
    const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = '100%'; reset.setAttribute('aria-label', 'Reset interface text size'); reset.addEventListener('click', () => { scale = 1; try { localStorage.setItem(key, '1') } catch {} apply() }); panel.append(reset)
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.textContent = 'Aa'; toggle.setAttribute('aria-label', 'Text size'); toggle.setAttribute('aria-expanded', 'false')
    toggle.addEventListener('click', () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)) })
    root.append(panel, toggle); document.body.append(root)
  }
  document.addEventListener('DOMContentLoaded', () => { installControl(); apply() })
})()
