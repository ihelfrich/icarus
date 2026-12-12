function createTradeLookup(fetchImpl=fetch, now=()=>Date.now()) {
 const cache=new Map(),pending=new Map();let nextAt=0;
 return async function lookup(input){
  const system=String(input.system||'').trim(),commodity=String(input.commodity||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
  const side=input.side==='exports'?'exports':input.side==='imports'?'imports':null;
  const radius=Number(input.radius??30),days=Number(input.days??3),volume=Number(input.volume??100);
  if(!system||system.length>100||/[\x00-\x1f]/.test(system)||!commodity||commodity.length>60||!side||![10,20,30,50,100].includes(radius)||![1,3,7].includes(days)||!Number.isInteger(volume)||volume<1||volume>100000)throw Object.assign(new Error('Invalid trade search'),{status:400});
  const key=JSON.stringify([system.toLowerCase(),commodity,side,radius,days,volume]),old=cache.get(key),t=now();if(old&&t-old.time<300000)return {...old.data,cache:'hit'};
  if(pending.has(key))return pending.get(key);if(t<nextAt)throw Object.assign(new Error('Trade lookup cooldown; retry shortly'),{status:429});nextAt=t+5000;
  const work=(async()=>{
   const url=new URL(`https://api.ardent-insight.com/v2/system/name/${encodeURIComponent(system)}/commodity/name/${commodity}/nearby/${side}`);
   url.searchParams.set('maxDistance',String(radius));url.searchParams.set('maxDaysAgo',String(days));url.searchParams.set('minVolume',String(volume));url.searchParams.set('fleetCarriers','0');
   const response=await fetchImpl(url,{signal:AbortSignal.timeout(7000),redirect:'error',headers:{Accept:'application/json'}});
   if(!response.ok)throw Object.assign(new Error('Ardent returned '+response.status),{status:502});
   const reader=response.body.getReader();let chunks=[],bytes=0;for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2_000_000){await reader.cancel();throw Object.assign(new Error('Trade response too large'),{status:502})}chunks.push(value)}
   const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!Array.isArray(raw))throw Object.assign(new Error('Unexpected trade response'),{status:502});
   const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
   const offers=raw.slice(0,1000).map(r=>({system:r.systemName||null,station:r.stationName||null,type:r.stationType||null,coordinates:[r.systemX,r.systemY,r.systemZ].every(x=>typeof x==='number'&&Number.isFinite(x))?[r.systemX,r.systemY,r.systemZ]:null,distanceLy:num(r.distance),arrivalLs:num(r.distanceToArrival),pad:num(r.maxLandingPadSize),price:num(side==='imports'?r.sellPrice:r.buyPrice),volume:num(side==='imports'?r.demand:r.stock),updatedAt:Number.isFinite(Date.parse(r.updatedAt))?new Date(r.updatedAt).toISOString():null})).filter(r=>r.system&&r.station&&r.price>0&&r.volume>=volume);
   offers.sort((a,b)=>side==='imports'?b.price-a.price:a.price-b.price);
   const data={source:'Ardent API / EDDN community reports',checkedAt:new Date(now()).toISOString(),system,commodity,side,radiusLy:radius,maxDaysAgo:days,minVolume:volume,offers:offers.slice(0,100),truncated:offers.length>100,notice:'Prices are player-submitted observations, not live station quotes. Verify in-game before trading.'};cache.set(key,{time:now(),data});return {...data,cache:'miss'}
  })();pending.set(key,work);try{return await work}finally{pending.delete(key)}
 }
}
module.exports={createTradeLookup}
