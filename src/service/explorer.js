function deriveExplorer(events, coverage={}) {
  let fid=null,current=null,systems=new Map(),sold=new Set();
  function system(name,address){const key=address!=null?String(address):name;if(!key)return null;if(!systems.has(key))systems.set(key,{name:name||'Unknown system',address:address??null,arrivedAt:null,bodyCount:null,allBodiesFound:false,scanned:new Map(),mapped:new Set(),soldDiscoveries:0});return systems.get(key)}
  for(const e of events){
    if(e.event==='LoadGame'&&e.FID){if(fid&&fid!==e.FID){systems=new Map();sold=new Set();current=null}fid=e.FID}
    if(['Location','FSDJump','CarrierJump'].includes(e.event)){current=system(e.StarSystem,e.SystemAddress);if(current&&e.event==='FSDJump')current.arrivedAt=e.timestamp}
    if(e.event==='FSSDiscoveryScan'){const s=system(e.SystemName||current?.name,e.SystemAddress??current?.address);if(s&&Number.isInteger(e.BodyCount))s.bodyCount=e.BodyCount}
    if(e.event==='FSSAllBodiesFound'){const s=system(e.SystemName||current?.name,e.SystemAddress??current?.address);if(s)s.allBodiesFound=true}
    if(e.event==='Scan'){const s=system(e.StarSystem||current?.name,e.SystemAddress??current?.address);if(s&&e.BodyName){const old=s.scanned.get(e.BodyName)||{};s.scanned.set(e.BodyName,{name:e.BodyName,class:e.PlanetClass||e.StarType||old.class||null,wasDiscovered:typeof e.WasDiscovered==='boolean'?e.WasDiscovered:old.wasDiscovered??null,wasMapped:typeof e.WasMapped==='boolean'?e.WasMapped:old.wasMapped??null,terraformable:e.TerraformState==='Terraformable'||old.terraformable===true,landable:e.Landable===true||old.landable===true})}}
    if(e.event==='SAAScanComplete'){const s=system(null,e.SystemAddress??current?.address);if(s&&e.BodyName)s.mapped.add(e.BodyName)}
    if(e.event==='SellExplorationData'&&Array.isArray(e.Discovered))for(const name of e.Discovered)sold.add(name)
    if(e.event==='MultiSellExplorationData'&&Array.isArray(e.Discovered))for(const item of e.Discovered){if(typeof item==='string')sold.add(item)}
  }
  const rows=[...systems.values()].map(s=>{
    const bodies=[...s.scanned.values()];const candidates=bodies.filter(b=>b.wasDiscovered===false);const confirmed=bodies.filter(b=>sold.has(b.name));
    return {name:s.name,address:s.address,arrivedAt:s.arrivedAt,bodyCount:s.bodyCount,allBodiesFound:s.allBodiesFound,scanned:bodies.length,mapped:s.mapped.size,candidates:candidates.length,confirmed:confirmed.length,highlights:bodies.filter(b=>b.terraformable||b.wasDiscovered===false||b.wasMapped===false).slice(0,25)}
  }).reverse();
  return {current:current?.name||null,systems:rows.slice(0,100),totals:{visited:rows.length,scanned:rows.reduce((n,s)=>n+s.scanned,0),candidates:rows.reduce((n,s)=>n+s.candidates,0),confirmed:rows.reduce((n,s)=>n+s.confirmed,0)},coverage,claim:'WasDiscovered:false means no prior sale was recorded at scan time. First discovery credit is confirmed only when the journal reports it at sale. Community database absence cannot prove an in-game first discovery.'}
}
module.exports={deriveExplorer}
