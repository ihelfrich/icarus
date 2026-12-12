const fs = require('fs'); const path = require('path'); const {StringDecoder}=require('string_decoder'); const {deriveExplorer}=require('./explorer'); const {deriveOperations}=require('./operations'); const {deriveEconomy}=require('./economy')
const median = a => { const s=[...a].sort((a,b)=>a-b); return s.length ? (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2 : null }
const finite = v => typeof v==='number' && Number.isFinite(v)
function scoopable(c) { if(typeof c!=='string'||!c) return null;return ['O','B','A','F','G','K','M'].includes(c.split('_')[0]) }
function distance(a,b) {return [a,b].every(p=>Array.isArray(p)&&p.length===3&&p.every(finite))?Math.hypot(...a.map((v,i)=>v-b[i])):null}
function derive(events, nav, status, now=Date.now()) {
 let system=null,address=null,position=null,positionObservedAt=null,sessionStart=null,capacity=null,hasScoop=null,scoopEnabled=null,fuel=null,fuelTime=null,loaded=false,ship=null,loadoutKey=null,fid=null,maxJumpRange=null
 let jumps=[],samples=[],sampleDistances=[],intervals=[],previousJump=null,lastEvent=null,routeClearTime=0,alerts=[],station=null
 for(const e of events){
  if(e.event==='LoadGame'&&e.FID&&fid&&e.FID!==fid){system=null;address=null;position=null;positionObservedAt=null;capacity=null;hasScoop=null;scoopEnabled=null;fuel=null;jumps=[];samples=[];sampleDistances=[];intervals=[];loadoutKey=null;station=null;maxJumpRange=null}
  if(e.event==='LoadGame'){sessionStart=Date.parse(e.timestamp);if(ship&&e.Ship&&ship!==e.Ship){capacity=null;hasScoop=null;scoopEnabled=null;samples=[];sampleDistances=[];intervals=[];loadoutKey=null;maxJumpRange=null}fid=e.FID||fid;loaded=true;ship=e.Ship||ship;previousJump=null;if(finite(e.FuelLevel)){fuel=e.FuelLevel;fuelTime=e.timestamp}}
  if(e.event==='Shutdown'){loaded=false;previousJump=null}
  if(e.event==='Loadout'){
   const key=JSON.stringify([e.ShipID,e.Ship,(e.Modules||[]).map(m=>[m.Slot,m.Item,m.Engineering])])
   if(key!==loadoutKey){samples=[];sampleDistances=[];intervals=[];previousJump=null}loadoutKey=key;ship=e.Ship||ship
   capacity=finite(e.FuelCapacity?.Main)?e.FuelCapacity.Main:null
   maxJumpRange=finite(e.MaxJumpRange)?e.MaxJumpRange:null
   if(Array.isArray(e.Modules)){const scoop=e.Modules.find(m=>/fuelscoop/i.test(m.Item||''));hasScoop=!!scoop;scoopEnabled=scoop?scoop.On!==false:false}else{hasScoop=null;scoopEnabled=null}
  }
  if(['Location','FSDJump','CarrierJump'].includes(e.event)){if(e.StarSystem){system=e.StarSystem;positionObservedAt=e.timestamp||positionObservedAt}address=e.SystemAddress??null;position=e.StarPos||null;station=e.Docked?e.StationName:null}
  if(e.event==='Docked')station=e.StationName
  if(e.event==='Undocked')station=null
  if(e.event==='NavRouteClear')routeClearTime=Date.parse(e.timestamp)||now
  if(e.event==='FSDJump'){
   const t=Date.parse(e.timestamp);const jump={timestamp:e.timestamp,system:e.StarSystem,position:Array.isArray(e.StarPos)&&e.StarPos.length===3&&e.StarPos.every(finite)?e.StarPos:null,distance:finite(e.JumpDist)?e.JumpDist:null,fuelUsed:finite(e.FuelUsed)?e.FuelUsed:null,fuelLeft:finite(e.FuelLevel)?e.FuelLevel:null}
   jumps.push(jump);if(finite(e.FuelUsed)&&e.FuelUsed>0){samples.push(e.FuelUsed);sampleDistances.push(finite(e.JumpDist)&&e.JumpDist>0?e.JumpDist:null)}
   if(previousJump!==null){const sec=(t-previousJump)/1000;if(sec>=15&&sec<=900)intervals.push(sec)}previousJump=Number.isFinite(t)?t:null
  }
  if(['FSDJump','CarrierJump','FuelScoop'].includes(e.event)) { const value=e.event==='FuelScoop'?e.Total:e.FuelLevel;if(finite(value)){fuel=value;fuelTime=e.timestamp} }
  // RefuelAll's Amount is fuel purchased, not the resulting tank level.
  if(e.event==='RefuelAll'&&finite(capacity)){fuel=capacity;fuelTime=e.timestamp}
  if(e.event==='RefuelPartial'&&finite(fuel)&&finite(e.Amount)){fuel+=e.Amount;if(finite(capacity))fuel=Math.min(fuel,capacity);fuelTime=e.timestamp}
  lastEvent=e
 }
 if(finite(status?.Fuel?.FuelMain)&&(!sessionStart||Date.parse(status.timestamp)>=sessionStart)&&(!fuelTime||Date.parse(status.timestamp)>=Date.parse(fuelTime))){fuel=status.Fuel.FuelMain;fuelTime=status.timestamp}
 const age=fuelTime?Math.max(0,(now-Date.parse(fuelTime))/1000):null
 const usableFuel=loaded&&age!==null&&age<=120&&finite(fuel)
 let route=Array.isArray(nav?.Route)?nav.Route:[]
 const navTime=Date.parse(nav?.timestamp)
 if(routeClearTime && (!Number.isFinite(navTime)||routeClearTime>=navTime))route=[]
 const idx=route.findIndex(r=>address!=null&&r.SystemAddress!=null?r.SystemAddress===address:!!system&&r.StarSystem===system)
 const aligned=idx>=0;const legs=aligned?route.slice(idx+1):[]
 let from=aligned?route[idx]:null
 const planned=legs.map((r,i)=>{const d=distance(from?.StarPos,r.StarPos);from=r;return {system:r.StarSystem,star:r.StarClass||null,scoopable:scoopable(r.StarClass),distance:d,position:r.StarPos||null,jump:i+1}})
 const nextScoop=planned.find(r=>r.scoopable===true)||null
 const highFuel=samples.length>=3?Math.max(...samples.slice(-10)):null
 const medianFuel=samples.length>=3?median(samples.slice(-10)):null
 const measuredLegs=sampleDistances.slice(-10).filter(finite)
 const longestObservedLeg=measuredLegs.length>=3?Math.max(...measuredLegs):null
 const reserve=finite(capacity)?capacity*.2:null
 const estimatedJumps=usableFuel&&highFuel&&reserve!==null?Math.max(0,Math.floor((fuel-reserve)/highFuel)):null
 const legsToScoop=nextScoop?planned.slice(0,nextScoop.jump):[]
 const longestLegToScoop=legsToScoop.length&&legsToScoop.every(r=>finite(r.distance))?Math.max(...legsToScoop.map(r=>r.distance)):null
 const unprofiledLegsToScoop=legsToScoop.filter(r=>!finite(r.distance)||longestObservedLeg===null||r.distance>longestObservedLeg+.001).length
 const costToScoop=nextScoop&&highFuel&&unprofiledLegsToScoop===0?nextScoop.jump*highFuel:null
 const cadence=intervals.length>=3?median(intervals.slice(-10)):null
 const eta=aligned&&planned.length===0?0:aligned&&cadence?Math.round(planned.length*cadence):null
 const remainingDistance=aligned&&planned.every(x=>x.distance!==null)?planned.reduce((s,x)=>s+x.distance,0):null
 const averageLeg=remainingDistance!==null&&planned.length?remainingDistance/planned.length:null
 const shortLegProfile=averageLeg!==null&&planned.length>=5&&maxJumpRange>0&&averageLeg/maxJumpRange<.35
 if(shortLegProfile)alerts.push({level:'info',text:`This route averages ${averageLeg.toFixed(1)} ly per jump versus ${maxJumpRange.toFixed(1)} ly recorded maximum range. Check Fastest versus Economical in Elite’s Galaxy Map if you want fewer jumps; verify fuel before changing it.`})
 if(!loaded)alerts.push({level:'info',text:'No active commander session. Travel history is available; current fuel planning is paused.'})
 else if(!usableFuel)alerts.push({level:'warning',text:'Fuel telemetry is missing or older than two minutes. Check the in-game fuel gauge.'})
 if(route.length&&!aligned)alerts.push({level:'warning',text:'Current system does not match the exported route. Replot in Elite before using this plan.'})
 if(hasScoop===false)alerts.push({level:'warning',text:'The recorded loadout has no fuel scoop. Plan station refuelling; scoopable stars alone will not help.'})
 else if(hasScoop===null)alerts.push({level:'info',text:'Fuel-scoop equipment has not been verified from a Loadout event.'})
 else if(scoopEnabled===false)alerts.push({level:'warning',text:'The fuel scoop was disabled in the recorded loadout. Check module power in-game.'})
 if(usableFuel&&reserve!==null&&fuel<=reserve)alerts.push({level:'warning',text:'Reported fuel is at or below the 20% planning reserve. Check a refuelling option before the next jump.'})
 if(aligned&&planned.length&&!nextScoop)alerts.push({level:'warning',text:'No confirmed scoopable primary star remains on this exported route.'})
 if(planned.some(x=>x.scoopable===null))alerts.push({level:'info',text:'Some star classes are unknown. They are not counted as refuelling stops.'})
 if(nextScoop&&highFuel&&unprofiledLegsToScoop>0)alerts.push({level:'warning',text:longestObservedLeg===null?'Recent jumps lack enough paired distance and fuel records to estimate the route to the next scoopable star.':longestLegToScoop===null?'A route leg to the next scoopable star lacks coordinates. Its fuel estimate is withheld.':`The route to the next scoopable star includes a ${longestLegToScoop.toFixed(1)} ly leg, beyond your longest sampled ${longestObservedLeg.toFixed(1)} ly jump. Its fuel estimate is withheld.`})
 if(usableFuel&&costToScoop!==null&&reserve!==null&&fuel-costToScoop<reserve)alerts.push({level:'warning',text:'Recent fuel use suggests reaching the next scoopable star could breach your reserve. This is an estimate, not an FSD range calculation.'})
 let longestGap=0,run=0;for(const r of planned){if(r.scoopable===true){longestGap=Math.max(longestGap,run);run=0}else{run++}}longestGap=Math.max(longestGap,run)
 return {system,position,positionObservedAt,station,ship,loaded,aligned,routeAvailable:route.length>0,destination:route.at(-1)?.StarSystem||null,completedRouteLegs:aligned?idx:null,totalRouteLegs:route.length?route.length-1:null,remainingJumps:aligned?planned.length:null,remainingDistance,route:planned,routeProfile:{averageLeg,maxJumpRange,shortLegProfile},nextScoop,longestGap,fuel:{main:fuel,capacity,ageSeconds:age,usable:usableFuel,hasScoop,scoopEnabled,reserve,highObservedPerJump:highFuel,medianObservedPerJump:medianFuel,sampleCount:Math.min(samples.length,10),longestObservedLeg,longestLegToScoop,unprofiledLegsToScoop,estimatedJumpsAboveReserve:estimatedJumps,costToScoop},timing:{medianSeconds:cadence,sampleCount:Math.min(intervals.length,10),etaSeconds:eta},history:jumps.slice(-200),alerts,lastEvent:lastEvent?.event||null}
}
function createReader(dir){const cache=new Map();return ()=>{
 const names=fs.readdirSync(dir).filter(n=>/^Journal\..*\.log$/.test(n)).sort();const selected=names.slice(-30);
 for(const old of cache.keys())if(!selected.includes(old))cache.delete(old)
 for(const name of selected){const file=path.join(dir,name),st=fs.statSync(file);let c=cache.get(name)
  if(!c||st.size<c.offset){c={offset:0,pending:'',events:[],decoder:new StringDecoder('utf8')};cache.set(name,c)}
  if(st.size>c.offset){const fd=fs.openSync(file,'r');try{const buf=Buffer.alloc(st.size-c.offset);const n=fs.readSync(fd,buf,0,buf.length,c.offset);c.offset+=n;const lines=(c.pending+c.decoder.write(buf.subarray(0,n))).split('\n');c.pending=lines.pop();for(const line of lines){try{const e=JSON.parse(line);if(['LoadGame','Loadout','Shutdown','Location','FSDJump','CarrierJump','FuelScoop','Docked','Undocked','NavRouteClear','RefuelAll','RefuelPartial','Scan','FSSDiscoveryScan','FSSAllBodiesFound','SAAScanComplete','SAASignalsFound','FSSBodySignals','ScanOrganic','CodexEntry','SellExplorationData','MultiSellExplorationData','ShipTargeted','ShipTargetted','ShieldState','HullDamage','UnderAttack','HeatWarning','Died','Bounty','FactionKillBond','CapShipBond','Missions','MissionAccepted','MissionRedirected','MissionCompleted','MissionFailed','MissionAbandoned','MarketBuy','MarketSell'].includes(e.event)){if(e.event==='Scan')c.events.push({event:e.event,timestamp:e.timestamp,StarSystem:e.StarSystem,SystemAddress:e.SystemAddress,BodyName:e.BodyName,BodyID:e.BodyID,Parents:e.Parents,SemiMajorAxis:e.SemiMajorAxis,OrbitalPeriod:e.OrbitalPeriod,Radius:e.Radius,PlanetClass:e.PlanetClass,StarType:e.StarType,DistanceFromArrivalLS:e.DistanceFromArrivalLS,Atmosphere:e.Atmosphere,AtmosphereType:e.AtmosphereType,SurfaceGravity:e.SurfaceGravity,SurfaceTemperature:e.SurfaceTemperature,WasDiscovered:e.WasDiscovered,WasMapped:e.WasMapped,TerraformState:e.TerraformState,Landable:e.Landable});else c.events.push(e)}}catch{}}}finally{fs.closeSync(fd)}}
 }
 let nav=null,status=null;try{nav=JSON.parse(fs.readFileSync(path.join(dir,'NavRoute.json'),'utf8'))}catch{};try{status=JSON.parse(fs.readFileSync(path.join(dir,'Status.json'),'utf8'))}catch{}
 const events=selected.flatMap(n=>cache.get(n).events)
 const coverage={journals:selected.length,totalJournals:names.length,historyLimit:200}
 const journey=derive(events,nav,status),explorer=deriveExplorer(events,coverage)
 explorer.upcoming=journey.aligned?journey.route.slice(0,20).map(r=>({name:r.system,star:r.star,distance:r.distance})):[]
 return {...journey,explorer,operations:{...deriveOperations(events,status),coverage},economy:deriveEconomy(events,coverage),coverage,checkedAt:new Date().toISOString()}
}}
module.exports={derive,scoopable,distance,createReader}
