function createLookup(fetchImpl=fetch, now=()=>Date.now()) {
 const cache=new Map(), pending=new Map(); let nextRequestAt=0;
 return async function lookup(name) {
  if(typeof name!=='string'||!name.trim()||name.length>100||/[\x00-\x1f]/.test(name))throw Object.assign(new Error('Invalid system name'),{status:400});
  name=name.trim();const key=name.toLowerCase(),old=cache.get(key),time=now();if(old&&time-old.time<600000)return {...old.data,cache:'hit'};
  if(pending.has(key))return pending.get(key);
  if(time<nextRequestAt)throw Object.assign(new Error('EDSM lookup cooldown; retry shortly'),{status:429});nextRequestAt=time+5000;
  const work=(async()=>{
   const url=new URL('https://www.edsm.net/api-v1/system');url.searchParams.set('systemName',name);url.searchParams.set('showCoordinates','1');url.searchParams.set('showPrimaryStar','1');
   const response=await fetchImpl(url,{signal:AbortSignal.timeout(5000),redirect:'error',headers:{Accept:'application/json'}});
   if(!response.ok)throw Object.assign(new Error('EDSM returned '+response.status),{status:502});
   const body=await response.text();if(body.length>65536)throw Object.assign(new Error('EDSM response too large'),{status:502});
   const raw=JSON.parse(body);const known=raw&&typeof raw==='object'&&!Array.isArray(raw)&&raw.name?.toLowerCase()===key;
   const data={source:'EDSM community database',checkedAt:new Date(now()).toISOString(),name,known:!!known,interpretation:known?'Reported to EDSM; this does not say whether you have scanned it.':'No matching EDSM entry returned. This is a candidate to investigate, not proof of an in-game first discovery.',coordinates:known&&raw.coords&&[raw.coords.x,raw.coords.y,raw.coords.z].every(Number.isFinite)?raw.coords:null,primaryStar:known&&raw.primaryStar?{type:raw.primaryStar.type||null,scoopable:raw.primaryStar.isScoopable===true}:null};
   cache.set(key,{time:now(),data});return {...data,cache:'miss'}
  })();pending.set(key,work);try{return await work}finally{pending.delete(key)}
 }
}
module.exports={createLookup}
