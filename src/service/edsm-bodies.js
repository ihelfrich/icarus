const finite=x=>typeof x==='number'&&Number.isFinite(x)
function createLookup(fetchImpl=fetch,now=()=>Date.now()){
  const cache=new Map(),pending=new Map();let nextAt=0
  return async function lookup(name){
    if(typeof name!=='string'||!name.trim()||name.length>100||/[\x00-\x1f]/.test(name))throw Object.assign(new Error('Invalid system name'),{status:400})
    name=name.trim();const key=name.toLowerCase(),t=now(),old=cache.get(key)
    if(old&&t-old.time<600000)return {...old.data,cache:'hit'}
    if(pending.has(key))return pending.get(key)
    if(t<nextAt)throw Object.assign(new Error('Community body lookup cooldown; retry shortly'),{status:429})
    nextAt=t+5000
    const work=(async()=>{
      const url=new URL('https://www.edsm.net/api-system-v1/bodies');url.searchParams.set('systemName',name)
      const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000),redirect:'error',headers:{Accept:'application/json'}})
      if(!response.ok)throw Object.assign(new Error('EDSM returned '+response.status),{status:502})
      const reader=response.body.getReader(),chunks=[];let size=0
      for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>1_500_000){await reader.cancel();throw Object.assign(new Error('Community body response too large'),{status:502})}chunks.push(value)}
      const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const known=raw&&typeof raw==='object'&&!Array.isArray(raw)&&raw.name?.toLowerCase()===key&&Array.isArray(raw.bodies)
      const bodies=known?raw.bodies.slice(0,300).filter(b=>b&&typeof b.name==='string'&&['Star','Planet'].includes(b.type)).map(b=>({name:b.name,id:Number.isInteger(b.bodyId)?b.bodyId:null,parentId:Number.isInteger(Object.values(b.parents?.[0]||{})[0])?Object.values(b.parents[0])[0]:null,isStar:b.type==='Star',class:b.subType||null,orbitalRadiusM:finite(b.semiMajorAxis)?b.semiMajorAxis*149597870700:null,orbitalPeriodS:finite(b.orbitalPeriod)?b.orbitalPeriod*86400:null,distanceLs:finite(b.distanceToArrival)?b.distanceToArrival:null,landable:b.isLandable===true,terraformable:b.terraformingState==='Candidate for terraforming',temperature:finite(b.surfaceTemperature)?b.surfaceTemperature:null,updatedAt:typeof b.updateTime==='string'?b.updateTime:null,source:'EDSM'})):[]
      const data={source:'EDSM community body reports',checkedAt:new Date(now()).toISOString(),system:name,known:!!known,reportedBodyCount:known&&Number.isInteger(raw.bodyCount)?raw.bodyCount:null,bodies,notice:'Community bodies are reports, not your scans. Missing bodies do not prove a system is unexplored; journal data remains separate.'}
      cache.set(key,{time:now(),data});return {...data,cache:'miss'}
    })()
    pending.set(key,work);try{return await work}finally{pending.delete(key)}
  }
}
module.exports={createLookup}
