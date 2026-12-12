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
    const directive=$('survey-directive'), directiveNote=$('survey-directive-note'), steps=$('survey-steps')
    const progress=s?.allBodiesFound ? 100 : typeof s?.fssProgress==='number' ? Math.max(0,Math.min(100,Math.round(s.fssProgress*100))) : 0
    $('survey-progress').style.setProperty('--progress',`${progress}%`)
    $('survey-progress-value').textContent=s?.allBodiesFound?'✓':s?.fssProgress==null?'?':`${progress}%`
    steps.replaceChildren()
    const openWorlds=(s?.priority||[]).filter(b=>!b.mapped)
    const bioWorlds=(s?.signals||[]).filter(x=>x.bio>0)
    if(!s){directive.textContent='Awaiting a system';directiveNote.textContent='Load your commander to start a survey brief.';item(steps,'Open Elite and load your commander','The journal will provide the first system record.')}
    else if(!s.allBodiesFound && s.fssProgress!=null && s.fssProgress<1){directive.textContent='Finish the stellar census';directiveNote.textContent='The last FSS report is incomplete. Resolve remaining signals in Elite before deciding what to map.';item(steps,'Resume the FSS',`${progress}% recorded in the latest discovery scan`)}
    else if(!s.allBodiesFound && s.fssProgress==null){directive.textContent='Start with a discovery scan';directiveNote.textContent='The journal has no FSS completion report for this system.';item(steps,'Honk, then open the FSS','Your scan will establish the system baseline.')}
    else if(openWorlds.length){directive.textContent='Map the strongest leads';directiveNote.textContent='These notable worlds have no mapping event in the available journal. Confirm their current state in Elite.'}
    else if(bioWorlds.length){directive.textContent='Investigate life signals';directiveNote.textContent='Biological signals are recorded. Use Elite’s surface scanner to locate sites.'}
    else{directive.textContent='Survey clear in this record';directiveNote.textContent='No notable unmapped world or biological signal appears in the available scans. Choose the next system in Elite.'}
    for(const b of openWorlds.slice(0,2))item(steps,`Map ${b.name}`,[b.reason,b.distanceLs==null?null:`${fmt(b.distanceLs)} ls from arrival`].filter(Boolean).join(' · '))
    for(const b of bioWorlds.slice(0,2))item(steps,`Inspect ${b.name}`,`${b.bio} biological signal${b.bio===1?'':'s'} recorded`)
    if(!steps.children.length&&s)item(steps,'Review the next system','Use Stellar Atlas to choose a route; plot and fly in Elite.')
    $('survey-system').textContent=s?.name||'Awaiting system position'
    $('survey-time').textContent=s?.lastSurveyAt ? `LAST SURVEY ${new Date(s.lastSurveyAt).toLocaleTimeString()}` : 'NO SURVEY EVENTS YET'
    $('survey-fss').textContent=s?.allBodiesFound ? 'Complete' : s?.fssProgress == null ? '—' : `${Math.round(s.fssProgress*100)}%`
    $('survey-fss-note').textContent=s?.allBodiesFound ? 'Elite reported all bodies found' : s?.bodyCount == null ? 'Honk/FSS not recorded' : `${s.scanned} scanned · ${s.bodyCount} bodies reported`
    $('survey-map').textContent=fmt(s?.mapped)
    $('survey-map-note').textContent='Your SAA mapping events in available journal'
    $('survey-bio').textContent=fmt(s?.biologicalSignals)
    $('survey-bio-note').textContent='Signals reported on surveyed bodies'
    $('survey-organic').textContent=fmt(s?.organicAnalysed)
    $('survey-organic-note').textContent=`${s?.organics?.length||0} species with recorded sample stages`
    const targets=$('survey-targets'),bio=$('survey-biology');targets.replaceChildren();bio.replaceChildren()
    if(!s?.priority?.length)targets.textContent=s?.allBodiesFound?'No water, Earth-like, ammonia, or terraformable worlds recorded here.':'No high-value world in scans so far. Finish the FSS before ruling one out.'
    else for(const b of s.priority){item(targets,b.name,[b.reason,b.mappedByCommander?'Mapped in your journal':b.mappedPrior?'Already mapped at scan':'Mapping not recorded',b.distanceLs==null?null:`${fmt(b.distanceLs)} ls`].filter(Boolean).join(' · '))}
    const signalBodies=(s?.signals||[]).filter(x=>x.bio>0).slice(0,6)
    for(const x of signalBodies)item(bio,x.name,`${x.bio} biological signal${x.bio===1?'':'s'} reported`)
    for(const x of (s?.organics||[]).slice(-6))item(bio,x.species,`${x.genus||'Genus unknown'} · ${x.stage||'Stage unknown'}${x.bodyId==null?'':` · body ${x.bodyId}`}`)
    if(!bio.children.length)bio.textContent='No biological signals or organic samples recorded here.'
  }
  window.addEventListener('elite:explorer',e=>render(e.detail))
})()
