(() => {
  'use strict'
  const $=id=>document.getElementById(id)
  const touch=new URLSearchParams(location.search).get('surface')==='touch'
  if(touch){$('touch-back').hidden=false;$('control-atlas').href='/controls.html?surface=touch'}
  const endpoint=touch?'/api/operations':'/cockpit/operations'
  const controlsEndpoint=touch?'/api/controls':'/cockpit/controls'
  const fmt=n=>Number.isFinite(n)?Math.round(n).toLocaleString():'—'
  const put=(id,value)=>{const node=$(id),next=value==null?'—':String(value);if(node.textContent!==next)node.textContent=next}
  const create=(tag,text,className)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(className)n.className=className;return n}
  const guides={
    hunt:{title:'Bounty hunt / identify before firing',context:'This sequence is a reminder, not a firing decision. The live HUD and complete scan decide legality.',steps:[['CycleNextTarget','Select a contact'],['SelectTarget','Hold a target lock'],[null,'Complete the in-game scan and confirm legal status'],['DeployHardpointToggle','Deploy hardpoints after confirmation'],['IncreaseSystemsPower','Allocate power to shields'],['PrimaryFire','Fire only when Elite confirms a lawful engagement']]},
    combat:{title:'Ship combat / stabilize and engage',context:'Use the current HUD for shields, heat, target state, and power; journal updates can arrive late.',steps:[['IncreaseSystemsPower','Reinforce shields'],['CycleNextTarget','Select the intended contact'],['DeployHardpointToggle','Prepare hardpoints'],['IncreaseWeaponsPower','Supply weapons'],['DeployHeatSink','Manage rising heat'],['SetSpeedZero','Stop throttle for precise maneuvering']]},
    ground:{title:'On foot / survive the encounter',context:'Suit health and oxygen on this desk are exported status, so use the game HUD in a fight.',steps:[['HumanoidToggleShieldsButton','Raise suit shields'],['HumanoidSprintButton','Move to cover'],['HumanoidHealthPack','Use a medkit when needed'],['HumanoidBattery','Restore suit energy when needed'],['HumanoidReloadButton','Reload behind cover'],['HumanoidToggleNightVisionButton','Use night vision in low light']]},
    travel:{title:'Travel / plot and verify each leg',context:'Elite plots the route. This desk shows your installed keys; it does not jump or steer the ship.',steps:[['GalaxyMapOpen','Open the Galaxy Map and plot a route in Elite'],['TargetNextRouteSystem','Select the next plotted system'],[null,'Align with the target and check fuel in the game HUD'],['HyperSuperCombination','Engage the FSD when Elite permits it'],['SetSpeedZero','Set throttle to zero after arrival'],['Supercruise','Enter supercruise when travelling within a system']]},
    docking:{title:'Docking / clearance before approach',context:'Request access in Elite’s Contacts panel. An installed docking computer can take over only under its in-game conditions.',steps:[['FocusLeftPanel','Open the left panel and inspect Contacts'],[null,'Select the station and request docking in Elite'],[null,'Wait for clearance and verify your assigned pad'],['SetSpeedZero','Control your approach speed'],['LandingGearToggle','Deploy landing gear'],[null,'Watch the HUD; use the docking computer only if fitted and active']]},
    survey:{title:'Survey / resolve the system',context:'Use the FSS and surface scanner in Elite; journal counts here may trail what you see in game.',steps:[['ExplorationFSSEnter','Open the Full Spectrum System Scanner'],['ExplorationFSSDiscoveryScan','Run the discovery scan'],['ExplorationFSSRadioTuningX_Increase','Tune across signal classes'],['ExplorationFSSZoomIn','Zoom into a signal'],[null,'Inspect valuable and biological worlds in Elite'],['ExplorationFSSQuit','Leave the FSS when the census is complete']]},
    srv:{title:'SRV / surface driving',context:'The SRV has its own controls. Verify the current vehicle and terrain in Elite before using a binding.',steps:[['AutoBreakBuggyButton','Brake before changing tasks'],['FocusLeftPanel_Buggy','Open the SRV left panel'],['HeadlightsBuggyButton','Toggle lights for visibility'],['SelectTarget_Buggy','Select a contact'],['BuggyPrimaryFireButton','Fire only when appropriate in Elite'],['IncreaseSystemsPower_Buggy','Move power to systems when needed']]}
  }
  let controls=null,guide='hunt',lastKey='',busy=false
  const keyNames={Key_LeftControl:'Control',Key_RightControl:'Control',Key_LeftAlt:'Option',Key_RightAlt:'Option',Key_LeftShift:'Shift',Key_RightShift:'Shift',Key_Space:'Space',Key_Enter:'Return',Key_UpArrow:'↑',Key_DownArrow:'↓',Key_LeftArrow:'←',Key_RightArrow:'→',Mouse_1:'Mouse left',Mouse_2:'Mouse right',Mouse_3:'Mouse middle'}
  const keyName=k=>keyNames[k]||k?.replace(/^Key_/,'').replace(/^Mouse_/,'Mouse ')||'Unknown'
  const chord=b=>[...(b.modifiers||[]).map(keyName),keyName(b.key)].join(' + ')
  function bindingFor(id){for(const group of controls?.categories||[]){const a=group.actions?.find(row=>row.id===id);if(a)return a.bindings?.length?a.bindings.map(chord).join(' / '):'UNBOUND'}return 'NOT FOUND'}
  function renderGuide(){const selected=guides[guide];put('guide-title',selected.title);put('guide-context',selected.context);for(const b of document.querySelectorAll('[data-guide]'))b.setAttribute('aria-selected',String(b.dataset.guide===guide));const list=$('guide-steps');list.replaceChildren();for(const [id,label] of selected.steps){const li=create('li'),name=create('strong',label),key=create('kbd',id?(controls?.installed?bindingFor(id):'PRESET UNAVAILABLE'):'VERIFY IN ELITE');li.append(name,key);list.append(li)}put('binding-state',controls?.installed?`${controls.preset} preset file read · active in-game selection is unverified.`:'Control preset unavailable. Check bindings inside Elite.')}
  const timeLeft=expires=>{const ms=Date.parse(expires)-Date.now();if(!Number.isFinite(ms))return {text:'Deadline unknown',urgent:false};if(ms<0)return {text:'Deadline passed',urgent:true};const hours=Math.floor(ms/3600000),minutes=Math.ceil((ms%3600000)/60000);return {text:hours>=24?`${Math.floor(hours/24)}d ${hours%24}h left`:hours?`${hours}h ${minutes}m left`:`${minutes}m left`,urgent:ms<3600000}}
  function render(data){
    put('system',data.system||'SYSTEM UNKNOWN');document.querySelector('.signal-bar').classList.toggle('live',!!data.loaded&&!!data.statusFresh)
    put('notice',data.loaded?(data.statusFresh?`Status exported ${data.statusAgeSeconds}s ago · journal linked`:'Status stale · tactical vitals paused'):'No active commander session · showing historical journal evidence')
    const key=JSON.stringify({...data,statusAgeSeconds:null,clockMinute:Math.floor(Date.now()/60000)});if(key===lastKey)return;lastKey=key
    const combat=data.combat||{};put('bounties',fmt(combat.recordedBounties));put('bonds',fmt(combat.recordedBonds));put('kills',fmt(combat.recordedBountyKills));put('mission-count',data.missions?.length??0)
    const target=data.target;put('target',target?.pilot||target?.ship||'No recent target');put('target-info',target?[target.ship,target.rank,target.legal,target.bounty==null?null:`${fmt(target.bounty)} cr reported bounty`].filter(Boolean).join(' · ')||'Scan detail unavailable':'A complete in-game scan is required before treating any contact as legal.')
    const complete=target?.scanStage>=3;put('target-state',target?complete?'SCAN EXPORTED':'PARTIAL SCAN':'NO FRESH SCAN');$('target-state').className='state'+(target&&complete?' live':target?' warning':'');document.querySelector('.contact').classList.toggle('active',!!target)
    put('scope-label',target?`SCAN ${Number.isFinite(target.scanStage)?Math.max(0,Math.min(3,target.scanStage)): '—'} / 03`:'NO FRESH SCAN')
    const legal=typeof target?.legal==='string'&&target.legal.trim()?target.legal.trim():'UNVERIFIED'
    for(const [id,label,observed] of [
      ['gate-lock',target?'CONTACT EXPORTED':'NO FRESH LOCK',!!target],
      ['gate-scan',complete?'FULL SCAN EXPORTED':target?'PARTIAL SCAN':'UNVERIFIED',complete],
      ['gate-legal',legal,false]
    ]){const gate=$(id);gate.querySelector('strong').textContent=label;gate.classList.toggle('observed',observed)}
    $('gate-legal').classList.toggle('reported',!!target&&legal!=='UNVERIFIED')
    $('gate-hud').querySelector('strong').textContent=data.lastAttack?'UNDER ATTACK · HUD FIRST':'CHECK ELITE HUD'
    put('shields',data.shields==null?'—':data.shields?'UP at last event':'DOWN at last event');put('hull',data.hull==null?'—':`${Math.round(data.hull*100)}% at last event`)
    const missions=$('missions');missions.replaceChildren()
    put('mission-note',data.missionSnapshotAt?`Active list checked against Elite’s startup snapshot from ${new Date(data.missionSnapshotAt).toLocaleString()}. Confirm current conditions and deadline in game.`:'Acceptance before the available journal window may be missing; confirm active missions and deadlines in Elite.')
    if(!data.missions?.length)missions.append(create('p',data.missionSnapshotAt?'No active missions in the recorded startup snapshot.':'No accepted missions in the available journal files.','empty'))
    else for(const m of [...data.missions].sort((a,b)=>(Date.parse(a.expires)||Infinity)-(Date.parse(b.expires)||Infinity))){
      const row=create('div',null,'mission'),left=create('div'),title=create('strong',m.name||'Mission'),deadline=create('time')
      const place=[m.destinationSystem,m.destinationStation,m.destinationSettlement].filter(Boolean).join(' / ')
      const objective=m.targetFaction&&m.killCount?`${m.killCount} targets · ${m.targetFaction}`:m.commodity&&m.count?`${m.count} ${m.commodity}`:null
      const meta=create('small',[place,objective,m.reward==null?null:`${fmt(m.reward)} cr expected reward`,m.redirectedAt?'Destination redirected':null].filter(Boolean).join(' · ')||'Destination and reward unavailable')
      const leftTime=m.expires?timeLeft(m.expires):{text:'Deadline unknown',urgent:false}
      deadline.textContent=leftTime.text;deadline.className=leftTime.urgent?'urgent':'';if(m.expires)deadline.dateTime=m.expires
      deadline.append(create('span',m.expires?new Date(m.expires).toLocaleString():'Check in game'))
      left.append(title,meta)
      if(m.destinationSystem){const link=create('a','Preview destination in Atlas ↗','mission-route');link.href=`/atlas.html?scout=${encodeURIComponent(m.destinationSystem)}${touch?'&surface=touch':''}`;left.append(link)}
      row.append(left,deadline);missions.append(row)
    }
    const signals=$('signals');signals.replaceChildren();if(!data.recent?.length)signals.append(create('p','No combat signals in the available records.','empty'));else for(const event of data.recent){const row=create('div',null,`event ${event.level==='danger'?'danger':''}`),dot=create('i'),msg=create('span',event.text||'Journal event'),time=create('time',event.timestamp?new Date(event.timestamp).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'—');row.append(dot,msg,time);signals.append(row)}
    put('foot',data.onFoot?'ON FOOT':data.statusFresh?'IN SHIP':'NO FRESH STATUS');$('foot').className='state'+(data.onFoot?' live':!data.statusFresh?' warning':'')
    if(data.onFoot&&data.vitals){const v=data.vitals;put('vitals',[v.health==null?'Health unknown':`Health ${Math.round(v.health*100)}%`,v.oxygen==null?'Oxygen unknown':`Oxygen ${Math.round(v.oxygen*100)}%`,v.weapon||null,v.lowHealth?'LOW HEALTH':null,v.lowOxygen?'LOW OXYGEN':null].filter(Boolean).join(' · '));for(const [id,value,low] of [['health-meter',v.health,v.lowHealth],['oxygen-meter',v.oxygen,v.lowOxygen]]){const meter=$(id);meter.hidden=value==null;meter.classList.toggle('low',!!low);if(value!=null)meter.querySelector('b').style.width=`${Math.max(0,Math.min(100,value*100))}%`}}else{put('vitals',data.statusFresh?'On-foot vitals are inactive in this vehicle state.':'Health and oxygen appear during a live on-foot session.');$('health-meter').hidden=true;$('oxygen-meter').hidden=true}
    window.dispatchEvent(new CustomEvent('elite:operations',{detail:data}))
  }
  async function fetchJSON(url){const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Unavailable');return r.json()}
  async function refresh(){if(busy||document.hidden)return;busy=true;$('refresh').disabled=true;try{render(await fetchJSON(endpoint))}catch{put('notice','Operations feed unavailable. Check the local cockpit service.')}finally{busy=false;$('refresh').disabled=false}}
  async function loadControls(){try{controls=await fetchJSON(controlsEndpoint)}catch{controls={installed:false}}renderGuide()}
  for(const button of document.querySelectorAll('[data-guide]'))button.addEventListener('click',()=>{guide=button.dataset.guide;renderGuide()})
  $('refresh').addEventListener('click',()=>{lastKey='';refresh();loadControls()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastKey='';refresh()}})
  renderGuide();loadControls();refresh();const timer=setInterval(refresh,4000);window.addEventListener('pagehide',()=>clearInterval(timer))
})()
