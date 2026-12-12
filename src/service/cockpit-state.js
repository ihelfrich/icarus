const fs = require('fs')
const path = require('path')
let stamp = ''; let journal = {}
function readState(dir) {
  const files = fs.readdirSync(dir).filter(n => /^Journal\..*\.log$/.test(n)).sort()
  const latest = files.at(-1)
  if (latest) {
    const file = path.join(dir, latest); const stat = fs.statSync(file); const key = `${latest}:${stat.size}:${stat.mtimeMs}`
    if (key !== stamp) {
      let next = {sessionLoaded:false}
      const lines = fs.readFileSync(file,'utf8').split('\n')
      for (const line of lines) {
        let e; try { e = JSON.parse(line) } catch { continue }
        next.lastEvent=e.event; next.lastEventTime=e.timestamp
        if(e.event==='LoadGame') next.sessionLoaded=true
        if(e.event==='Shutdown') next.sessionLoaded=false
        if(['Location','FSDJump','CarrierJump'].includes(e.event)) {next.system=e.StarSystem;next.coordinates=e.StarPos}
        if(e.event==='Loadout') {next.ship=e.Ship;next.shipName=e.ShipName;next.cargoCapacity=e.CargoCapacity;next.rebuy=e.Rebuy}
        if(e.event==='LoadGame') next.ship=e.Ship
        if(e.event==='Docked') next.station=e.StationName
        if(['Undocked','FSDJump'].includes(e.event)) next.station=null
      }
      journal=next;stamp=key
    }
  }
  let status = null;let statusError=null
  try {status=JSON.parse(fs.readFileSync(path.join(dir,'Status.json'),'utf8'))} catch(e) {statusError='Status file unavailable or being written'}
  let route=[];try {route=JSON.parse(fs.readFileSync(path.join(dir,'NavRoute.json'),'utf8')).Route || []}catch{}
  let profile=null;try{profile=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../performance.json'),'utf8'))}catch{}
  return {...journal,status,statusError,route,profile,checkedAt:new Date().toISOString()}
}
module.exports = (dir) => (req,res,next) => {
 if(req.url.split('?')[0]!=='/cockpit/state') return next()
 if(req.method!=='GET') {res.writeHead(405);return res.end()}
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store')
 try {res.end(JSON.stringify(readState(dir)))}catch(e){res.statusCode=503;res.end(JSON.stringify({error:'Cannot read Elite telemetry'}))}
}
