(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = x => typeof x === 'number' && Number.isFinite(x) ? new Intl.NumberFormat(undefined,{maximumFractionDigits:0}).format(x) : '—'
  function item(parent, title, detail) {
    const row=document.createElement('div');row.className='survey-item';row.textContent=title
    if(detail){const sub=document.createElement('span');sub.textContent=detail;row.append(sub)}
    parent.append(row)
  }
  function render(d) {
    const s=d.currentSurvey
    $('survey-system').textContent=s?.name||'Awaiting system position'
    $('survey-time').textContent=s?.lastSurveyAt ? `LAST SURVEY ${new Date(s.lastSurveyAt).toLocaleTimeString()}` : 'NO SURVEY EVENTS YET'
    $('survey-fss').textContent=s?.allBodiesFound ? 'Complete' : s?.fssProgress == null ? '—' : `${Math.round(s.fssProgress*100)}%`
    $('survey-fss-note').textContent=s?.allBodiesFound ? 'Elite reported all bodies found' : s?.bodyCount == null ? 'Honk/FSS not recorded' : `${s.scanned} scanned · ${s.bodyCount} bodies reported`
    $('survey-map').textContent=fmt(s?.mapped)
    $('survey-map-note').textContent='Bodies mapped in available journal'
    $('survey-bio').textContent=fmt(s?.biologicalSignals)
    $('survey-bio-note').textContent='Signals reported on surveyed bodies'
    $('survey-organic').textContent=fmt(s?.organicAnalysed)
    $('survey-organic-note').textContent=`${s?.organics?.length||0} species with recorded sample stages`
    const targets=$('survey-targets'),bio=$('survey-biology');targets.replaceChildren();bio.replaceChildren()
    if(!s?.priority?.length)targets.textContent='No water, Earth-like, ammonia, or terraformable worlds in recorded scans.'
    else for(const b of s.priority){item(targets,b.name,[b.reason,b.mapped?'Mapped':'Mapping not recorded',b.distanceLs==null?null:`${fmt(b.distanceLs)} ls`].filter(Boolean).join(' · '))}
    const signalBodies=(s?.signals||[]).filter(x=>x.bio>0).slice(0,6)
    for(const x of signalBodies)item(bio,x.name,`${x.bio} biological signal${x.bio===1?'':'s'} reported`)
    for(const x of (s?.organics||[]).slice(-6))item(bio,x.species,`${x.genus||'Genus unknown'} · ${x.stage||'Stage unknown'}${x.bodyId==null?'':` · body ${x.bodyId}`}`)
    if(!bio.children.length)bio.textContent='No biological signals or organic samples recorded here.'
  }
  window.addEventListener('elite:explorer',e=>render(e.detail))
})()
