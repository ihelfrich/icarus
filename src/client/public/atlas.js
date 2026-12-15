(() => {
'use strict';
const el=id=>document.getElementById(id), canvas=el('map'), ctx=canvas.getContext('2d');
const planes={'3d':[-1,-1,'3D • DRAG TO ROTATE'],xz:[0,2,'X/Z • GALACTIC PLANE'],xy:[0,1,'X/Y • VERTICAL PROFILE'],yz:[1,2,'Y/Z • SIDE PROFILE']};
const labels={route:'NAVIGATION SYSTEMS',history:'FLIGHT RECORD',explore:'EXPLORATION SURVEY',nearby:'COMMUNITY NEIGHBORHOOD'};
const C={route:'#6eeee9',history:'#c6abff',fuel:'#acd992',survey:'#ffbe76',current:'#ffffff',community:'#ffdf8d',nearby:'#88b6e4',marketBuy:'#8af0b3',marketSell:'#ffa9a1'};
const n=(v)=>typeof v==='number'&&Number.isFinite(v);
const pos=p=>Array.isArray(p)&&p.length===3&&p.every(n)?p:null;
const list=v=>Array.isArray(v)?v:[];
const format=v=>n(v)?Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(v):'—';
const reportAge=iso=>{const t=Date.parse(iso||'');return Number.isFinite(t)?Math.max(0,Math.floor((Date.now()-t)/3600000))+' h old':'age unknown';};
const put=(id,s)=>{if(el(id).textContent!==String(s))el(id).textContent=s};
const set=(tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;return e};
let data={}, model=[], segments={route:[],history:[]}, visible=[], mode='route', userMode=false, plane='3d', selected=null, w=0, h=0, lastDataKey='';
let scout=null,ports=[],selectedPort=null,portBusy=false,scoutBusy=false,portOrigin='',portOriginCurrent=false,portOriginObservedAt=null;
let marketOffers=[],marketQuery=null,selectedMarket=null,marketBusy=false;
let corridors=[],selectedCorridor=null,corridorBusy=false;
let nearby=[],nearbyOrigin='',nearbyBusy=false,nearbyReport=null,manualOrigin=null,automaticNearbyKey='';
let quickAction='journey';
let points=[], frame=0, fitPending=true, view={cx:0,cy:0,s:1,center3:[0,0,0],yaw:.55,pitch:.31,depth:100}, timed=null, layout='';
const pointers=new Map();
let galaxy=null,flight=null;
const smooth=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t)};
// Camera bands by scale (px per ly): local keeps today's perspective; regional and galaxy views are orthographic.
// Bands are measured from the last fitted scale, so a long fitted route still renders exactly as before.
function bandWeights(){const ref=Math.min(1,view.fitS||1),ls=Math.log10(view.s),local=smooth(Math.log10(.35*ref),Math.log10(ref),ls),galaxyBand=(1-smooth(Math.log10(.01),Math.log10(.04),ls))*(1-local);return {local,regional:Math.max(0,1-local-galaxyBand),galaxy:galaxyBand};}
const visibleLayer=k=>el(k).checked;
const endpoint = new URLSearchParams(location.search).get('surface')==='touch' ? '/api/journey' : '/cockpit/journey';
if(endpoint.startsWith('/api/')){el('orbits').href='/system-atlas.html?surface=touch';}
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
 for(const port of ports){
  const a=add(port.system,port.coordinates,{});
  if(a){a.ports=[...(a.ports||[]),port];systems.set(a.key,a);}
 }
 for(const offer of marketOffers){
  const a=add(offer.system,offer.coordinates,{});
  if(a){a.markets=[...(a.markets||[]),offer];systems.set(a.key,a);}
 }
 for(const report of nearby){
  const a=add(report.name,report.position,{communityNearby:true,nearbyDistance:report.distance,nearbyStar:report.star});
  if(a&&a.scoopable==null)a.scoopable=report.scoopable;
 }
 if(manualOrigin)add(manualOrigin.name,manualOrigin.position,{manualOrigin:true});
 const current=add(d.system,d.position,{current:true});
 if(scout?.coordinates){const a=add(scout.name,null,{community:true,communitySource:scout.source,communityStar:scout.primaryStar?.type||null});if(a&&!a.p)a.p=pos(scout.coordinates);}
 if(routes.length&&current?.p)routes.unshift({key:current.key,p:current.p});
 return {model:[...systems.values()],segments:{route:routes,history}};
}
function choose(row,center=false){
 selected=row?.key??null;
 put('readout-action-status','');
 if(center&&row?.p){
  if(plane==='3d'){const [x,y]=project3(row.p);view.cx=x;view.cy=y;}
  else{const [a,b]=planes[plane];view.cx=row.p[a];view.cy=row.p[b];}
  fitPending=false;drawSoon();
 }
 for(const button of el('rows').children)button.setAttribute('aria-current',String(button.dataset.system===selected));
 renderDetails();
 renderReadout();drawSoon();
}
function renderReadout(){
 const row=model.find(x=>x.key===selected),browsing=mode==='nearby'&&manualOrigin,origin=browsing?manualOrigin.position:pos(data.position),range=browsing?null:data.routeProfile?.maxJumpRange;
 el('readout-copy').disabled=!row;
 el('readout-ship').disabled=!model.some(x=>x.current&&x.p);
 if(!row){put('readout-kicker','NO SELECTION');put('readout-system','Select a recorded star');put('readout-distance','—');put('readout-range','—');put('readout-note','Select a point or use the system list.');return;}
 put('readout-system',row.name);
 if(browsing&&row.manualOrigin){put('readout-kicker','BROWSE ORIGIN · EDSM');put('readout-distance','ORIGIN');put('readout-range','COMMUNITY POSITION');put('readout-note','A researched sector, not your ship position.');return;}
 if(row.current){put('readout-kicker',data.loaded?'CURRENT POSITION':'LAST RECORDED POSITION');put('readout-distance','ORIGIN');put('readout-range',n(range)?`${format(range)} ly max recorded`:'RANGE UNKNOWN');put('readout-note',data.loaded?'Journal position · check ship fuel before travel':'Journal position · Elite is offline');return;}
 put('readout-kicker',row.community?'COMMUNITY DESTINATION':row.markets?.length?'MARKET REPORT SYSTEM':row.ports?.length?'REPORTED PORT SYSTEM':row.jump?'PLOTTED WAYPOINT':row.survey?'SURVEYED SYSTEM':row.communityNearby?nearbyReport?.sampled?'SAMPLED NEARBY SYSTEM':'COMMUNITY NEARBY REPORT':'JOURNAL ARRIVAL');
 if(!origin||!row.p){put('readout-distance','DISTANCE UNKNOWN');put('readout-range','—');put('readout-note','Both systems need recorded coordinates.');return;}
 const distance=Math.hypot(...row.p.map((v,i)=>v-origin[i]));
 put('readout-distance',`${format(distance)} ly direct`);
 put('readout-range',n(range)?`${format(range)} ly max recorded`:'RANGE UNKNOWN');
 put('readout-note',browsing?'Direct distance from the EDSM browse origin; your ship position and route are separate.':row.communityNearby?`Coordinates from ${nearbyReport?.source||'community reports'}; discovery status and route unverified in Elite.`:n(range)?distance<=range?'Within recorded range by distance; verify fuel, mass and route in Elite.':'Beyond recorded direct jump range; plot a route in Elite.':'Distance is geometric; plot and verify the route in Elite.');
}
function renderDetails(){
 const details=el('details');const row=model.find(x=>x.key===selected);
 if(!row){details.replaceChildren(set('p','Select a system to inspect its recorded coordinates and survey details.'));return;}
 const top=set('div',mode==='nearby'&&row.manualOrigin?'BROWSE ORIGIN · EDSM':row.current?'LAST KNOWN POSITION':row.jump?'PLOTTED WAYPOINT':row.community?'DESTINATION PREVIEW':row.markets?.length?'MARKET REPORT':row.ports?.length?'PORT REPORT':row.survey?'SURVEY RECORD':row.communityNearby?nearbyReport?.sampled?'SAMPLED NEARBY SYSTEM':'COMMUNITY NEARBY REPORT':'JOURNAL RECORD');top.className='eyebrow';
 const info=set('dl');const add=(k,v)=>{if(v!==null&&v!==undefined&&v!==''){info.append(set('dt',k),set('dd',v));}};
 add('Coordinates',row.p?.map(format).join(' / ')); add('Star class',row.star);add('Scoopable',row.scoopable===true?'Yes':row.scoopable===false?'No':null);
 add('Jump length',n(row.leg)?format(row.leg)+' ly':null);add('Recorded visits',row.visits||null);
 if(row.arrived){const t=new Date(row.arrived);if(!Number.isNaN(t.valueOf()))add('Last arrival',t.toLocaleString());}
 add('Bodies scanned',row.survey?.scanned);add('Bodies mapped',row.survey?.mapped);add('Confirmed at sale',row.survey?.confirmed);
 if(row.manualOrigin&&mode==='nearby')add('Browse origin','EDSM-reported coordinates; not your ship position');
 if(row.communityNearby){add('Nearby report',`${format(row.nearbyDistance)} ly from ${nearbyReport?.originName||'last position'}`);add('Community star class',row.nearbyStar);add('Community source',nearbyReport?.source||'Community sample');}
 if(row.community){add('Community preview',`${row.communitySource||'Community'} reported coordinates; no route plotted`);add('Community star class',row.communityStar);if(pos(data.position)&&row.p)add('Straight-line distance',format(Math.hypot(...row.p.map((v,i)=>v-data.position[i])))+' ly');}
 if(row.ports?.length){add('Reported ports',row.ports.length);add('Port stations',row.ports.slice(0,3).map(p=>p.station).join(' · '));add('Port source','Ardent community station reports');}
 if(selectedPort&&row.name===selectedPort.system){add('Selected port',selectedPort.station);add('Port type',selectedPort.type);add('Port arrival distance',n(selectedPort.arrivalLs)?format(selectedPort.arrivalLs)+' ls':null);add('Reported pad size',['','Small','Medium','Large'][selectedPort.pad]||null);if(selectedPort.updatedAt)add('Community report',new Date(selectedPort.updatedAt).toLocaleDateString());}
 if(row.markets?.length){const offer=selectedMarket?.system===row.name?selectedMarket:row.markets[0];add('Market orders',row.markets.length);add(offer.side==='imports'?'Station buying':'Station selling',offer.station);add('Reported price',`${format(offer.price)} cr/t`);add(offer.side==='imports'?'Reported demand':'Reported stock',`${format(offer.volume)} t`);add('Station arrival',n(offer.arrivalLs)?format(offer.arrivalLs)+' ls':null);add('Report age',reportAge(offer.updatedAt));add('Commodity',marketQuery?.commodity);add('Market source','Ardent / EDDN player reports');}
 const children=[top,set('h3',row.name),info];
 if(row.communityNearby){const copy=set('button','Copy system for Elite ↗');copy.type='button';copy.className='nearby-copy';copy.addEventListener('click',async()=>{const ok=await copySystemName(row.name);put('nearby-status',ok?`Copied ${row.name}. Paste it into Elite’s Galaxy Map and plot the route there.`:`Copy unavailable. Enter ${row.name} in Elite’s Galaxy Map.`)});children.push(copy);}
 if(row.name&&!row.current){const view=set('a','View stars & planets ↗');view.href=`/system-atlas.html?system=${encodeURIComponent(row.name)}${endpoint.startsWith('/api/')?'&surface=touch':''}`;view.className='nearby-copy';children.push(view);}
 const highlights=list(row.survey?.highlights);
 if(highlights.length){const highlight=highlights.slice(0,5).map(x=>x.name+(x.terraformable?' (terraformable)':'')).join(' • ');children.push(set('p',highlight));}
 if(!row.p)children.push(set('p','No coordinates recorded for this system in the available data.'));
 details.replaceChildren(...children);
}
function filterRows(){
 let sorted=model.filter(x=>mode==='route'?(x.current||n(x.jump)||x.community||visibleLayer('layerPorts')&&x.ports?.length||visibleLayer('layerMarket')&&x.markets?.length):mode==='history'?x.completed:mode==='nearby'?(x.communityNearby||manualOrigin&&x.manualOrigin):!!x.survey);
 const query=el('search').value.trim().toLocaleLowerCase();if(query)sorted=sorted.filter(x=>x.key.includes(query));
 sorted.sort((a,b)=>mode==='route'?(a.current?-1:b.current?1:(a.jump??Infinity)-(b.jump??Infinity)):mode==='nearby'?(a.manualOrigin?-1:b.manualOrigin?1:(a.nearbyDistance??Infinity)-(b.nearbyDistance??Infinity)):String(b.arrived??'').localeCompare(String(a.arrived??'')));
 return sorted;
}
function renderList(){
 const rows=filterRows();
 put('listSummary',rows.length?String(rows.length)+' systems'+(rows.length>200?' • showing first 200':''):mode==='nearby'?'Open Map nearby stars and load community reports.':'No systems in this view');
 const styleKey=JSON.stringify([mode,marketQuery?.commodity,marketQuery?.side,rows.slice(0,200).map(r=>[r.key,r.current,r.manualOrigin,r.jump,r.community,r.communityNearby,r.nearbyDistance,r.scoopable,r.survey?.scanned,r.visits,r.distance,r.leg,r.ports?.length,r.markets?.length,r.markets?.[0]?.price])]);
 if(el('rows').dataset.key!==styleKey){
  const out=document.createDocumentFragment();
  for(const row of rows.slice(0,200)){
   const b=set('button');b.type='button';b.dataset.system=row.key;
   const extra=mode==='route'?(row.current?'Last known position':n(row.jump)?'Jump '+row.jump+(n(row.leg)?' · '+format(row.leg)+' ly':'')+(row.scoopable?' · Scoopable':''):row.markets?.length?row.markets.length+' market report'+(row.markets.length===1?'':'s')+' · '+format(row.markets[0].price)+' cr/t':row.ports?.length?row.ports.length+' reported port'+(row.ports.length===1?'':'s'):'Community destination preview'):mode==='history'?row.visits+' journal visit'+(row.visits===1?'':'s')+(n(row.distance)?' · '+format(row.distance)+' ly last leg':''):mode==='nearby'?row.manualOrigin?'EDSM browse origin · not ship position':`${format(row.nearbyDistance)} ly · ${row.current?'journal position':row.nearbyStar||'sampled position'}${row.scoopable?' · scoopable reported':''}`:(row.survey?.scanned??0)+' scanned · '+(row.survey?.mapped??0)+' mapped';
   const meta=set('span',extra);meta.className='metric';b.append(set('strong',row.name),meta);b.setAttribute('aria-current',String(row.key===selected));b.addEventListener('click',()=>choose(model.find(x=>x.key===b.dataset.system),true));out.append(b);
  }
  el('rows').dataset.key=styleKey;el('rows').replaceChildren(out);
 }
 renderDetails();
}
function fit(){
 const pts=visible.filter(x=>x.p&&(mode==='route'?(x.current||n(x.jump)||x.community||x.ports?.length||x.markets?.length):mode==='history'?(x.current||x.completed||x.ports?.length||x.markets?.length):mode==='nearby'?(manualOrigin?x.manualOrigin||x.communityNearby:x.current||x.communityNearby):!!x.survey||x.ports?.length||x.markets?.length));
 const pool=(pts.length?pts:visible.filter(x=>x.p));
 if(!pool.length){view.cx=0;view.cy=0;view.s=1;view.center3=[0,0,0];return;}
 if(plane==='3d'){
  view.center3=[0,1,2].map(i=>(Math.min(...pool.map(x=>x.p[i]))+Math.max(...pool.map(x=>x.p[i])))/2);
  const rotated=pool.map(x=>project3(x.p));const xs=rotated.map(x=>x[0]),ys=rotated.map(x=>x[1]);
  view.cx=(Math.min(...xs)+Math.max(...xs))/2;view.cy=(Math.min(...ys)+Math.max(...ys))/2;
  view.depth=Math.max(80,Math.hypot(...[0,1,2].map(i=>Math.max(...pool.map(x=>x.p[i]))-Math.min(...pool.map(x=>x.p[i]))))*2);
  view.s=Math.min(Math.max(1,w-138)/Math.max(2,Math.max(...xs)-Math.min(...xs)),Math.max(1,h-135)/Math.max(2,Math.max(...ys)-Math.min(...ys)),40);return;
 }
 const [a,b]=planes[plane],xs=pool.map(x=>x.p[a]),ys=pool.map(x=>x.p[b]);
 const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 view.cx=(maxX+minX)/2;view.cy=(maxY+minY)/2;view.s=Math.min(Math.max(1,w-138)/Math.max(2,maxX-minX),Math.max(1,h-135)/Math.max(2,maxY-minY),40);
}
function zoomAt(mult,x=w/2,y=h/2){
 const s=Math.min(240,Math.max(.001,view.s*mult)),scale=1/view.s-1/s;
 view.cx+=(x-w/2)*scale;view.cy-=(y-h/2)*scale;view.s=s;fitPending=false;drawSoon();
}
function project3(p){const dx=p[0]-view.center3[0],dy=p[1]-view.center3[1],dz=p[2]-view.center3[2],cy=Math.cos(view.yaw),sy=Math.sin(view.yaw),cp=Math.cos(view.pitch),sp=Math.sin(view.pitch),x=dx*cy-dz*sy,z=dx*sy+dz*cy;return [x,dy*cp-z*sp,dy*sp+z*cp]}
function screen(p){
 if(plane==='3d'){const [x,y,z]=project3(p),perspective=1+(Math.max(.65,Math.min(1.5,1/(1+z/view.depth)))-1)*bandWeights().local;return [w/2+(x-view.cx)*view.s*perspective,h/2-(y-view.cy)*view.s*perspective]}
 const [a,b]=planes[plane];return [w/2+(p[a]-view.cx)*view.s,h/2-(p[b]-view.cy)*view.s];
}
function drawSoon(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
function vecPath(arr,color,dash){
 ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=dash.length?1.3:2.5;ctx.beginPath();let started=false;
 for(const row of arr){if(!row){started=false;continue;}const [x,y]=screen(row.p);if(started)ctx.lineTo(x,y);else{ctx.moveTo(x,y);started=true;}}
 ctx.stroke();ctx.setLineDash([]);
}
function filterVisible(){
 const routing=visibleLayer('layerRoute'), past=visibleLayer('layerHistory'), survey=visibleLayer('layerSurvey');
 visible=mode==='nearby'&&manualOrigin?model.filter(r=>r.manualOrigin||r.community||(visibleLayer('layerNearby')&&r.communityNearby)):model.filter(r=>r.current||r.community||(routing&&n(r.jump))||(past&&r.completed)||(survey&&r.survey)||(visibleLayer('layerPorts')&&r.ports?.length)||(visibleLayer('layerMarket')&&r.markets?.length)||(visibleLayer('layerNearby')&&r.communityNearby));
}
function draw(){
 if(!w||!h||!ctx)return;
 filterVisible();
 el('geometry-key').hidden=!(mode==='nearby'&&nearby.length&&visibleLayer('layerNearby'));
 if(fitPending){fit();fitPending=false;view.fitS=view.s;}
 const d=canvas.width/w;ctx.setTransform(d,0,0,canvas.height/h,0,0);
 ctx.fillStyle='#060f1f';ctx.fillRect(0,0,w,h);
 const haze=ctx.createRadialGradient(w*.41,h*.49,4,w*.41,h*.49,Math.max(w,h)*.8);haze.addColorStop(0,'#244367');haze.addColorStop(.32,'#132c49');haze.addColorStop(.7,'#091b31');haze.addColorStop(1,'#060f1f');ctx.fillStyle=haze;ctx.fillRect(0,0,w,h);
 const decor=galaxy&&galaxy.hasDensity()?bandWeights().local:1;
 ctx.save();ctx.globalAlpha=decor;ctx.translate(w*.48,h*.43);ctx.rotate(-.38);
 for(let i=0;i<4;i++){ctx.beginPath();ctx.ellipse(0,0,w*(.3+i*.11),h*(.12+i*.08),0,0,Math.PI*2);ctx.strokeStyle=i===0?'#84bfd011':'#8eb3d007';ctx.lineWidth=i===0?27:17;ctx.stroke()}
 ctx.restore();
 for(let i=0;i<145;i++){const x=((i*179.31+31)%997)/997*w,y=((i*367.79+17)%991)/991*h,r=i%11===0?1.25:.55;ctx.globalAlpha=i%7===0?.45:.2;ctx.fillStyle=i%9===0?'#ffe0c2':'#c5e9ff';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1;
 ctx.save();ctx.translate(w/2,h/2);for(const radius of [Math.min(w,h)*.22,Math.min(w,h)*.39,Math.min(w,h)*.56]){ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.strokeStyle='#a4d5df13';ctx.lineWidth=1;ctx.stroke()}for(let i=0;i<24;i++){const angle=i*Math.PI/12;ctx.beginPath();ctx.moveTo(Math.cos(angle)*Math.min(w,h)*.42,Math.sin(angle)*Math.min(w,h)*.42);ctx.lineTo(Math.cos(angle)*Math.min(w,h)*.43,Math.sin(angle)*Math.min(w,h)*.43);ctx.strokeStyle='#b4d7e344';ctx.stroke()}ctx.restore();
 const p=10**Math.floor(Math.log10(84/view.s)),step=[1,2,5,10].map(x=>x*p).find(x=>x*view.s>=66);
 const spacing=step*view.s, ox=w/2-view.cx*view.s, oy=h/2+view.cy*view.s;
 const offset=(a,b)=>((a%b)+b)%b;
 ctx.beginPath();
 for(let x=offset(ox,spacing);x<w;x+=spacing){ctx.moveTo(x,0);ctx.lineTo(x,h);}
 for(let y=offset(oy,spacing);y<h;y+=spacing){ctx.moveTo(0,y);ctx.lineTo(w,y);}
 ctx.strokeStyle='#6c9ab019';ctx.lineWidth=1;ctx.stroke();
 ctx.strokeStyle='#91c4d12a';ctx.beginPath();ctx.moveTo(ox,0);ctx.lineTo(ox,h);ctx.moveTo(0,oy);ctx.lineTo(w,oy);ctx.stroke();
 if(galaxy)galaxy.drawBackground(ctx,d);
 if(mode!=='nearby'&&visibleLayer('layerHistory')){ctx.shadowColor='#bdacffaa';ctx.shadowBlur=15;vecPath(segments.history,'#aa92ebaa',[]);ctx.shadowBlur=0;vecPath(segments.history,'#d0bdff',[]);}
 if(mode!=='nearby'&&visibleLayer('layerRoute')){ctx.shadowColor='#69f5edaa';ctx.shadowBlur=18;vecPath(segments.route,'#57deda88',[]);ctx.shadowBlur=0;vecPath(segments.route,'#a0fff4',[]);}
 if(mode==='nearby'&&visibleLayer('layerNearby')){
  const center=manualOrigin?.position||pos(data.position);
  if(center){
   const [ax,ay]=screen(center);
   const neighbors=visible.filter(row=>row.communityNearby&&row.p&&!row.manualOrigin&&!(row.current&&!manualOrigin)).sort((a,b)=>(a.nearbyDistance??Infinity)-(b.nearbyDistance??Infinity)).slice(0,40);
   ctx.save();ctx.setLineDash([2,7]);ctx.lineWidth=1.2;ctx.strokeStyle='#75c6db63';
   for(const row of neighbors){const [bx,by]=screen(row.p);ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();}
   ctx.setLineDash([]);ctx.restore();
  }
 }
 const target=model.find(x=>x.key===selected),origin=mode==='nearby'&&manualOrigin?manualOrigin.position:pos(data.position);
 const readoutLeft=Boolean(target?.p&&screen(target.p)[0]>w*.58);
 el('plot-readout').classList.toggle('on-left',readoutLeft);
 el('map').parentElement.classList.toggle('readout-left',readoutLeft);
 if(target?.p&&!target.current&&!target.manualOrigin&&origin){
  const a=screen(origin),b=screen(target.p);
  ctx.beginPath();ctx.setLineDash([3,6]);ctx.strokeStyle='#f5cb8588';ctx.lineWidth=1.5;ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();ctx.setLineDash([]);
 }
 if(scout?.coordinates&&pos(data.position)){const a=screen(data.position),b=screen(scout.coordinates);ctx.beginPath();ctx.setLineDash([6,6]);ctx.strokeStyle='#ffdf8d99';ctx.lineWidth=1.5;ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();ctx.setLineDash([]);}
 if(selectedCorridor&&visibleLayer('layerMarket')){
  const source=screen(selectedCorridor.seller.coordinates),destination=screen(selectedCorridor.buyer.coordinates);
  if(pos(data.position)){const origin=screen(data.position);ctx.beginPath();ctx.setLineDash([3,6]);ctx.strokeStyle='#ffa9a188';ctx.lineWidth=1.4;ctx.moveTo(origin[0],origin[1]);ctx.lineTo(source[0],source[1]);ctx.stroke();ctx.setLineDash([]);}
  ctx.beginPath();ctx.moveTo(source[0],source[1]);ctx.lineTo(destination[0],destination[1]);ctx.strokeStyle='#8af0b399';ctx.lineWidth=7;ctx.stroke();ctx.strokeStyle='#cbffe4';ctx.lineWidth=2;ctx.stroke();
  const angle=Math.atan2(destination[1]-source[1],destination[0]-source[0]);ctx.beginPath();ctx.moveTo(destination[0],destination[1]);ctx.lineTo(destination[0]-12*Math.cos(angle-.45),destination[1]-12*Math.sin(angle-.45));ctx.moveTo(destination[0],destination[1]);ctx.lineTo(destination[0]-12*Math.cos(angle+.45),destination[1]-12*Math.sin(angle+.45));ctx.stroke();
 }
 if(galaxy)galaxy.drawLayers(ctx);
 const byPriority=x=>x.current||x.manualOrigin?5:x.key===selected?4:n(x.jump)?3:x.survey?2:x.communityNearby?0:1;
 points=visible.filter(row=>row.p).map(row=>{const [x,y]=screen(row.p);return {row,x,y,depth:plane==='3d'?project3(row.p)[2]:0};}).filter(o=>o.x>=-10&&o.y>=-10&&o.x<=w+10&&o.y<=h+10);
 points.sort((a,b)=>plane==='3d'?b.depth-a.depth||byPriority(a.row)-byPriority(b.row):byPriority(a.row)-byPriority(b.row));
 for(const o of points){
  const {row,x,y}=o;const radi=row.current||row.manualOrigin?8:row.key===selected?7:n(row.jump)?5:row.communityNearby&&!row.completed&&!row.survey?4.5:4;
  const marketBuy=row.markets?.some(offer=>offer.side==='imports'),marketSell=row.markets?.some(offer=>offer.side==='exports');
  const color=mode==='nearby'&&row.manualOrigin?C.community:row.current?C.current:row.community?C.community:row.markets?.length?(marketSell&&!marketBuy?C.marketSell:C.marketBuy):row.ports?.length?C.survey:row.communityNearby&&!row.completed&&!row.survey&&!n(row.jump)?C.nearby:visibleLayer('layerFuel')&&row.scoopable===true?C.fuel:row.survey?.candidates>0&&visibleLayer('layerSurvey')?C.survey:n(row.jump)?C.route:C.history;
  if(row.key===selected||row.current||row.manualOrigin||row.community){for(const ring of [radi+8,radi+18]){ctx.beginPath();ctx.arc(x,y,ring,0,Math.PI*2);ctx.strokeStyle=color;ctx.globalAlpha=ring===radi+8 ? .8 : .22;ctx.lineWidth=ring===radi+8 ? 1.6 : 1;ctx.stroke()}ctx.globalAlpha=1;}
  const star=mode==='nearby'&&row.communityNearby&&!row.current&&!row.manualOrigin&&!row.ports?.length&&!row.markets?.length&&visibleLayer('layerStarClass')?window.AtlasStars?.starStyle(row.nearbyStar):null;
  if(star){ // real star: its own color and relative size, bypassing the palette
   const sr=Math.max(2.2,3.6*star.size*(plane==='3d'?Math.max(.6,Math.min(1.5,1-o.depth/600)):1)),skin=window.AtlasSkin;if(skin)skin.raw=true;
   try{const glow=ctx.createRadialGradient(x,y,0,x,y,sr*3.2),[r,g,b]=star.rgb;glow.addColorStop(0,`rgba(${r},${g},${b},.55)`);glow.addColorStop(.35,`rgba(${r},${g},${b},.16)`);glow.addColorStop(1,`rgba(${r},${g},${b},0)`);
    ctx.fillStyle=glow;ctx.beginPath();ctx.arc(x,y,sr*3.2,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=star.class==='H'?'#07040c':star.color;ctx.beginPath();ctx.arc(x,y,sr,0,Math.PI*2);ctx.fill();
    if(star.class==='H'||star.class==='N'||star.class==='D'){ctx.strokeStyle=star.class==='H'?'rgba(255,190,120,.9)':star.color;ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y,sr+2.5,0,Math.PI*2);ctx.stroke();}
    else{ctx.fillStyle='rgba(255,255,255,.75)';ctx.beginPath();ctx.arc(x,y,sr*.42,0,Math.PI*2);ctx.fill();}
   }finally{if(skin)skin.raw=false;}
   continue;
  }
  ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=row.current||row.community?24:row.communityNearby?8:10;ctx.beginPath();if(row.ports?.length&&!row.current&&!row.community){ctx.moveTo(x,y-radi-1);ctx.lineTo(x+radi+1,y);ctx.lineTo(x,y+radi+1);ctx.lineTo(x-radi-1,y);ctx.closePath();}else ctx.arc(x,y,radi,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
  if(mode==='nearby'&&row.communityNearby&&!row.current&&!row.manualOrigin){ctx.beginPath();ctx.arc(x,y,radi+6,0,Math.PI*2);ctx.strokeStyle='#8ecce452';ctx.lineWidth=1;ctx.stroke();}
  if(row.markets?.length){ctx.beginPath();ctx.arc(x,y,radi+6,0,Math.PI*2);ctx.strokeStyle=marketBuy&&marketSell?C.marketSell:color;ctx.lineWidth=2;ctx.stroke();}
  if(row.current){ctx.strokeStyle='#ffffff88';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x-21,y);ctx.lineTo(x-13,y);ctx.moveTo(x+13,y);ctx.lineTo(x+21,y);ctx.moveTo(x,y-21);ctx.lineTo(x,y-13);ctx.moveTo(x,y+13);ctx.lineTo(x,y+21);ctx.stroke();}
 }
 if(visibleLayer('layerLabels')&&bandWeights().local>.4){
  const boxes=[];ctx.font='600 11px system-ui,sans-serif';ctx.lineWidth=3;ctx.strokeStyle='#071220';ctx.fillStyle='#e8f5ff';
  const canvasRect=canvas.getBoundingClientRect();
  const obstacles=['field-beacon','plot-readout','map-controls','geometry-key'].map(id=>el(id)).filter(node=>node&&!node.hidden&&getComputedStyle(node).display!=='none').map(node=>{const r=node.getBoundingClientRect();return {l:r.left-canvasRect.left-7,r:r.right-canvasRect.left+7,t:r.top-canvasRect.top-7,b:r.bottom-canvasRect.top+7};});
  const nearbyLabels=new Set(points.filter(point=>point.row.communityNearby).sort((a,b)=>(a.row.nearbyDistance??Infinity)-(b.row.nearbyDistance??Infinity)).slice(0,24).map(point=>point.row.key));
  const order=[...points].reverse();
  for(const {row,x,y} of order){if(!(row.current||row.manualOrigin||row.key===selected||row.community||mode==='nearby'&&nearbyLabels.has(row.key)||row.markets?.length&&(marketOffers.findIndex(p=>p.system===row.name)<5)||row.ports?.length&&(ports.findIndex(p=>p.system===row.name)<5)||(mode==='route'&&n(row.jump)&&(row.jump%3===0||row.jump===data.remainingJumps))||(mode==='history'&&row.completed)))continue;
   if(mode==='nearby'){
    const label=row.communityNearby&&n(row.nearbyDistance)?`${row.name}  ·  ${format(row.nearbyDistance)} ly`:row.name;
    const tw=ctx.measureText(label).width,bw=tw+16,bh=23;
    const options=[[x+15,y-22],[x+15,y+8],[x-bw-15,y-22],[x-bw-15,y+8]];
    const placement=options.find(([left,top])=>left>=3&&left+bw<=w-3&&top>=3&&top+bh<=h-3&&![...boxes,...obstacles].some(b=>left<b.r&&left+bw>b.l&&top<b.b&&top+bh>b.t));
    if(!placement)continue;
    const [left,top]=placement;boxes.push({l:left-3,r:left+bw+3,t:top-3,b:top+bh+3});
    ctx.fillStyle='#081d2de8';ctx.fillRect(left,top,bw,bh);ctx.strokeStyle=row.manualOrigin?'#e8c88eb8':'#70a5bc91';ctx.lineWidth=1;ctx.strokeRect(left+.5,top+.5,bw-1,bh-1);
    ctx.fillStyle=row.manualOrigin?'#f5d7a4':'#e3f6fc';ctx.fillText(label,left+8,top+15);
   }else{
    const tw=ctx.measureText(row.name).width,left=x+15,top=y-14;
    if(left+tw>w-3||top<2||boxes.some(b=>left<b.r&&left+tw>b.l&&top<b.b&&top+15>b.t))continue;
    boxes.push({l:left,r:left+tw,t:top,b:top+15});ctx.strokeText(row.name,left,y-4);ctx.fillText(row.name,left,y-4);
   }
  }
 }
 el('empty').hidden=visible.some(x=>x.p);
 put('scale',visible.some(x=>x.p)?format(step)+' LY / GRID  •  '+(view.s<1?view.s.toPrecision(2):format(view.s))+' PX/LY':'');
 if(galaxy)galaxy.afterDraw();
}
function update(d){
 data=d;
 const positionKey=pos(d.position)?.join(',')||'';
 if(nearbyOrigin&&!manualOrigin&&nearbyOrigin!==positionKey){nearby=[];nearbyOrigin='';nearbyReport=null;put('nearby-status','Journal position changed. Load nearby reports again.');}
 if(portOrigin&&portOrigin!==d.system){ports=[];selectedPort=null;portOrigin='';el('port-results').replaceChildren();put('port-status','Journal system changed. Search again for nearby ports.');}
 if(marketQuery&&marketQuery.origin!==d.system){marketOffers=[];marketQuery=null;selectedMarket=null;corridors=[];selectedCorridor=null;document.body.classList.remove('market-selling');el('market-results').replaceChildren();el('corridor-results').replaceChildren();put('market-status','Journal system changed. Load reports for the new position.');}
 if(!userMode){const next=list(d.route).length?'route':list(d.history).length>=2?'history':'explore';if(next!==mode){mode=next;for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode));put('modeLabel',labels[mode]);el('rows').dataset.key='';fitPending=true;}}
 const built=merge(data), newLayout=JSON.stringify([built.model.map(x=>[x.key,x.p,x.current,x.manualOrigin,x.ports?.length,x.markets?.length,x.communityNearby]),built.segments.route.map(x=>x?.key)]);
 if(!layout||(!visible.some(x=>x.p)&&newLayout!==layout))fitPending=true;
 layout=newLayout;model=built.model;segments=built.segments;filterVisible();
 if(!model.some(x=>x.key===selected))selected=model.find(x=>x.current)?.key??null;
 put('position-label',d.loaded?'CURRENT JOURNAL SYSTEM':'LAST JOURNAL POSITION');
 put('system',d.system||'Position unknown');
 const observed=Date.parse(d.positionObservedAt||'');
 put('position-note',Number.isFinite(observed)?`${d.loaded?'Arrived':'Last recorded'} ${new Date(observed).toLocaleString()}`:'Arrival time unavailable');
 const fuel=d.fuel||{},fuelKnown=n(fuel.main)&&n(fuel.capacity);
 put('fuel-label',fuel.usable?'FUEL / PLANNING':'LAST FUEL REPORT');
 put('fuel-value',fuelKnown?`${format(fuel.main)} / ${format(fuel.capacity)} t`:'No tank reading');
 put('fuel-note',fuel.usable?`${n(fuel.reserve)?format(fuel.reserve)+' t reserve · ':''}${fuel.hasScoop===true?'scoop recorded':fuel.hasScoop===false?'no scoop recorded':'scoop unverified'}`:fuelKnown?'Historical reading · verify in Elite':'Fuel state unavailable');
 if(d.aligned&&list(d.route).length){
  put('destination-label','PLOTTED IN ELITE');put('destination',d.destination||'Route destination unknown');
  put('route-note',`${format(d.remainingJumps)} jumps · ${n(d.remainingDistance)?format(d.remainingDistance)+' ly':'distance unknown'} remaining`);
 }else if(d.routeAvailable){
  put('destination-label','ROUTE EXPORTED');put('destination','Route not aligned');put('route-note','Check the current leg in Elite’s Galaxy Map');
 }else{
  put('destination-label','FLIGHT PLAN');put('destination','No plotted route');put('route-note','Plot a route in Elite’s Galaxy Map');
 }
 const warning=list(d.alerts).find(a=>a.level==='warning');
 quickAction=warning||d.aligned&&list(d.route).length||!pos(d.position)?'journey':'port';
 put('quick-action',warning?'Review flight plan ↗':quickAction==='journey'?'Inspect journey ↗':'Find nearest port ↗');
 put('action-note',warning?warning.text:d.aligned&&list(d.route).length?'Check next leg, scoop and reserve':quickAction==='port'?'Search from the recorded system; plot in Elite':'Record a position to search nearby ports');
 const profile=d.routeProfile||{};el('route-insight').hidden=!profile.shortLegProfile;
 if(profile.shortLegProfile)put('route-insight',`Route efficiency: ${format(profile.averageLeg)} ly per jump across ${d.remainingJumps} jumps, versus ${format(profile.maxJumpRange)} ly recorded maximum range. Check Fastest versus Economical in Elite’s Galaxy Map; confirm fuel before changing routes.`);
 renderList();drawSoon();
 renderReadout();
 updateBeacon();
 flight?.onData(d);
}
const remotePath=name=>endpoint.startsWith('/api/')?`/api/${name}`:`/cockpit/${name}`;
function updateBeacon(){
 const box=el('field-beacon'),requested=el('beacon-origin').value.trim(),journal=pos(data.position);
 const mapped=Boolean(nearbyReport&&nearbyOrigin&&(manualOrigin||journal&&nearbyOrigin===journal.join(',')));
 const sameRequest=mapped&&(requested?manualOrigin?.name.toLocaleLowerCase()===requested.toLocaleLowerCase():!manualOrigin);
 if(!mapped)box.classList.remove('is-expanded');
 box.classList.toggle('is-loaded',mapped);box.classList.toggle('is-busy',nearbyBusy);
 el('beacon-toggle').hidden=!mapped;
 el('beacon-toggle').setAttribute('aria-expanded',String(box.classList.contains('is-expanded')));
 el('beacon-toggle').textContent=box.classList.contains('is-expanded')?'Collapse sector tools ↙':'Browse another sector ↗';
 put('beacon-title',mapped?nearby.length?`${nearby.length} systems in view`:'No nearby reports in sample':requested?'Browse another sector':journal?'Reveal the neighborhood':'Choose a system to browse');
 put('beacon-description',mapped?`${nearbyReport.source||'Community reports'} · ${nearbyReport.radius} ly around ${nearbyReport.originName}. ${manualOrigin?'Browse origin, not ship position. ':''}Coverage is incomplete.`:requested?`Look up ${requested} in EDSM, then map its reported neighbors. This does not move your ship.`:journal?`Map community-reported stars around ${data.system||'your last recorded position'}. Selecting Nearby loads the journal neighborhood.`:'Enter a system name to browse without launching Elite.');
 put('beacon-load',nearbyBusy?'Scanning community reports…':sameRequest?'Refresh nearby reports ↗':'Map selected sector ↗');
 el('beacon-load').disabled=(!journal&&!requested)||nearbyBusy;
}
async function loadNearby(options){
 const automatic=options?.automatic===true;
 const requested=el('beacon-origin').value.trim(),journal=pos(data.position);
 if(!requested&&!journal){put('nearby-status','Enter a system name in the map panel, or record a system arrival in Elite.');return;}
 if(nearbyBusy)return;
 nearbyBusy=true;el('nearby-load').disabled=true;put('nearby-status','Loading bounded EDSM neighborhood…');
 updateBeacon();
 try{
  const byJumpRange=el('nearby-radius').value==='jumps';
  let jumpNote='';
  let radius;
  if(byJumpRange){
   const range=data.routeProfile?.maxJumpRange;
   if(!n(range)||range<=0){put('nearby-status','Your ship’s recorded max jump range is unknown yet. Jump at least once in Elite, or pick a fixed radius.');nearbyBusy=false;el('nearby-load').disabled=false;updateBeacon();return;}
   const desired=range*2;
   radius=desired<=20?20:desired<=40?40:80;
   jumpNote=` · ≈2 jumps at ${format(range)} ly max recorded range (${format(desired)} ly), capped to the nearest supported search radius`;
  }else radius=Number(el('nearby-radius').value);
  const query=new URLSearchParams({radius:String(radius)});
  if(requested)query.set('name',requested);
  const response=await fetch(`${remotePath('neighborhood')}?${query}`,{cache:'no-store',signal:AbortSignal.timeout(requested?25000:16000)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Community map unavailable');
  if(!pos(result.center))throw Error('Community map returned no coordinates');
  if(requested&&(!result.origin?.manual||result.origin.name?.toLocaleLowerCase()!==requested.toLocaleLowerCase()))throw Error(endpoint.startsWith('/api/')?'The iPad panel needs a service refresh and re-pair for named-system browsing':'Browse origin did not match the requested system');
  if(!requested&&result.center.join(',')!==pos(data.position)?.join(','))throw Error('Journal position changed during lookup');
  nearby=list(result.systems).filter(x=>pos(x.position));nearbyOrigin=result.center.join(',');
  manualOrigin=requested?{name:result.origin.name,position:result.center}:null;
  nearbyReport={...result,originName:result.origin?.name||data.system||'last position'};
  el('field-beacon').classList.remove('is-expanded');
  if(!automatic){
   selected=manualOrigin?.name.toLocaleLowerCase()||data.system?.toLocaleLowerCase()||null;
   userMode=true;mode='nearby';for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
   put('modeLabel',labels.nearby);
  }
  el('rows').dataset.key='';fitPending=true;update(data);
  if(automatic&&!userMode&&!list(data.route).length){
   mode='nearby';for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
   selected=filterRows()[0]?.key??null;put('modeLabel',labels.nearby);el('rows').dataset.key='';
   renderList();fitPending=true;drawSoon();
  }
  put('nearby-status',`${result.plotted} nearby systems from ${result.source||'community reports'} within ${radius} ly of ${requested?'EDSM browse origin':data.loaded?'current journal':'last recorded'} ${nearbyReport.originName}${jumpNote}${result.truncated?` · nearest ${result.plotted} of ${result.returned} shown`:''}${result.sampled?` · ${result.successfulProbes}/${result.probes} probes answered`:''}. ${result.sampled?'Sparse sample only.':'Community coverage is incomplete.'} ${requested?'This is not your ship position. ':''}Absence does not establish first discovery.`);
 }catch(error){put('nearby-status',`Nearby reports unavailable: ${error.message}. Your journal map remains usable.`)}
 finally{nearbyBusy=false;el('nearby-load').disabled=false;updateBeacon();}
}
function setScout(name,coordinates,source,primaryStar=null){
 scout={name,coordinates:pos(coordinates),source,primaryStar};selected=name.toLocaleLowerCase();fitPending=true;
 el('scout-name').value=name;el('scout-copy').disabled=false;el('scout-clear').disabled=false;
 update(data);
}
async function locateSystem(){
 const name=el('scout-name').value.trim();if(!name){put('scout-result','Enter a system name first.');return}
 if(scoutBusy)return;scoutBusy=true;el('scout-check').disabled=true;put('scout-result',`Checking EDSM for ${name}…`);
 try{
  const r=await fetch(`${remotePath('edsm')}?name=${encodeURIComponent(name)}`,{cache:'no-store',signal:AbortSignal.timeout(7500)});
  const x=await r.json();if(!r.ok)throw Error(x.error||'Lookup unavailable');
  if(!x.known||!x.coordinates){put('scout-result',`${name} has no reported coordinates in EDSM. This does not mean it is undiscovered.`);return}
  setScout(x.name,[x.coordinates.x,x.coordinates.y,x.coordinates.z],'EDSM',x.primaryStar);
  put('scout-result',`EDSM position placed on map${pos(data.position)?` · ${format(Math.hypot(x.coordinates.x-data.position[0],x.coordinates.y-data.position[1],x.coordinates.z-data.position[2]))} ly straight line`:''}. Plot and verify the route in Elite.`);
 }catch(e){put('scout-result',`EDSM lookup unavailable: ${e.message}. No marker added.`)}
 finally{scoutBusy=false;el('scout-check').disabled=false}
}
async function copySystemName(name){
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(name);
  else{const field=document.createElement('textarea');field.value=name;document.body.append(field);field.select();const copied=document.execCommand('copy');field.remove();if(!copied)throw Error('copy unavailable');}
  return true;
 }catch{return false;}
}
el('readout-copy').addEventListener('click',async()=>{
 const row=model.find(x=>x.key===selected);if(!row)return;
 const copied=await copySystemName(row.name);
 put('readout-action-status',copied?`Copied ${row.name}. Paste into Elite’s Galaxy Map and select Plot Route.`:`Copy unavailable. Enter ${row.name} in Elite’s Galaxy Map.`);
});
el('readout-ship').addEventListener('click',()=>{
 const ship=model.find(x=>x.current&&x.p);if(ship)choose(ship,true);
});
function selectPort(port,row){
 selectedPort=port;setScout(port.system,port.coordinates,'Ardent');
 put('scout-result',`${port.station} selected. Copy ${port.system}, then paste and plot it in Elite’s Galaxy Map.`);
 for(const item of el('port-results').children)item.querySelector('.port-pick').setAttribute('aria-current',String(item===row));
}
function renderPorts(){
 const box=el('port-results');box.replaceChildren();
 const order=el('port-order').value;
 const ranked=[...ports].sort((a,b)=>order==='arrival'?(a.arrivalLs??Infinity)-(b.arrivalLs??Infinity)||(a.distanceLy??Infinity)-(b.distanceLy??Infinity):order==='freshness'?(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0)||(a.distanceLy??Infinity)-(b.distanceLy??Infinity):(a.distanceLy??Infinity)-(b.distanceLy??Infinity)||(a.arrivalLs??Infinity)-(b.arrivalLs??Infinity));
 if(!ranked.length){put('port-status','No matching reported dockable port in the source’s nearest results. Widen your criteria or use Elite’s Galaxy Map.');return}
 const origin=portOriginCurrent?`current journal system ${portOrigin}`:`last recorded system ${portOrigin}${portOriginObservedAt?` (${new Date(portOriginObservedAt).toLocaleString()})`:''}`;
 put('port-status',`${ranked.length} reported ports near ${origin}${ranked.length>12?' · showing 12':''}. Sorted ${order==='arrival'?'by arrival distance':order==='freshness'?'by report date':'by straight-line system distance'} within the returned sample; verify your actual position, route and access in Elite.`);
 for(const port of ranked.slice(0,12)){
  const row=set('div');row.className='port-result';
  const pick=set('button');pick.type='button';pick.className='port-pick';pick.append(set('strong',port.station),set('small',`${port.system} · ${format(port.distanceLy)} ly · ${port.type} · ${port.arrivalLs==null?'arrival unknown':format(port.arrivalLs)+' ls arrival'} · ${port.updatedAt?new Date(port.updatedAt).toLocaleDateString():'report date unknown'}`));
  pick.setAttribute('aria-current',String(selectedPort?.station===port.station&&selectedPort?.system===port.system));
  pick.addEventListener('click',()=>selectPort(port,row));
  const copy=set('button','Copy system ↗');copy.type='button';copy.className='port-copy';copy.setAttribute('aria-label',`Copy ${port.system} for Elite Galaxy Map`);
  copy.addEventListener('click',async()=>{selectPort(port,row);const copied=await copySystemName(port.system);put('port-status',copied?`Copied ${port.system}. Paste it in Elite’s Galaxy Map and select Plot Route.`:`Copy unavailable. Enter ${port.system} in Elite’s Galaxy Map and select Plot Route.`)});
  row.append(pick,copy);box.append(row);
 }
}
function activateRouteMode(){userMode=true;mode='route';for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode==='route'));put('modeLabel',labels.route);el('rows').dataset.key='';}
async function findPorts(){
 if(portBusy)return;portBusy=true;el('port-find').disabled=true;put('port-status','Searching community station reports…');
 try{
  const q=new URLSearchParams({service:el('port-service').value,pad:el('port-pad').value});
  const r=await fetch(`${remotePath('nearest-port')}?${q}`,{cache:'no-store',signal:AbortSignal.timeout(11000)});
  const x=await r.json();if(!r.ok)throw Error(x.error==='No active system position'?'Offline search will work after the cockpit service restarts. Search while Elite is running for now.':x.error||'Search unavailable');
  ports=Array.isArray(x.ports)?x.ports:[];portOrigin=x.system||'last position';portOriginCurrent=x.originCurrent===true;portOriginObservedAt=Number.isFinite(Date.parse(x.originObservedAt))?x.originObservedAt:null;
  selectedPort=ports[0]||null;if(selectedPort)selected=selectedPort.system.toLocaleLowerCase();
  activateRouteMode();
  renderPorts();fitPending=true;update(data);
 }catch(e){put('port-status',`Port search unavailable: ${e.message}`)}
 finally{portBusy=false;el('port-find').disabled=false}
}
function selectMarket(offer,row){
 selectedMarket=offer;choose(model.find(x=>x.key===offer.system.toLocaleLowerCase()),true);
 for(const item of el('market-results').children)item.querySelector('.market-pick').setAttribute('aria-current',String(item===row));
}
function renderMarketResults(){
 const box=el('market-results');box.replaceChildren();
 const offers=marketOffers, mapped=new Set(offers.filter(o=>pos(o.coordinates)).map(o=>o.system.toLocaleLowerCase())).size;
 if(!offers.length){put('market-status',`No ${marketQuery?.side==='imports'?'buy':'sell'} reports met these filters. Absence from community reports does not establish an empty market.`);return;}
 put('market-status',`${offers.length} reported ${marketQuery.side==='imports'?'buy':'sell'} orders in ${mapped} mapped systems near ${data.loaded?'current':'last recorded'} ${marketQuery.origin} · checked ${new Date(marketQuery.checkedAt).toLocaleString()}${marketQuery.truncated?' · first 100 price-ranked reports only':''}. Verify every quote in Elite.`);
 for(const offer of offers.slice(0,12)){
  const row=set('div');row.className='market-result';
  const pick=set('button');pick.type='button';pick.className='market-pick';pick.setAttribute('aria-current',String(selectedMarket===offer));
  pick.append(set('strong',`${offer.station} · ${format(offer.price)} cr/t`),set('small',`${offer.system} · ${format(offer.distanceLy)} ly · ${format(offer.volume)} t ${marketQuery.side==='imports'?'demand':'stock'} · ${reportAge(offer.updatedAt)}`));
  pick.addEventListener('click',()=>selectMarket(offer,row));
  const copy=set('button','Copy ↗');copy.type='button';copy.className='market-copy';copy.setAttribute('aria-label',`Copy ${offer.system} for Elite Galaxy Map`);
  copy.addEventListener('click',async()=>{selectMarket(offer,row);const copied=await copySystemName(offer.system);put('market-status',copied?`Copied ${offer.system}. Paste it in Elite’s Galaxy Map and plot the route there.`:`Copy unavailable. Enter ${offer.system} in Elite’s Galaxy Map.`)});
  row.append(pick,copy);box.append(row);
 }
}
function selectCorridor(pair,card,focusBuyer=false){
 selectedCorridor=pair;selectedMarket=focusBuyer?pair.buyer:pair.seller;
 choose(model.find(x=>x.key===selectedMarket.system.toLocaleLowerCase()),true);
 for(const item of el('corridor-results').children)item.setAttribute('aria-current',String(item===card));
}
function renderCorridors(result){
 const box=el('corridor-results');box.replaceChildren();el('market-results').replaceChildren();
 const rankLabel={gross:'quoted gross spread',return:'quoted return on purchase capital',distance:'shortest direct path from origin',freshness:'newest older quote'}[result.rank]||'quoted gross spread';
 put('market-status',`${result.sellerReports} reported sellers and ${result.buyerReports} buyers · ${result.candidatePairs} positive quoted spreads with ${['','small','medium','large'][result.requiredPad]} pad access${marketQuery.fillPct?` and at least ${marketQuery.fillPct}% reported cargo coverage`:''} near ${marketQuery.origin} · ranked by ${rankLabel} · checked ${new Date(result.checkedAt).toLocaleString()}. ${result.buyerTruncated||result.sellerTruncated?'Source lists capped at 100 price-ranked reports per side. ':''}${result.truncated?'Showing the top 30 at '+result.cargo+' t. ':''}Direct distances are straight-line guides, not route time. Verify both quotes in Elite.`);
 if(!corridors.length){box.append(set('p','No positive spread with mapped coordinates met these filters. Try another commodity, radius, report age or planning cargo.'));return;}
 for(const pair of corridors.slice(0,10)){
  const card=set('section');card.className='corridor-card';card.setAttribute('aria-current',String(pair===selectedCorridor));
  const pick=set('button');pick.type='button';pick.setAttribute('aria-label',`Inspect ${pair.seller.station} to ${pair.buyer.station} trade corridor`);
  const route=set('span');route.className='corridor-route';const sell=set('span',pair.seller.station);sell.className='sell';const buy=set('span',pair.buyer.station);buy.className='buy';route.append(sell,set('i','→'),buy);
  const math=set('span');math.className='corridor-math';math.append(set('span',`${format(pair.spread)} cr/t spread`),set('strong',`${format(pair.gross)} cr gross`),set('span',`${format(pair.tonnes)} t planned`),set('span',pair.directPathLy==null?`${format(pair.betweenLy)} ly seller → buyer`:`${format(pair.directPathLy)} ly direct path`),set('span',`${format(pair.capital)} cr buy cost`),set('span',`${format(pair.returnPct)}% quoted return`));
  const padName=pad=>['?','S','M','L'][pad]||'?';
  const fillPct=Number.isFinite(pair.fillPct)?pair.fillPct:100*pair.tonnes/result.cargo;
  const limitingSide=pair.limitingSide||(pair.tonnes===result.cargo?'planned cargo':pair.seller.volume<=pair.buyer.volume?'seller stock':'buyer demand');
  const coverage=set('span');coverage.className='corridor-coverage';coverage.append(set('span',`${format(pair.tonnes)} / ${format(result.cargo)} t supported · ${format(fillPct)}% of hold`));const track=set('i');const bar=set('b');bar.style.width=`${Math.max(0,Math.min(100,fillPct))}%`;track.append(bar);coverage.append(track,set('small',`Quantity limited by ${limitingSide} in the reports`));
  const note=set('span',`${pair.seller.system} → ${pair.buyer.system} · pads ${padName(pair.seller.pad)} / ${padName(pair.buyer.pad)} · reports ${reportAge(pair.seller.updatedAt)} / ${reportAge(pair.buyer.updatedAt)}`);note.className='corridor-note';pick.append(route,math,coverage,note);
  pick.addEventListener('click',()=>selectCorridor(pair,card));
  const actions=set('div');actions.className='corridor-actions';
  for(const [label,offer,isBuyer] of [['Copy buy stop',pair.seller,false],['Copy sell stop',pair.buyer,true]]){
   const button=set('button',label);button.type='button';button.setAttribute('aria-label',`Copy ${offer.system} for Elite Galaxy Map`);
   button.addEventListener('click',async()=>{selectCorridor(pair,card,isBuyer);const copied=await copySystemName(offer.system);put('market-status',copied?`Copied ${offer.system}. Paste into Elite’s Galaxy Map and plot the route there.`:`Copy unavailable. Enter ${offer.system} in Elite’s Galaxy Map.`)});actions.append(button);
  }
  card.append(pick,actions);box.append(card);
 }
}
async function findMarket(){
 const system=data.system,commodity=el('market-commodity').value.trim(),side=el('market-side').value,radius=el('market-radius').value,days=el('market-days').value,volume=Number(el('market-volume').value);
 if(!system||!commodity){put('market-status','A recorded origin system and commodity are required.');return;}
 if(!Number.isInteger(volume)||volume<1||volume>100000){put('market-status','Enter a minimum volume from 1 to 100,000 tonnes.');return;}
 if(marketBusy)return;marketBusy=true;el('market-find').disabled=true;put('market-status',`Checking ${commodity} reports around ${system}…`);
 try{
  const q=new URLSearchParams({system,commodity,side,radius,days,volume:String(volume)});
  const response=await fetch(`${remotePath('trade-scout')}?${q}`,{cache:'no-store',signal:AbortSignal.timeout(11000)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Market lookup unavailable');
  if(system!==data.system){put('market-status','Your journal system changed during the search. Load again for the new position.');return;}
  marketOffers=list(result.offers).map(offer=>({...offer,side}));marketQuery={origin:system,commodity,side,checkedAt:result.checkedAt,truncated:result.truncated};corridors=[];selectedCorridor=null;el('corridor-results').replaceChildren();
  document.body.classList.toggle('market-selling',side==='exports');
  selectedMarket=marketOffers[0]||null;if(selectedMarket)selected=selectedMarket.system.toLocaleLowerCase();
  activateRouteMode();renderMarketResults();fitPending=true;update(data);
 }catch(error){put('market-status',`Market layer unavailable: ${error.message}. Previous reports, if any, remain visible.`);}
 finally{marketBusy=false;el('market-find').disabled=false;}
}
async function findCorridors(){
 const system=data.system,commodity=el('market-commodity').value.trim(),radius=el('market-radius').value,days=el('market-days').value,volume=Number(el('market-volume').value),cargo=Number(el('corridor-cargo').value),pad=Number(el('corridor-pad').value),rank=el('corridor-rank').value,fill=Number(el('corridor-fill').value);
 if(!system||!commodity){put('market-status','A recorded origin system and commodity are required.');return;}
 if(!Number.isInteger(volume)||volume<1||volume>100000||!Number.isInteger(cargo)||cargo<1||cargo>1000||![1,2,3].includes(pad)||![0,50,100].includes(fill)){put('market-status','Enter valid minimum volume, planned cargo, pad and cargo coverage.');return;}
 if(corridorBusy||marketBusy)return;corridorBusy=true;el('corridor-find').disabled=true;put('market-status',`Comparing nearby ${commodity} sellers and buyers…`);
 try{
  const q=new URLSearchParams({system,commodity,radius,days,volume:String(Math.max(volume,Math.ceil(cargo*fill/100))),cargo:String(cargo),pad:String(pad),rank,fill:String(fill)});
  const response=await fetch(`${remotePath('trade-corridors')}?${q}`,{cache:'no-store',signal:AbortSignal.timeout(11000)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Trade comparison unavailable');
  if(system!==data.system){put('market-status','Your journal system changed during the comparison. Load again for the new position.');return;}
  corridors=list(result.pairs).map(pair=>({...pair,seller:{...pair.seller,side:'exports'},buyer:{...pair.buyer,side:'imports'}}));selectedCorridor=corridors[0]||null;
  const offers=[...list(result.offers?.sellers).slice(0,20).map(offer=>({...offer,side:'exports'})),...list(result.offers?.buyers).slice(0,20).map(offer=>({...offer,side:'imports'})),...corridors.flatMap(pair=>[{...pair.seller,side:'exports'},{...pair.buyer,side:'imports'}])];
  marketOffers=[...new Map(offers.map(offer=>[[offer.side,offer.system,offer.station].join('|').toLocaleLowerCase(),offer])).values()];
  marketQuery={origin:system,commodity,side:'corridors',checkedAt:result.checkedAt,truncated:result.truncated,fillPct:fill};document.body.classList.remove('market-selling');
  selectedMarket=selectedCorridor?.seller||null;selected=selectedMarket?.system.toLocaleLowerCase()||data.system?.toLocaleLowerCase()||null;
  activateRouteMode();renderCorridors(result);fitPending=true;update(data);
 }catch(error){put('market-status',`Trade comparison unavailable: ${error.message}. Previous reports, if any, remain visible.`);}
 finally{corridorBusy=false;el('corridor-find').disabled=false;}
}
el('port-find').addEventListener('click',findPorts);
el('port-order').addEventListener('change',renderPorts);
el('market-find').addEventListener('click',findMarket);
el('corridor-find').addEventListener('click',findCorridors);
el('market-commodity').addEventListener('keydown',e=>{if(e.key==='Enter')findMarket()});
el('scout-check').addEventListener('click',locateSystem);
el('scout-name').addEventListener('keydown',e=>{if(e.key==='Enter')locateSystem()});
el('scout-clear').addEventListener('click',()=>{scout=null;selectedPort=null;selected=null;el('scout-copy').disabled=true;el('scout-clear').disabled=true;put('scout-result','Community marker cleared.');fitPending=true;update(data)});
el('scout-copy').addEventListener('click',async()=>{if(!scout)return;const copied=await copySystemName(scout.name);put('scout-result',copied?`Copied ${scout.name}. Open Elite’s Galaxy Map, paste the system name, and select Plot Route.`:`Copy unavailable. Use this system name in Elite’s Galaxy Map: ${scout.name}`)});
el('nearby-load').addEventListener('click',loadNearby);
el('beacon-load').addEventListener('click',loadNearby);
el('beacon-origin').addEventListener('input',updateBeacon);
el('beacon-origin').addEventListener('keydown',e=>{if(e.key==='Enter')loadNearby()});
el('quick-action').addEventListener('click',()=>{
 if(quickAction==='journey'){location.href=endpoint.startsWith('/api/')?'/journey.html?surface=touch':'/journey.html';return;}
 const field=document.querySelector('.nearest');field.open=true;field.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
});
async function poll(){
 try {
  const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(4500)});
  if(!r.ok)throw Error('Unavailable');
  const d=await r.json();if(!d||Array.isArray(d)||typeof d!=='object'||d.error)throw Error('Invalid telemetry');
  const fuel=d.fuel||{};
  const key=JSON.stringify([d.system,d.position,d.positionObservedAt,d.destination,d.route,d.history,d.explorer?.systems,d.loaded,d.aligned,d.routeAvailable,d.remainingJumps,d.remainingDistance,d.alerts,[fuel.main,fuel.capacity,fuel.usable,fuel.reserve,fuel.hasScoop]]);
  if(key!==lastDataKey){lastDataKey=key;update(d);}
  const positionKey=pos(d.position)?.join(',')||'';
  if(!d.loaded&&!list(d.route).length&&positionKey&&!userMode&&!inboundScout&&!el('beacon-origin').value.trim()&&automaticNearbyKey!==positionKey){
   automaticNearbyKey=positionKey;
   void loadNearby({automatic:true});
  }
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
 }else if(plane==='3d'){view.yaw+=dx*.006;view.pitch=Math.max(-1.35,Math.min(1.35,view.pitch+dy*.006));}
 else{view.cx-=dx/view.s;view.cy+=dy/view.s;}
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
 userMode=true;mode=b.dataset.mode;for(const t of document.querySelectorAll('[data-mode]'))t.setAttribute('aria-pressed',String(t===b));
 if(mode==='nearby'&&!nearby.length)document.querySelector('.nearby-field').open=true;
 const rows=filterRows();if(!rows.some(x=>x.key===selected))selected=rows[0]?.key??null;
 el('rows').dataset.key='';put('modeLabel',labels[mode]);renderList();fitPending=true;drawSoon();
 if(mode==='nearby'&&!nearby.length&&(pos(data.position)||el('beacon-origin').value.trim()))void loadNearby();
});
el('map-focus').addEventListener('click',()=>{const focused=document.body.classList.toggle('map-focus');el('map-focus').setAttribute('aria-pressed',String(focused));el('map-focus').setAttribute('aria-label',focused?'Restore map layout':'Expand map');el('map-focus').textContent=focused?'Restore panels ↙':'Expand map ↗';fitPending=true;drawSoon();});
el('beacon-toggle').addEventListener('click',()=>{const expanded=el('field-beacon').classList.toggle('is-expanded');el('beacon-toggle').setAttribute('aria-expanded',String(expanded));el('beacon-toggle').textContent=expanded?'Collapse sector tools ↙':'Browse another sector ↗';});
for(const b of document.querySelectorAll('[data-plane]'))b.addEventListener('click',()=>{
 plane=b.dataset.plane;for(const t of document.querySelectorAll('[data-plane]'))t.setAttribute('aria-pressed',String(t===b));
 put('axes',planes[plane][2]);fitPending=true;drawSoon();
});
el('layerStarClass').addEventListener('change',drawSoon);
for(const id of ['layerRoute','layerHistory','layerFuel','layerSurvey','layerLabels','layerPorts','layerMarket','layerNearby'])el(id).addEventListener('change',()=>{if(id==='layerPorts'||id==='layerMarket'||id==='layerNearby'){el('rows').dataset.key='';renderList();fitPending=true;}drawSoon();});
el('search').addEventListener('input',renderList);el('fit').addEventListener('click',()=>{fitPending=true;drawSoon();});
el('zoomIn').addEventListener('click',()=>zoomAt(1.35));el('zoomOut').addEventListener('click',()=>zoomAt(1/1.35));
new ResizeObserver(()=>{
 const b=canvas.getBoundingClientRect();if(!b.width||!b.height)return;
 if(Math.abs(b.width-w)>1||Math.abs(b.height-h)>1)fitPending=true;
 w=b.width;h=b.height;const d=Math.min(window.devicePixelRatio||1,2);
 canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);drawSoon();
}).observe(canvas);
window.addEventListener('pagehide',()=>clearTimeout(timed));
window.addEventListener('pageshow',event=>{if(event.persisted)poll();});
if(window.AtlasGalaxy){try{galaxy=window.AtlasGalaxy({el,set,put,format,reportAge,screen,drawSoon,remotePath,copySystemName,bands:bandWeights,view:()=>view,plane:()=>plane,size:()=>[w,h],data:()=>data,holdView:()=>{fitPending=false;},touch:endpoint.startsWith('/api/')});}catch(e){console.error('Galaxy layer unavailable',e);}}
// In the local band a jump refits the view around the new position; zoomed out, the view pans to the ship.
if(window.AtlasFlight){try{flight=window.AtlasFlight({el,set,format,reportAge,remotePath,data:()=>data,follow:p=>{if(bandWeights().local>.6){fitPending=true;drawSoon();}else galaxy?.follow(p);}});}catch(e){console.error('Flight layer unavailable',e);}}
window.addEventListener('expedition-focus',({detail:t})=>{
 if(!t?.position)return
 setScout(t.system,t.position,'Journal')
 choose(model.find(row=>row.key===t.system.toLocaleLowerCase()),true)
 put('readout-action-status',t.name+' · '+(t.genera.join(', ')||t.kind)+' · journal position')
})
const inboundScout=new URLSearchParams(location.search).get('scout');
if(inboundScout&&inboundScout.trim().length<=100&&!/[\x00-\x1f]/.test(inboundScout)){
 el('scout-name').value=inboundScout.trim();document.querySelector('.scout').open=true;
 poll().then(locateSystem);
}else poll();
})();
