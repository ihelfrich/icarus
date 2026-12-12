(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const touch = new URLSearchParams(location.search).get('surface') === 'touch'
  const endpoint = touch ? '/api/controls' : '/cockpit/controls'
  if (touch) { document.body.classList.add('touch'); $('touch-back').hidden = false }
  let current = 'flight'
  let data = null
  const names = {
    Key_LeftControl:'Control',Key_RightControl:'Control',Key_LeftAlt:'Option',Key_RightAlt:'Option',Key_LeftShift:'Shift',Key_RightShift:'Shift',Key_Space:'Space',Key_Tab:'Tab',Key_Enter:'Return',Key_UpArrow:'↑',Key_DownArrow:'↓',Key_LeftArrow:'←',Key_RightArrow:'→',Key_Slash:'/',Key_Minus:'−',
    Mouse_1:'Mouse left',Mouse_2:'Mouse right',Mouse_3:'Mouse middle',Pos_Mouse_ZAxis:'Wheel up',Neg_Mouse_ZAxis:'Wheel down'
  }
  const keyName = key => names[key] || key?.replace(/^Key_/,'').replace(/^Mouse_/,'Mouse ') || 'Unknown'
  const chord = binding => [...binding.modifiers.map(keyName),keyName(binding.key)].join(' + ')
  const node = (tag,value,className) => {const item=document.createElement(tag);if(value!==undefined)item.textContent=value;if(className)item.className=className;return item}
  function renderGroup() {
    if (!data?.installed) return
    const group = data.categories.find(entry => entry.id === current) || data.categories[0]
    $('group-hint').textContent = group.hint
    for (const button of $('groups').querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.group === group.id))
    const list = $('bindings');list.replaceChildren()
    const fragment = document.createDocumentFragment()
    const query=$('control-search').value.trim().toLowerCase()
    const matching=group.actions.filter(action=>!query||[action.label,action.id,...action.bindings.map(chord)].some(value=>value.toLowerCase().includes(query)))
    $('control-count').textContent=`${matching.length} of ${group.actions.length} actions shown`
    if (!matching.length) {list.append(node('p','No matching actions in this context. Try All actions.','empty'));return}
    for (const action of matching) {
      const row = node('div',undefined,'binding')
      const title=node('span',action.label,'label')
      if(group.id==='all')title.title=action.id
      row.append(title)
      const keys = node('div',undefined,'keys')
      if (!action.bindings.length) keys.append(node('span','UNBOUND','unbound'))
      for (const binding of action.bindings) {
        const added = binding.modifiers.includes('Key_LeftControl') && binding.modifiers.includes('Key_LeftAlt')
        keys.append(node('kbd',chord(binding),added?'added':''))
      }
      row.append(keys);fragment.append(row)
    }
    list.append(fragment)
  }
  function render(value) {
    data = value
    $('preset').textContent = value.installed ? `${value.preset} · v${value.version}` : 'NOT FOUND'
    document.querySelector('.beacon').classList.toggle('ready',!!value.installed)
    const verified = value.customShortcuts?.filter(row => row.installed).length || 0
    $('verified').textContent = value.installed ? `${verified} / ${value.customShortcuts.length} VERIFIED` : '—'
    $('selected').textContent = 'CHECK IN GAME'
    $('modified').textContent = value.modifiedAt ? new Date(value.modifiedAt).toLocaleString() : '—'
    $('notice').textContent = value.note || 'Control file unavailable.'
    $('mouse-x').textContent = value.flight?.mouseX?.replace(/^Bindings_Mouse/,'') || '—'
    $('mouse-y').textContent = value.flight?.mouseY?.replace(/^Bindings_Mouse/,'') || '—'
    const tabs = $('groups');tabs.replaceChildren()
    for (const group of value.categories || []) {const button=node('button',group.title);button.type='button';button.dataset.group=group.id;button.addEventListener('click',()=>{current=group.id;renderGroup()});tabs.append(button)}
    if (value.installed) renderGroup()
    else $('bindings').replaceChildren(node('p','No installed preset to inspect.','empty'))
  }
  async function refresh() {
    $('refresh').disabled = true
    try {
      const response = await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(5000)})
      if (!response.ok) throw Error('unavailable')
      render(await response.json())
    } catch { $('notice').textContent = 'The control file could not be read. Check that Elite Cockpit is running.' }
    finally { $('refresh').disabled = false }
  }
  $('refresh').addEventListener('click',refresh)
  $('control-search').addEventListener('input',renderGroup)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
  refresh()
})()
