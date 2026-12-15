// One service-owned plan. A tablet writes only the revision it has actually seen.
;(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname),
    base = local ? '/cockpit' : '/api'
  const deck = !!document.querySelector('#viewslot'),
    atlas = !!document.querySelector('#scout-name')
  const host = document.createElement('span')
  host.id = 'expedition'
  const parent = deck
    ? document.querySelector('#guide')
    : document.querySelector('header')
  if (!parent) return
  if (deck) {
    host.setAttribute('compact', '')
    parent.append(host)
  } else {
    parent.style.flexWrap = 'wrap'
    parent.insertBefore(host, parent.lastElementChild)
  }
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML =
    '<link rel="stylesheet" href="/expedition.css"><button id="open" aria-haspopup="dialog">Expedition</button><dialog aria-label="Expedition plan"><div class="tools"><button id="close">Close</button><button id="font" aria-label="Toggle large text">Aa +</button><button id="sync">Refresh</button><small id="stamp"></small></div><div id="notice" role="status"></div><div id="content"></div></dialog>'
  const $ = (id) => root.getElementById(id),
    dialog = root.querySelector('dialog')
  let data,
    tab = 'Here',
    sort = 'Atmosphere',
    selected = null,
    busy = false,
    seq = 0,
    key = '',
    large = localStorage.getItem('expedition-large') === '1'
  const num = (n) => Math.round(n).toLocaleString('en-US'),
    fmt = (t) => (t ? new Date(t).toLocaleString() : 'unknown')
  const escape = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    )
  const button = (text, a, v = '', on = false) =>
    '<button data-a="' +
    a +
    '" data-v="' +
    escape(v) +
    '" aria-pressed="' +
    on +
    '">' +
    escape(text) +
    '</button>'
  const group = (list, a, current) =>
    '<div class="choices">' +
    list.map((v) => button(v, a, v, v === current)).join('') +
    '</div>'
  function size() {
    dialog.classList.toggle('large', large)
    $('font').textContent = large ? 'Aa −' : 'Aa +'
  }
  size()
  $('font').onclick = () => {
    large = !large
    localStorage.setItem('expedition-large', large ? '1' : '0')
    size()
  }
  $('close').onclick = () => dialog.close()
  $('open').onclick = () => {
    dialog.showModal()
    render(true)
    poll()
  }
  $('sync').onclick = () => poll()
  const signal = (b) =>
    b.conflict
      ? 'Reports disagree'
      : b.organic.length
        ? b.organic
            .map(
              (o) =>
                o.species +
                ' · ' +
                o.stage +
                (o.base ? ' · ' + num(o.base) + ' CR base estimate' : ''),
            )
            .join(', ')
        : b.genera.length
          ? b.genera.join(', ') +
            (b.unresolved ? ' · ' + b.unresolved + ' unresolved' : '')
          : b.bio
            ? b.bio + ' biological signal' + (b.bio === 1 ? '' : 's')
            : b.kind
  const gravity = (b) =>
    b.gravity == null ? 'Gravity unknown' : b.gravity.toFixed(3) + ' g'
  const estimates = (b) =>
    b.delta
      ? '+' + num(b.lowDelta) + ' to +' + num(b.delta) + ' CR for mapping'
      : ''
  function targetView(d) {
    const here = tab === 'Here',
      p = d.plan
    let rows = d.targets.filter((b) => (b.system === d.system) === here)
    if (!here || sort === 'Mapping') rows.sort((a, b) => b.rate - a.rate)
    if (here && sort === 'Gravity')
      rows.sort((a, b) => (a.gravity ?? Infinity) - (b.gravity ?? Infinity))
    const b =
      rows.find((x) => x.id === selected) ||
      rows.find((x) => x.id === p.pin?.id) ||
      rows[0]
    let h = here
      ? '<p>' +
        d.scanned +
        ' of ' +
        (d.bodyCount ?? '?') +
        ' bodies resolved · ' +
        rows.filter((x) => x.bio).length +
        ' with biological signals</p>' +
        group(['Atmosphere', 'Gravity', 'Mapping'], 'sort', sort)
      : '<p>Ranked by potential additional mapping credits per minute. Showing ' +
        rows.length +
        ' of ' +
        d.alternatives +
        ' leads from up to 80 recent systems.</p>'
    if (!b)
      return h + '<p>No matching survey leads in the available journals.</p>'
    const pin = b.id === p.pin?.id
    h +=
      '<div class="grid"><section><h3>' +
      escape((here ? '' : b.system + ' · ') + b.name) +
      '</h3><strong>' +
      escape(signal(b)) +
      '</strong><p>' +
      escape(
        [
          b.kind,
          b.atmosphere ?? 'Atmosphere unknown',
          gravity(b),
          num(b.arrivalLs) + ' ls from arrival',
        ]
          .filter(Boolean)
          .join(' · '),
      ) +
      '</p>'
    if (b.atmosphere === '') h += '<p>No atmosphere recorded</p>'
    if (!here)
      h +=
        '<p>' +
        (b.distance == null
          ? 'Distance unknown'
          : b.distance.toFixed(2) + ' ly direct') +
        ' · ' +
        (b.jumps == null
          ? 'Range unknown'
          : b.jumps + ' minimum jumps each way') +
        '. Check the route in Elite.</p>'
    if (b.footfallOpen)
      h += '<p>No prior footfall at scan. A first is unconfirmed.</p>'
    if (b.bioValue)
      h +=
        '<p>Habitat estimate for unresolved signals only · ' +
        num(b.bioValue) +
        ' CR. Verify the genus before landing.</p>'
    if (b.bio && !b.bioValue && !b.organic.length)
      h += '<p>Species and payout unconfirmed.</p>'
    if (b.mapped)
      h +=
        '<p>Mapped · ' +
        num(b.mapValue) +
        ' CR est. ' +
        (b.probes?.efficient == null
          ? 'Efficiency unknown. Lower estimate shown.'
          : b.probes.used + ' probes against ' + b.probes.target + ' target.') +
        '</p>'
    h +=
      '<div class="choices">' +
      (d.editable
        ? button(
            pin ? 'Clear pin' : 'Pin body',
            pin ? 'clear' : 'pin',
            b.id,
            pin,
          )
        : '') +
      button(local ? 'Copy system' : 'Copy to Mac', 'copy', b.system) +
      (atlas && b.position ? button('Show on Atlas', 'atlas', b.id) : '') +
      '</div>'
    if (b.delta) {
      h +=
        '<h4>' +
        estimates(b) +
        '</h4><p>Above the ' +
        num(b.value) +
        ' CR scan. Upper estimate assumes probe efficiency.</p>'
      if (b.minutes)
        h +=
          '<p>' +
          b.minutes.toFixed(1) +
          ' min · up to ' +
          num(b.rate) +
          ' CR/min' +
          (p.hurdle > 0
            ? ' · ' +
              ((b.delta * 60) / p.hurdle).toFixed(1) +
              ' min maximum at your target'
            : '') +
          '</p>'
    }
    h +=
      '<div class="choices"><label>Trip minutes<input type="number" id="minutes" min="1" max="180" placeholder="Auto" value="' +
      (p.minutes ?? '') +
      '"></label><label>Million CR/hr<input type="number" id="hurdle" min="0" max="1000" step=".1" value="' +
      p.hurdle / 1e6 +
      '"></label>' +
      button('Apply', 'apply') +
      '</div><small>Leave minutes blank for automatic timing. Settings apply across targets. Includes return travel and estimated field time. Biology excluded from mapping income.</small></section>'
    h +=
      '<div class="list" aria-label="Targets">' +
      rows
        .map(
          (x) =>
            '<button data-a="select" data-v="' +
            x.id +
            '" aria-pressed="' +
            (x.id === b.id) +
            '"><b>' +
            escape((here ? '' : x.system + ' · ') + x.name) +
            '</b><span>' +
            escape(signal(x)) +
            '</span><small>' +
            escape(
              here
                ? gravity(x) +
                    ' · ' +
                    num(x.arrivalLs) +
                    ' ls' +
                    (x.atmosphere ? ' · ' + x.atmosphere : '')
                : x.rate
                  ? 'Up to ' + num(x.rate) + ' CR/min'
                  : 'No mapping estimate',
            ) +
            '</small></button>',
        )
        .join('') +
      '</div></div>'
    return h
  }
  function logView(d) {
    const f = d.flight,
      c = d.calibration
    let h = '<h3>Probe feedback</h3>'
    for (const m of f.maps)
      h +=
        '<p>' +
        escape(m.body) +
        ' · ' +
        (m.used && m.target
          ? m.used +
            ' used · target ' +
            m.target +
            ' · ' +
            (m.used > m.target ? m.used - m.target + ' over' : 'efficient')
          : 'Target or count unknown') +
        '</p>'
    if (!f.maps.length) h += '<p>Waiting for a completed map.</p>'
    h += '<h3>Your recent pace</h3>'
    for (const [k, label] of Object.entries({
      jump: 'Hyperspace',
      map: 'Scan to map',
      surface: 'Touchdown to liftoff',
      sample: 'First sample to analysis',
    })) {
      const t = f.timing[k]
      h +=
        '<p>' +
        label +
        ' · ' +
        (t.minutes ? t.minutes.toFixed(1) + ' min median' : 'learning') +
        ' · ' +
        t.count +
        ' recorded intervals</p>'
    }
    h +=
      '<p>Automatic estimates use medians after three comparable observations. Defaults allow one minute per jump, an approach based on arrival distance, 1.5 min to map, four to land and leave, and five per signal. Intervals can include other activity.</p>'
    h +=
      '<h3>Receipts</h3><p>' +
      num(f.cartography.receipts) +
      ' CR in recorded cartography receipts · ' +
      f.confirmed +
      ' named first discoveries. Unsold estimate ' +
      num(d.carrying.value) +
      ' CR.</p>'
    for (const x of f.sales)
      h +=
        '<p>' +
        fmt(x.at) +
        ' · ' +
        escape(x.species.join(', ')) +
        ' · ' +
        num(x.amount) +
        ' CR</p>'
    if (!f.sales.length) h += '<p>No organic sale recorded in this history.</p>'
    h +=
      '<h3>Discovery forecasts</h3><p>' +
      c.count +
      ' prospective arrivals. ' +
      (c.count
        ? 'Brier score ' +
          c.brier.toFixed(3) +
          ' · regional baseline ' +
          c.regional.toFixed(3) +
          '. Lower is better.'
        : 'Waiting for a visit after a saved census.') +
      '</p>'
    for (const x of c.bins)
      h +=
        '<p>' +
        x.min +
        '–' +
        (x.min + 20) +
        '% · ' +
        x.n +
        ' visits · ' +
        Math.round(x.forecast * 100) +
        '% predicted · ' +
        Math.round(x.observed * 100) +
        '% untagged</p>'
    return (
      h +
      '<p>Only visited leads with a prior timestamp count. The outcome is an untagged arrival star at scan. Selection limits generalization. A reporting rate of 50% is assumed below five outcomes.</p>'
    )
  }
  function render(force = false) {
    if (!data || !dialog.open) return
    const d = data,
      p = d.plan
    const latest = JSON.stringify([
      d.checkedAt && d.health.reason,
      d.plan,
      d.step,
      d.flight.last,
      d.targets,
      d.calibration,
      d.route,
      d.diagnostics,
    ])
    if (!force && (key === latest || root.activeElement?.tagName === 'INPUT'))
      return
    const focus = root.activeElement,
      scroll = root.querySelector('.list')?.scrollTop || 0
    key = latest
    const f = d.flight
    let html =
      '<h2>' +
      escape(d.system || 'Expedition') +
      '</h2><p>' +
      escape(f.ship || 'Waiting for ship') +
      ' · ' +
      escape(d.health.reason) +
      ' · Last event ' +
      fmt(f.last) +
      '</p>'
    if (d.editable) html += group(d.objectives, 'objective', p.objective)
    html +=
      '<section class="advice"><strong>' +
      escape(d.step.title) +
      '</strong><div>' +
      escape(d.step.text) +
      '</div>' +
      (d.step.copy ? button('Copy destination', 'copy', d.step.copy) : '') +
      '</section>'
    if (d.route)
      html +=
        '<p>Plotted to ' +
        escape(d.route.destination) +
        ' · ' +
        d.route.remaining +
        ' legs</p>'
    if (p.pin)
      html +=
        '<div class="choices">' +
        button(
          'Pinned · ' + p.pin.system + ' ' + p.pin.body,
          'follow',
          p.pin.id,
        ) +
        button('Clear pin', 'clear') +
        '</div>'
    html +=
      '<nav>' +
      group(['Here', 'Return', 'Record', 'Connection'], 'tab', tab) +
      '</nav>'
    if (tab === 'Record') html += logView(d)
    else if (tab === 'Connection')
      html +=
        '<h3>' +
        escape(d.health.reason) +
        '</h3><p>Last location · ' +
        fmt(f.location) +
        '</p><p>Game status · ' +
        fmt(d.health.statusAt) +
        '</p><p>Highball journal · ' +
        escape(d.diagnostics.journal || 'unresolved') +
        '</p><p>Recent settings · ' +
        escape(d.diagnostics.options || 'unresolved') +
        '</p><p>Stored profile · ' +
        escape(d.diagnostics.profile || 'unknown') +
        (d.diagnostics.measured ? '' : ' · unmeasured') +
        '</p><p>Live guidance needs a loaded commander, location and current game status. If the Mac stops responding, reopen the pairing link from Elite Cockpit. The plan stays on the Mac.</p>'
    else html += targetView(d)
    $('content').innerHTML = html
    const list = root.querySelector('.list')
    if (list) list.scrollTop = scroll
    if (focus?.dataset.a)
      Array.from(root.querySelectorAll('[data-a]'))
        .find(
          (x) =>
            x.dataset.a === focus.dataset.a && x.dataset.v === focus.dataset.v,
        )
        ?.focus({ preventScroll: true })
  }
  let fetching=false
  async function poll() {
    if(fetching)return
    fetching=true
    try{await load()}finally{fetching=false}
  }
  async function load() {
    if (busy || document.hidden) return
    const n = ++seq
    try {
      const r = await fetch(base + '/expedition', {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      })
      if (!r.ok)
        throw Error(
          r.status === 401 ? 'Pair again on the Mac' : 'Waiting for the Mac',
        )
      const d = await r.json()
      if (n !== seq) return
      if (data && data.system !== d.system) {
        selected = null
        tab = 'Here'
      }
      const changed=data?.plan.revision!==d.plan.revision||data?.system!==d.system||data?.health.live!==d.health.live
      data = d
      $('open').textContent = deck
        ? 'Plan'
        : d.plan.pin
          ? '◆ ' + d.plan.pin.body
          : 'Expedition'
      $('open').title = d.plan.pin
        ? d.plan.pin.system + ' · ' + d.plan.pin.body
        : 'Open expedition plan'
      $('stamp').textContent =
        'Checked ' + new Date(d.checkedAt).toLocaleTimeString()
      if ($('notice').dataset.offline) {
        $('notice').textContent = ''
        delete $('notice').dataset.offline
      }
      render(changed)
      window.dispatchEvent(new CustomEvent('expedition-state', { detail: d }))
    } catch (e) {
      if (n !== seq) return
      data = null
      key = ''
      $('open').textContent = deck ? 'Plan' : 'Reconnect'
      $('notice').dataset.offline = '1'
      $('notice').textContent = 'Guidance paused · ' + e.message
      $('content').replaceChildren()
      window.dispatchEvent(
        new CustomEvent('expedition-state', { detail: null }),
      )
    }
  }
  async function write(action, value) {
    if (!data || busy) return
    busy = true
    seq++
    try {
      const r = await fetch(base + '/expedition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value, revision: data.plan.revision }),
        signal: AbortSignal.timeout(5000),
      })
      $('notice').textContent = r.ok
        ? 'Saved on Mac'
        : r.status === 409
          ? 'Another screen changed the plan. Review before retrying.'
          : 'Unable to save. Check pairing and values.'
    } catch {
      $('notice').textContent = 'Save unconfirmed. Check the reloaded plan.'
    } finally {
      busy = false
      await poll()
    }
  }
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]')
    if (!b || !data || busy) return
    const { a, v } = b.dataset
    $('notice').textContent = ''
    if (a === 'tab') {
      tab = v
      selected = null
    } else if (a === 'sort') {
      sort = v
      selected = null
    } else if (a === 'select') selected = v
    else if (a === 'follow') {
      selected = v
      tab = data.plan.pin.system === data.system ? 'Here' : 'Return'
    } else if (a === 'apply') {
      if (
        !$('minutes').reportValidity() ||
        !$('hurdle').value ||
        !$('hurdle').reportValidity()
      )
        return
      return write('timing', {
        minutes: $('minutes').value ? Number($('minutes').value) : null,
        hurdle: Math.round(Number($('hurdle').value) * 1e6),
      })
    } else if (a === 'atlas') {
      dialog.close()
      window.dispatchEvent(
        new CustomEvent('expedition-focus', {
          detail: data.targets.find((t) => t.id === v),
        }),
      )
      return
    } else if (a === 'copy') {
      try {
        const r = await fetch(base + '/clipboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: v }),
          signal: AbortSignal.timeout(4500),
        })
        if (!r.ok) throw Error()
        $('notice').textContent = 'Copied on Mac · ' + v
      } catch {
        $('notice').textContent = 'Copy unavailable · ' + v
      }
      return
    } else return write(a, v)
    render(true)
  })
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){seq++;data=null;key='';$('content').replaceChildren();window.dispatchEvent(new CustomEvent('expedition-state',{detail:null}))}
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll()
  })
  window.addEventListener('online', poll)
  poll()
  setInterval(poll, deck ? 3000 : 5000)
})()
