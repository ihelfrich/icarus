(() => {
  'use strict'
  const out=document.getElementById('game-state'),lamp=document.getElementById('game-lamp')
  let timer=null
  async function update(){
    try{
      const r=await fetch('/api/state',{cache:'no-store',signal:AbortSignal.timeout(4000)})
      if(!r.ok)throw Error('offline')
      const d=await r.json(),age=Date.now()-Date.parse(d.status?.timestamp),fresh=d.sessionLoaded&&Number.isFinite(age)&&age>=0&&age<20000
      out.textContent=fresh?'Game status live':d.sessionLoaded?'Game session recorded · status stale':'No active game session'
      lamp.classList.toggle('good',!!fresh)
    }catch{out.textContent='Journal link unavailable';lamp.classList.remove('good')}
    timer=setTimeout(update,10000)
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){clearTimeout(timer);update()}})
  window.addEventListener('pagehide',()=>clearTimeout(timer))
  update()
})()
