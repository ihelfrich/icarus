const services=new Set(['refuel','repair','universal-cartographics','shipyard','outfitting','search-and-rescue','interstellar-factors','material-trader','technology-broker','black-market'])
const dockable=new Set(['Outpost','Orbis','Coriolis','Ocellus','AsteroidBase','SurfaceStation','PlanetaryOutpost','PlanetaryPort','MegaShip'])
const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null
function createLookup(fetchImpl=fetch,now=()=>Date.now()){
  const cache=new Map(),pending=new Map();let nextAt=0
  return async function lookup({system,service='refuel',pad=2}){
    if(typeof system!=='string'||!system.trim()||system.length>100||/[\x00-\x1f]/.test(system)||!services.has(service)||![1,2,3].includes(pad))throw Object.assign(new Error('Invalid port search'),{status:400})
    system=system.trim();const key=JSON.stringify([system.toLowerCase(),service,pad]),t=now(),old=cache.get(key)
    if(old&&t-old.time<120000)return {...old.data,cache:'hit'}
    if(pending.has(key))return pending.get(key)
    if(t<nextAt)throw Object.assign(new Error('Port search cooldown; retry shortly'),{status:429})
    nextAt=t+3000
    const work=(async()=>{
      const url=new URL(`https://api.ardent-insight.com/v2/system/name/${encodeURIComponent(system)}/nearest/${service}`)
      url.searchParams.set('minLandingPadSize',String(pad));url.searchParams.set('fleetCarriers','0')
      const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000),redirect:'error',headers:{Accept:'application/json'}})
      if(!response.ok)throw Object.assign(new Error('Port source returned '+response.status),{status:502})
      const body=await response.text();if(body.length>1_000_000)throw Object.assign(new Error('Port response too large'),{status:502})
      const raw=JSON.parse(body);if(!Array.isArray(raw))throw Object.assign(new Error('Unexpected port response'),{status:502})
      const ports=raw.slice(0,100).filter(r=>r&&typeof r==='object'&&dockable.has(r.stationType)&&typeof r.systemName==='string'&&typeof r.stationName==='string'&&number(r.maxLandingPadSize)>=pad).map(r=>({system:r.systemName,station:r.stationName,type:r.stationType,distanceLy:number(r.distance),arrivalLs:number(r.distanceToArrival),pad:number(r.maxLandingPadSize),updatedAt:Number.isFinite(Date.parse(r.updatedAt))?new Date(r.updatedAt).toISOString():null,coordinates:[r.systemX,r.systemY,r.systemZ].every(x=>typeof x==='number'&&Number.isFinite(x))?[r.systemX,r.systemY,r.systemZ]:null})).sort((a,b)=>(a.distanceLy??Infinity)-(b.distanceLy??Infinity)||(a.arrivalLs??Infinity)-(b.arrivalLs??Infinity)).slice(0,20)
      const data={source:'Ardent API / community station reports',checkedAt:new Date(now()).toISOString(),system,service,minLandingPadSize:pad,ports,notice:'Community station records can be old. Verify station access, pad, services and route in Elite before travel.'}
      cache.set(key,{time:now(),data});return {...data,cache:'miss'}
    })()
    pending.set(key,work);try{return await work}finally{pending.delete(key)}
  }
}
module.exports={createLookup}
