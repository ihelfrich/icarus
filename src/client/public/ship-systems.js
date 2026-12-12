(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '—'
  const dec = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value) : '—'
  const node = (tag,text,className) => { const e=document.createElement(tag); if(text!==undefined)e.textContent=text; if(className)e.className=className; return e }
  let data=null,filter='all',busy=false
  const touch = new URLSearchParams(location.search).get('surface')==='touch'
  const endpoint = touch ? '/api/ship' : '/cockpit/ship'
  function put(id,value){$(id).textContent=value}
  function renderModules(){
    const box=$('modules');box.replaceChildren()
    const list=data?.modules||[]
    const shown=list.filter(m=>filter==='all'||(filter==='attention'?m.health!==null&&m.health<.8:m.category===filter))
    if(!shown.length){box.append(node('p',!data?.ship?'No confirmed loadout yet.':filter==='attention'?'No modules below 80% in the last recorded loadout.':'No modules in this category.','empty'));return}
    const frag=document.createDocumentFragment()
    for(const m of shown){
      const row=node('div',undefined,'module')
      const title=node('div',undefined,'module-title');title.append(node('span',m.category.toUpperCase(),'category '+m.category),node('strong',m.name),node('span',m.slotName))
      const condition=node('div',undefined,'condition-score'+(m.health!==null&&m.health<.8?' warn':''))
      condition.append(node('span',m.health===null?'Condition unknown':Math.round(m.health*100)+'% recorded'))
      if(m.health!==null){const p=node('progress');p.max=100;p.value=Math.round(m.health*100);p.setAttribute('aria-label',m.name+' condition');condition.append(p)}
      const flags=node('div',undefined,'module-flags')
      if(m.on===false)flags.append(node('span','OFF','flag off'))
      if(m.priority!==null)flags.append(node('span','P'+m.priority,'flag'))
      if(m.engineering)flags.append(node('span','ENG '+(m.engineeringLevel??''),'flag'))
      if(!flags.childNodes.length)flags.append(node('span','—','module-meta'))
      row.append(title,condition,flags);frag.append(row)
    }
    box.append(frag)
  }
  function render(d){
    data=d;const s=d.ship
    put('session',s?'LOADOUT RECORDED':d.loaded?'SHIP DATA PENDING':'JOURNAL STANDBY')
    $('session').classList.toggle('live',!!s)
    put('identity',s?[s.name||s.type,s.name?s.type:null,s.ident].filter(Boolean).join(' · '):'Waiting for a confirmed commander loadout')
    put('notice',s?'Recorded loadout available. Confirm changing power, damage and repair states in Elite.':d.source||'No current ship export available.')
    put('fuel',d.fuel?dec(d.fuel.main)+' / '+dec(d.fuel.capacity)+' t':'—')
    $('fuelMeter').value=d.fuel&&d.fuel.capacity>0?Math.max(0,Math.min(100,Math.round(100*d.fuel.main/d.fuel.capacity))):0
    put('fuelNote',d.fuel?'Fuel export '+Math.round(d.fuel.ageSeconds||0)+' s old':'Awaiting fresh fuel export')
    put('cargo',s&&s.cargoCapacity!==null?(s.cargoCount===null?'—':fmt(s.cargoCount))+' / '+fmt(s.cargoCapacity)+' t':'—')
    put('rebuy',s&&s.rebuy!==null?fmt(Math.round(s.rebuy)):'—')
    put('range',s&&s.maxJumpRange!==null?dec(s.maxJumpRange)+' ly':'—')
    put('moduleCount',d.modules.length+' MODULES')
    put('attention',s?String(d.attention.length):'—')
    put('offline',s?String(d.modules.filter(m=>m.on===false).length):'—')
    put('power',s&&s.modulePowerDraw!==null?dec(s.modulePowerDraw)+' MW':'—')
    put('onBoard',s?(s.onBoard?'Yes':'No at last check'):'—')
    put('source',d.source||'No source available')
    $('source').parentElement.classList.toggle('live',!!s)
    renderModules()
  }
  async function refresh(){
    if(busy||document.hidden)return;busy=true
    try{const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('unavailable');render(await response.json())}
    catch{put('notice','Ship data unavailable. The last displayed reading may be stale.');$('session').classList.remove('live');put('session','CONNECTION LOST')}
    finally{busy=false}
  }
  $('filters').addEventListener('click',event=>{const b=event.target.closest('button[data-filter]');if(!b)return;filter=b.dataset.filter;for(const e of $('filters').querySelectorAll('button'))e.setAttribute('aria-pressed',String(e===b));renderModules()})
  $('refresh').addEventListener('click',refresh)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
  refresh();setInterval(refresh,10000)
})()
