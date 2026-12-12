(() => {
  'use strict'
  const $=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg'
  const touch=new URLSearchParams(location.search).get('surface')==='touch'
  const endpoint=touch?'/api/explorer':'/cockpit/explorer'
  if(touch)$('back').href='/atlas.html?surface=touch'
  const fmt=x=>typeof x==='number'&&Number.isFinite(x)?new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(x):'—'
  const add=(tag,attrs={},text)=>{const x=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))x.setAttribute(k,String(v));if(text!==undefined)x.textContent=text;return x}
  const label=(parent,x,y,value,size=11,color='#b4cbd6')=>parent.append(add('text',{x,y,fill:color,'font-size':size,'font-family':'ui-monospace,monospace','text-anchor':'middle'},value))
  let data=null,selected=null,loading=false
  const key=b=>String(b.id??b.name)
  const isPriority=b=>b.terraformable||/earth.like|water world|ammonia world/i.test(b.class||'')
  const signalCount=b=>data?.signals?.find(x=>x.name===b.name)?.bio||0
  function color(b){if(b.isStar)return '#ffe0a0';if(signalCount(b))return '#ffb879';if(isPriority(b))return '#dac2ff';return b.landable?'#7bdde5':'#8db4cf'}
  function detail(){const box=$('body-detail');box.replaceChildren();const b=data?.bodies?.find(x=>key(x)===selected)
    if(!b){box.textContent='Choose a recorded body to inspect its measurements and scan status.';return}
    const title=document.createElement('h3');title.textContent=b.name;box.append(title)
    const sub=document.createElement('p');sub.textContent=[b.class||'Class unreported',b.terraformable?'Terraformable':null,b.landable?'Landable':null].filter(Boolean).join(' · ');box.append(sub)
    const rows=[['Mapped',b.mapped?'Recorded':'Not recorded'],['Discovery at scan',b.wasDiscovered===false?'Unclaimed candidate':b.wasDiscovered===true?'Previously discovered':'Unknown'],['Distance from arrival',b.distanceLs==null?null:`${fmt(b.distanceLs)} ls`],['Orbit radius',b.orbitalRadiusM==null?null:`${fmt(b.orbitalRadiusM/149597870700)} AU`],['Orbital period',b.orbitalPeriodS==null?null:`${fmt(b.orbitalPeriodS/86400)} days`],['Surface gravity',b.gravity==null?null:`${fmt(b.gravity/9.80665)} g`],['Temperature',b.temperature==null?null:`${fmt(b.temperature)} K`],['Atmosphere',b.atmosphere],['Biological signals',signalCount(b)||null]]
    const dl=document.createElement('dl');for(const [name,value]of rows){if(value==null)continue;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=String(value);dl.append(dt,dd)}box.append(dl)
    const organics=(data.organics||[]).filter(o=>o.bodyId===b.id);if(organics.length){const p=document.createElement('p');p.textContent='Organic samples: '+organics.map(o=>`${o.species} (${o.stage||'stage unknown'})`).join(' · ');box.append(p)}
  }
  function select(b){selected=key(b);for(const node of $('body-list').children)node.setAttribute('aria-current',String(node.dataset.key===selected));detail();draw()}
  function list(){const box=$('body-list');box.replaceChildren();const q=$('filter').value.trim().toLowerCase(),bodies=(data?.bodies||[]).filter(b=>!q||`${b.name} ${b.class||''}`.toLowerCase().includes(q))
    if(!bodies.length){box.textContent=q?'No matching body in recorded scans.':'No body scans recorded in this system.';detail();return}
    for(const b of bodies){const button=document.createElement('button');button.type='button';button.dataset.key=key(b);button.setAttribute('aria-current',String(key(b)===selected));const name=document.createElement('strong'),meta=document.createElement('small');name.textContent=b.name;meta.textContent=[b.class||'Class unknown',b.mapped?'Mapped':null,signalCount(b)?`${signalCount(b)} bio`:null].filter(Boolean).join(' · ');button.append(name,meta);button.addEventListener('click',()=>select(b));box.append(button)}
    detail()
  }
  function draw(){const g=$('drawing');g.replaceChildren();const bodies=data?.bodies||[];$('empty').hidden=bodies.length>0
    for(let r=60;r<=260;r+=50)g.append(add('circle',{cx:450,cy:280,r,fill:'none',stroke:'#52758b22','stroke-width':1}))
    g.append(add('line',{x1:450,y1:15,x2:450,y2:545,stroke:'#52758b20'}),add('line',{x1:160,y1:280,x2:740,y2:280,stroke:'#52758b20'}))
    if(!bodies.length){label(g,450,46,'AWAITING FSS / BODY SCANS',12,'#8cb9c7');return}
    const stars=bodies.filter(b=>b.isStar),worlds=bodies.filter(b=>!b.isStar),primary=stars.find(b=>b.id===0)||stars[0]
    g.append(add('circle',{cx:450,cy:280,r:25,fill:'url(#core)',opacity:primary?1:.25}))
    label(g,450,326,primary?.name||'PRIMARY STAR UNSCANNED',11,primary?'#f5dca9':'#84aabd')
    if(primary){const hit=add('circle',{cx:450,cy:280,r:30,fill:'transparent',class:'mark',tabindex:0,role:'button','aria-label':primary.name});hit.addEventListener('click',()=>select(primary));hit.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(primary)}});g.append(hit)}
    const byId=new Map(bodies.filter(b=>b.id!=null).map(b=>[b.id,b]))
    const main=worlds.filter(b=>!byId.has(b.parentId)||byId.get(b.parentId)?.isStar).sort((a,b)=>(a.orbitalRadiusM??Infinity)-(b.orbitalRadiusM??Infinity)||(a.id??Infinity)-(b.id??Infinity)).slice(0,20)
    const locations=new Map()
    main.forEach((b,i)=>{const r=48+i*10.3,angle=-Math.PI/2+i*2.399963;g.append(add('circle',{cx:450,cy:280,r,fill:'none',stroke:key(b)===selected?'#d9f4ff88':'#6fa1b332','stroke-width':key(b)===selected?1.8:1}));const x=450+Math.cos(angle)*r,y=280+Math.sin(angle)*r;locations.set(b.id,[x,y]);mark(g,b,x,y,i)})
    let moonCount=0;for(const b of worlds){if(locations.has(b.id)||!locations.has(b.parentId)||moonCount>=30)continue;const [px,py]=locations.get(b.parentId),angle=(b.id??moonCount)*2.399963,x=px+Math.cos(angle)*17,y=py+Math.sin(angle)*17;g.append(add('circle',{cx:px,cy:py,r:17,fill:'none',stroke:'#668fa638','stroke-width':1}));mark(g,b,x,y,moonCount+21);moonCount++}
    if(bodies.length>main.length+stars.length+moonCount)label(g,450,525,`${bodies.length-main.length-stars.length-moonCount} MORE RECORDED BODIES IN THE REGISTER`,10,'#8aafbd')
  }
  function mark(g,b,x,y,i){const c=color(b),active=key(b)===selected,r=b.isStar?8:isPriority(b)?7:5
    if(active||isPriority(b))g.append(add('circle',{cx:x,cy:y,r:r+7,fill:'none',stroke:c,opacity:active?.9:.4,'stroke-width':active?2:1}))
    g.append(add('circle',{cx:x,cy:y,r,fill:c,opacity:.94}))
    const hit=add('circle',{cx:x,cy:y,r:16,fill:'transparent',class:'mark',tabindex:0,role:'button','aria-label':`${b.name}, ${b.class||'class unknown'}`});hit.addEventListener('click',()=>select(b));hit.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(b)}});g.append(hit)
    if(active||i<5||isPriority(b))label(g,x,y-16,b.name.split(' ').slice(-2).join(' '),10,'#c9e1eb')
  }
  function render(d){data=d.currentSurvey;$('system-name').textContent=d.current||'No current system';$('notice').textContent=`Local journal · ${d.coverage?.journals??'?'} of ${d.coverage?.totalJournals??'?'} files · ${data?.lastSurveyAt?'last survey '+new Date(data.lastSurveyAt).toLocaleString():'no survey event recorded'}`
    $('fss').textContent=data?.allBodiesFound?'Complete':data?.fssProgress==null?'—':`${Math.round(data.fssProgress*100)}%`;$('scanned').textContent=fmt(data?.scanned);$('mapped').textContent=fmt(data?.mapped);$('bio').textContent=fmt(data?.biologicalSignals)
    if(!data?.bodies?.some(b=>key(b)===selected))selected=data?.bodies?.[0]?key(data.bodies[0]):null
    list();draw()
  }
  async function refresh(){if(loading)return;loading=true;try{const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Explorer unavailable');render(await r.json())}catch{$('notice').textContent='System telemetry unavailable. Previously shown data may be stale.'}finally{loading=false}}
  $('filter').addEventListener('input',list);$('refresh').addEventListener('click',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});refresh();setInterval(()=>{if(!document.hidden)refresh()},10000)
})()
