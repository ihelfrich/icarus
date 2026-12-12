(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = number => typeof number === 'number' && Number.isFinite(number) ? new Intl.NumberFormat(undefined,{maximumFractionDigits:0}).format(number) : '—'
  function render(data) {
    const p = data.prospecting
    if (!p) return
    $('prospect-range').textContent = p.currentDistanceFromSol === null ? '—' : `${fmt(p.currentDistanceFromSol)} ly`
    $('prospect-sample').textContent = `${p.recentCandidateSystems} / ${p.recentSurveyed}`
    $('prospect-yield').textContent = p.recentSurveyed >= 3 ? `${Math.round(p.recentRate * 100)}%` : '—'
    $('prospect-sample-note').textContent = `${p.surveyedSystems} surveyed systems in available journals; recent sample capped at 20.`
    $('prospect-yield-note').textContent = p.recentSurveyed < 3 ? 'Survey at least three systems before reading a local rate.' : 'Share of recently surveyed systems with an unclaimed body at scan time.'
    const box = $('prospect-boxels'); box.replaceChildren()
    if (!p.boxels.length) { const empty=document.createElement('p');empty.className='prospect-empty';empty.textContent='No procedural cluster has two surveyed systems yet. Survey nearby systems to build local evidence.';box.append(empty) }
    else for (const cluster of p.boxels) {
      const row=document.createElement('div');row.className='prospect-box'
      const title=document.createElement('strong');title.textContent=cluster.name
      const sub=document.createElement('small');sub.textContent=`${cluster.systemsWithCandidates} of ${cluster.surveyed} systems with an unclaimed body · ${cluster.candidateBodies} candidate bodies`
      row.append(title,sub);box.append(row)
    }
    const advice = p.recentSurveyed < 3 ? 'Keep surveying. A few FSS scans give this desk a local baseline; the galaxy map remains the place to choose the next system.' : p.recentSurveyed >= 5 && p.recentRate >= .5 ? 'This recent sample has produced unclaimed bodies. Try short side branches while preserving a fuel-safe route, and verify each body in Elite.' : p.recentSurveyed >= 10 && p.recentRate < .1 ? 'Few recently surveyed systems contained unclaimed bodies. A lateral detour or a different region may be more promising; this is only a local sample.' : 'Compare side branches in the galaxy map. The observed rate will update as your scans accumulate.'
    $('prospect-advice').textContent=advice
  }
  window.addEventListener('elite:explorer',event=>render(event.detail))
})()
