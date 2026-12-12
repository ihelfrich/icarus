(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const fmt = value => Number.isFinite(value) ? Math.round(value).toLocaleString() : '—'
  const node = (tag, value, className) => {
    const element = document.createElement(tag)
    if (value != null) element.textContent = value
    if (className) element.className = className
    return element
  }
  let data = null, filter = 'all'
  function render () {
    if (!data) return
    const combat = data.combat || {}, patrols = combat.patrols || [], awards = combat.recentAwards || []
    const coverage = data.coverage
    $('hunt-scope').textContent = coverage ? `${coverage.journals} OF ${coverage.totalJournals} JOURNALS` : 'AVAILABLE JOURNAL'
    $('hunt-note').textContent = `${coverage ? `Showing the latest ${coverage.journals} of ${coverage.totalJournals} journal files. ` : ''}Awards are earned credits, not vouchers redeemed or net profit. A matching faction does not prove mission progress; check the in-game mission and legal status.`
    const patrolList = $('hunt-patrol-list'); patrolList.replaceChildren()
    if (!patrols.length) patrolList.append(node('p', 'No bounty or combat-bond awards appear in the available journal. The current system cannot be ranked from this record.', 'hunt-empty'))
    else {
      const max = Math.max(1, ...patrols.map(row => row.total))
      for (const row of patrols) {
        const card = node('div', null, 'hunt-patrol'); card.setAttribute('role', 'listitem')
        const top = node('div', null, 'hunt-patrol-top')
        top.append(node('strong', row.system || 'System not recorded'), node('b', `${fmt(row.total)} cr`))
        const track = node('div', null, 'hunt-track')
        track.setAttribute('role', 'img')
        track.setAttribute('aria-label', `${fmt(row.bounties)} credits in bounties and ${fmt(row.bonds)} credits in combat bonds`)
        const bounty = node('i', null, 'hunt-bounty'), bond = node('i', null, 'hunt-bond')
        bounty.style.width = `${Math.max(0, row.bounties / max * 100)}%`
        bond.style.width = `${Math.max(0, row.bonds / max * 100)}%`
        track.append(bounty, bond)
        const events = row.bountyEvents + row.bondEvents
        const sub = node('small', `${events} award event${events === 1 ? '' : 's'} · ${row.bountyEvents} bounty · ${row.bondEvents} bond${row.bondEvents === 1 ? '' : 's'}${row.victimFactions?.length ? ` · victim factions: ${row.victimFactions.join(', ')}` : ''}`)
        card.append(top, track, sub); patrolList.append(card)
      }
    }
    const awardList = $('hunt-award-list'); awardList.replaceChildren()
    const shown = awards.filter(row => filter === 'all' || (filter === 'bounty' ? row.type === 'bounty' : row.type !== 'bounty'))
    if (!shown.length) awardList.append(node('p', awards.length ? 'No awards of this type appear in the recent journal trace.' : 'No recent combat awards. This list fills from Bounty and combat-bond journal events.', 'hunt-empty'))
    else for (const row of shown) {
      const item = node('div', null, `hunt-award ${row.type === 'bounty' ? 'bounty' : 'bond'}`); item.setAttribute('role', 'listitem')
      const head = node('div', null, 'hunt-award-head')
      head.append(node('span', row.type === 'bounty' ? 'BOUNTY' : row.type === 'capital bond' ? 'CAPITAL BOND' : 'COMBAT BOND'), node('strong', `${fmt(row.credits)} cr`))
      const where = node('div', row.system || 'System not recorded', 'hunt-award-system')
      const detail = [row.victimFaction ? `Victim faction: ${row.victimFaction}` : null, row.target ? `Target: ${String(row.target).replace(/_/g, ' ')}` : null, row.sharedWithOthers ? `Shared with ${row.sharedWithOthers}` : null].filter(Boolean).join(' · ')
      if (detail) item.append(head, where, node('small', detail))
      else item.append(head, where)
      if (row.timestamp && Number.isFinite(Date.parse(row.timestamp))) item.append(node('time', new Date(row.timestamp).toLocaleString()))
      awardList.append(item)
    }
  }
  for (const button of document.querySelectorAll('[data-award-filter]')) button.addEventListener('click', () => {
    filter = button.dataset.awardFilter
    for (const option of document.querySelectorAll('[data-award-filter]')) option.setAttribute('aria-pressed', String(option.dataset.awardFilter === filter))
    render()
  })
  window.addEventListener('elite:operations', event => { data = event.detail; render() })
})()
