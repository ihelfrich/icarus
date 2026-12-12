(() => {
'use strict';
const el=id=>document.getElementById(id), canvas=el('map'), ctx=canvas.getContext('2d');
const planes={xz:[0,2,'X/Z • GALACTIC PLANE'],xy:[0,1,'X/Y • VERTICAL PROFILE'],yz:[1,2,'Y/Z • SIDE PROFILE']};
const labels={route:'FLIGHT PLAN',history:'FLIGHT RECORD',explore:'EXPLORATION SURVEY'};
const C={route:'#6eeee9',history:'#c6abff',fuel:'#acd992',survey:'#ffbe76',current:'#ffffff'};
const n=(v)=>typeof v==='number'&&Number.isFinite(v);
const pos=p=>Array.isArray(p)&&p.length===3&&p.every(n)?p:null;
const list=v=>Array.isArray(v)?v:[];
const format=v=>n(v)?Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(v):'—';
const put=(id,s)=>{if(el(id).textContent!==String(s))el(id).textContent=s};
const set=(tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;return e};
let data={}, model=[], segments={route:[],history:[]}, visible=[], mode='route', plane='xz', selected=null, w=0, h=0;
let points=[], frame=0, fitPending=true, view={cx:0,cy:0,s:1}, timed=null, layout='';
const pointers=new Map();
const visibleLayer=k=>el(k).checked;
const endpoint = new URLSearchParams(location.search).get('surface')==='touch' ? '/api/journey' : '/cockpit/journey';
if(endpoint.startsWith('/api/')){el('orbits').href='/';el('orbits').textContent='Back to Touch Deck';}
function merge(d){
 const systems=new Map(), routes=[], history=[];
 const add=(name,p,props)=>{
  if(typeof name!=='string'||!name)return null;
  const key=name.toLocaleLowerCase(); const old=systems.get(key)||{key,name,visits:0};
  const next={...old,...props,p:pos(p)||old.p||null};
  systems.set(key,next);return next;
 };
 for(const it of list(d.history)){
  const old=systems.get(String(it.system).toLocaleLowerCase());
  const a=add(it.system,it.position,{visits:(old?.visits||0)+1,arrived:it.timestamp,distance:it.distance,completed:true});
  history.push(a&&pos(it.position)?{key:a.key,p:it.position}:null);
 }
 for(const it of list(d.explorer?.systems)){const a=add(it.name,null,{survey:it});if(a&&!a.arrived)a.arrived=it.arrivedAt;}
 for(const it of list(d.route)){
  const a=add(it.system,it.position,{jump:it.jump,star:it.star,scoopable:it.scoopable,leg:it.distance});
  routes.push(a&&pos(it.position)?{key:a.key,p:it.position}:null);
 }
 const current=add(d.system,d.position,{current:true});
 if(routes.length&&current?.p)routes.unshift({key:current.key,p:current.p});
 return {model:[...systems.values()],segments:{route:routes,history}};
}
function choose(row,center=false){
 selected=row?.key??null;
 if(center&&row?.p){const [a,b]=planes[plane];view.cx=row.p[a];view.cy=row.p[b];fitPending=false;drawSoon();}
 for(const button of el('rows').children)button.setAttribute('aria-current',String(button.dataset.system===selected));
 renderDetails();
}
function renderDetails(){
 const details=el('details');const row=model.find(x=>x.key===selected);
 if(!row){details.replaceChildren(set('p','Select a system to inspect its recorded coordinates and survey details.'));return;}
 const top=set('div',row.current?'LAST KNOWN POSITION':row.jump?'PLOTTED WAYPOINT':row.survey?'SURVEY RECORD':'JOURNAL RECORD');top.className='eyebrow';
 const info=set('dl');const add=(k,v)=>{if(v!==null&&v!==undefined&&v!==''){info.append(set('dt',k),set('dd',v));}};
 add('Coordinates',row.p?.map(format).join(' / ')); add('Star class',row.star);add('Scoopable',row.scoopable===true?'Yes':row.scoopable===false?'No':null);
 add('Jump length',n(row.leg)?format(row.leg)+' ly':null);add('Recorded visits',row.visits||null);
 if(row.arrived){const t=new Date(row.arrived);if(!Number.isNaN(t.valueOf()))add('Last arrival',t.toLocaleString());}
 add('Bodies scanned',row.survey?.scanned);add('Bodies mapped',row.survey?.mapped);add('Confirmed at sale',row.survey?.confirmed);
 const children=[top,set('h3',row.name),info];
 const highlights=list(row.survey?.highlights);
 if(highlights.length){const highlight=highlights.slice(0,5).map(x=>x.name+(x.terraformable?' (terraformable)':'')).join(' • ');children.push(set('p',highlight));}
 if(!row.p)children.push(set('p','No coordinates recorded for this system in the available data.'));
 details.replaceChildren(...children);
}
function filterRows(){
 let sorted=model.filter(x=>mode==='route'?(x.current||n(x.jump)):mode==='history'?x.completed:!!x.survey);
 const query=el('search').value.trim().toLocaleLowerCase();if(query)sorted=sorted.filter(x=>x.key.includes(query));
 sorted.sort((a,b)=>mode==='route'?(a.current?-1:b.current?1:(a.jump??Infinity)-(b.jump??Infinity)):String(b.arrived??'').localeCompare(String(a.arrived??'')));
 return sorted;
}
function renderList(){
 const rows=filterRows();
 put('listSummary',rows.length?String(rows.length)+' systems'+(rows.length>200?' • showing first 200':''):'No systems in this view');
 const styleKey=JSON.stringify(rows.slice(0,200).map(r=>[r.key,r.current,r.jump,r.scoopable,r.survey?.scanned,r.visits,r.distance,r.leg]));
 if(el('rows').dataset.key!==styleKey){
  const out=document.createDocumentFragment();
  for(const row of rows.slice(0,200)){
   const b=set('button');b.type='button';b.dataset.system=row.key;
   const extra=mode==='route'?(row.current?'Last known position':'Jump '+row.jump+(n(row.leg)?' · '+format(row.leg)+' ly':'')+(row.scoopable?' · Scoopable':'')):mode==='history'?row.visits+' journal visit'+(row.visits===1?'':'s')+(n(row.distance)?' · '+format(row.distance)+' ly last leg':''):(row.survey?.scanned??0)+' scanned · '+(row.survey?.mapped??0)+' mapped';
   const meta=set('span',extra);meta.className='metric';b.append(set('strong',row.name),meta);b.setAttribute('aria-current',String(row.key===selected));b.addEventListener('click',()=>choose(model.find(x=>x.key===b.dataset.system),true));out.append(b);
  }
  el('rows').dataset.key=styleKey;el('rows').replaceChildren(out);
 }
 renderDetails();
}
function fit(){
 const pts=visible.filter(x=>x.p&&(mode==='route'?(x.current||n(x.jump)):mode==='history'?(x.current||x.completed):!!x.survey));
 const pool=(pts.length?pts:visible.filter(x=>x.p));
 if(!pool.length){view={cx:0,cy:0,s:1};return;}
 const [a,b]=planes[plane],xs=pool.map(x=>x.p[a]),ys=pool.map(x=>x.p[b]);
 const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 view={cx:(maxX+minX)/2,cy:(maxY+minY)/2,s:Math.min(Math.max(1,w-138)/Math.max(2,maxX-minX),Math.max(1,h-135)/Math.max(2,maxY-minY),40)};
}
function zoomAt(mult,x=w/2,y=h/2){
 const s=Math.min(240,Math.max(.001,view.s*mult)),scale=1/view.s-1/s;
 view.cx+=(x-w/2)*scale;view.cy-=(y-h/2)*scale;view.s=s;fitPending=false;drawSoon();
}
function screen(p){
 const [a,b]=planes[plane];return [w/2+(p[a]-view.cx)*view.s,h/2-(p[b]-view.cy)*view.s];
}
function drawSoon(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
function vecPath(arr,color,dash){
 ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=dash.length?1.2:1.75;ctx.beginPath();let started=false;
 for(const row of arr){if(!row){started=false;continue;}const [x,y]=screen(row.p);if(started)ctx.lineTo(x,y);else{ctx.moveTo(x,y);started=true;}}
 ctx.stroke();ctx.setLineDash([]);
}
function filterVisible(){
 const routing=visibleLayer('layerRoute'), past=visibleLayer('layerHistory'), survey=visibleLayer('layerSurvey');
 visible=model.filter(r=>r.current||(routing&&n(r.jump))||(past&&r.completed)||(survey&&r.survey));
}
function draw(){
 if(!w||!h||!ctx)return;
 filterVisible();
 if(fitPending){fit();fitPending=false;}
 const d=canvas.width/w;ctx.setTransform(d,0,0,canvas.height/h,0,0);
 ctx.fillStyle='#071220';ctx.fillRect(0,0,w,h);
 const haze=ctx.createRadialGradient(w*.38,h*.48,10,w*.38,h*.48,Math.max(w,h)*.77);haze.addColorStop(0,'#18304b');haze.addColorStop(.55,'#0d1c32');haze.addColorStop(1,'#071220');ctx.fillStyle=haze;ctx.fillRect(0,0,w,h);
 const p=10**Math.floor(Math.log10(84/view.s)),step=[1,2,5,10].map(x=>x*p).find(x=>x*view.s>=66);
 const spacing=step*view.s, ox=w/2-view.cx*view.s, oy=h/2+view.cy*view.s;
 const offset=(a,b)=>((a%b)+b)%b;
 ctx.beginPath();
 for(let x=offset(ox,spacing);x<w;x+=spacing){ctx.moveTo(x,0);ctx.lineTo(x,h);}
 for(let y=offset(oy,spacing);y<h;y+=spacing){ctx.moveTo(0,y);ctx.lineTo(w,y);}
 ctx.strokeStyle='#2b435b80';ctx.lineWidth=1;ctx.stroke();
 ctx.strokeStyle='#93b6d138';ctx.beginPath();ctx.moveTo(ox,0);ctx.lineTo(ox,h);ctx.moveTo(0,oy);ctx.lineTo(w,oy);ctx.stroke();
 if(visibleLayer('layerHistory'))vecPath(segments.history,'#b69be49a',[2,6]);
 if(visibleLayer('layerRoute'))vecPath(segments.route,'#57dedc',[]);
 const byPriority=x=>x.current?5:x.key===selected?4:n(x.jump)?3:x.survey?2:1;
 points=visible.filter(row=>row.p).map(row=>{const [x,y]=screen(row.p);return {row,x,y};}).filter(o=>o.x>=-10&&o.y>=-10&&o.x<=w+10&&o.y<=h+10);
 points.sort((a,b)=>byPriority(a.row)-byPriority(b.row));
 for(const o of points){
  const {row,x,y}=o;const radi=row.current?6:row.key===selected?5:n(row.jump)?4:3;
  const color=row.current?C.current:visibleLayer('layerFuel')&&row.scoopable===true?C.fuel:row.survey?.candidates>0&&visibleLayer('layerSurvey')?C.survey:n(row.jump)?C.route:C.history;
  if(row.key===selected||row.current){ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke();}
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,radi,0,Math.PI*2);ctx.fill();
 }
 if(visibleLayer('layerLabels')){
  const boxes=[];ctx.font='11px system-ui,sans-serif';ctx.lineWidth=3;ctx.strokeStyle='#071220';ctx.fillStyle='#e8f5ff';
  const order=[...points].reverse();
  for(const {row,x,y} of order){const tw=ctx.measureText(row.name).width,left=x+10,top=y-13;
   if(left+tw>w-3||top<2||boxes.some(b=>left<b.r&&left+tw>b.l&&top<b.b&&top+15>b.t))continue;
   boxes.push({l:left,r:left+tw,t:top,b:top+15});ctx.strokeText(row.name,left,y-3);ctx.fillText(row.name,left,y-3);
  }
 }
 el('empty').hidden=visible.some(x=>x.p);
 put('scale',visible.some(x=>x.p)?format(step)+' LY / GRID  •  '+format(view.s)+' PX/LY':'');
}
function update(d){
 data=d;
 const built=merge(data), newLayout=JSON.stringify([built.model.map(x=>[x.key,x.p,x.current]),built.segments.route.map(x=>x?.key)]);
 if(!layout||(!visible.some(x=>x.p)&&newLayout!==layout))fitPending=true;
 layout=newLayout;model=built.model;segments=built.segments;filterVisible();
 if(!model.some(x=>x.key===selected))selected=model.find(x=>x.current)?.key??null;
 put('system',d.system||'—');put('destination',d.destination||'—');put('jumps',format(d.remainingJumps));put('distance',n(d.remainingDistance)?format(d.remainingDistance)+' ly':'—');
 renderList();drawSoon();
}
async function poll(){
 try {
  const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(4500)});
  if(!r.ok)throw Error('Unavailable');
  const d=await r.json();if(!d||Array.isArray(d)||typeof d!=='object'||d.error)throw Error('Invalid telemetry');
  update(d);
  put('status',d.loaded?'Journal online':'No active session');
  document.querySelector('.signal').classList.toggle('live',Boolean(d.loaded));
 }catch {put('status',layout?'Feed unavailable · last data':'Journal unavailable');document.querySelector('.signal').classList.remove('live');}
 finally {timed=setTimeout(poll,5000);}
}
const canvasPos=e=>{const b=canvas.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};};
let moved=false;
canvas.addEventListener('pointerdown',e=>{if(e.button>0)return;canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,canvasPos(e));if(pointers.size===1)moved=false;else moved=true;canvas.classList.add('grab');});
canvas.addEventListener('pointermove',e=>{
 const before=pointers.get(e.pointerId);if(!before)return;
 const next=canvasPos(e),dx=next.x-before.x,dy=next.y-before.y;
 if(Math.abs(dx)+Math.abs(dy)>.5)moved=true;
 const other=[...pointers.entries()].find(([key])=>key!==e.pointerId)?.[1];
 if(other){
  const oldDistance=Math.hypot(before.x-other.x,before.y-other.y),newDistance=Math.hypot(next.x-other.x,next.y-other.y);
  if(oldDistance>2)zoomAt(newDistance/oldDistance,(other.x+before.x)/2,(other.y+before.y)/2);
  view.cx-=dx/2/view.s;view.cy+=dy/2/view.s;
 }else{view.cx-=dx/view.s;view.cy+=dy/view.s;}
 pointers.set(e.pointerId,next);fitPending=false;drawSoon();
});
function finish(e){
 if(!pointers.has(e.pointerId))return;
 if(e.type==='pointerup'&&!moved&&pointers.size===1){
  const {x,y}=canvasPos(e);const hit=[...points].reverse().map(p=>[p,Math.hypot(p.x-x,p.y-y)]).filter(a=>a[1]<=20).sort((a,b)=>a[1]-b[1])[0]?.[0];
  if(hit)choose(hit.row);
 }
 pointers.delete(e.pointerId);if(!pointers.size)canvas.classList.remove('grab');drawSoon();
}
canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);canvas.addEventListener('lostpointercapture',finish);
canvas.addEventListener('wheel',e=>{e.preventDefault();const {x,y}=canvasPos(e);zoomAt(Math.exp(Math.max(-1,Math.min(1,-e.deltaY*.002))),x,y);},{passive:false});
for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{
 mode=b.dataset.mode;for(const t of document.querySelectorAll('[data-mode]'))t.setAttribute('aria-pressed',String(t===b));
 const rows=filterRows();if(!rows.some(x=>x.key===selected))selected=rows[0]?.key??null;
 el('rows').dataset.key='';put('modeLabel',labels[mode]);renderList();fitPending=true;drawSoon();
});
for(const b of document.querySelectorAll('[data-plane]'))b.addEventListener('click',()=>{
 plane=b.dataset.plane;for(const t of document.querySelectorAll('[data-plane]'))t.setAttribute('aria-pressed',String(t===b));
 put('axes',planes[plane][2]);fitPending=true;drawSoon();
});
for(const id of ['layerRoute','layerHistory','layerFuel','layerSurvey','layerLabels'])el(id).addEventListener('change',drawSoon);
el('search').addEventListener('input',renderList);el('fit').addEventListener('click',()=>{fitPending=true;drawSoon();});
el('zoomIn').addEventListener('click',()=>zoomAt(1.35));el('zoomOut').addEventListener('click',()=>zoomAt(1/1.35));
new ResizeObserver(()=>{
 const b=canvas.getBoundingClientRect();if(!b.width||!b.height)return;
 if(!w)fitPending=true;
 w=b.width;h=b.height;const d=Math.min(window.devicePixelRatio||1,2);
 canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);drawSoon();
}).observe(canvas);
window.addEventListener('pagehide',()=>clearTimeout(timed));
window.addEventListener('pageshow',event=>{if(event.persisted)poll();});
poll();
})();
