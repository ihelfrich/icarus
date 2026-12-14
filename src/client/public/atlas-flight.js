// Flight layer for the Stellar Atlas: the map follows the ship as it jumps, and an arrival brief opens when
// the ship drops into a new system. Loaded before atlas.js, which calls window.AtlasFlight(api) and then
// feeds every journal update to onData.
window.AtlasFlight = function (api) {
'use strict';
const {el, set, format, reportAge} = api;
const PADS = {1: 'S', 2: 'M', 3: 'L'};
let lastSystem, briefFor = null, retry = null;

const credits = v => v >= 1e6 ? `≈${(v / 1e6).toFixed(1)}M cr` : `≈${Math.round(v / 1000)}k cr`;
const ls = v => v == null ? 'distance unknown' : `${Intl.NumberFormat().format(Math.round(v))} ls`;

function row(label, text, extra) {
  const r = set('div'); r.className = 'brief-row';
  r.append(set('span', label), set('p', text));
  if (extra) r.lastChild.append(extra);
  return r;
}

function render(b) {
  const body = el('brief-body'); body.replaceChildren();
  el('brief-system').textContent = b.system;
  el('brief-kicker').textContent = b.loaded ? 'ARRIVAL BRIEF' : 'SYSTEM BRIEF · LAST RECORDED';
  body.append(row('STAR', b.star ? `${b.star.class} · ${b.star.scoopable ? 'scoopable' : 'not scoopable'}` : 'No community report of the star'));
  if (b.fuel) body.append(row('FUEL', `${format(b.fuel.main)}${b.fuel.capacity ? ' / ' + format(b.fuel.capacity) : ''} t${b.fuel.hasScoop === false ? ' · no scoop fitted' : ''}`));
  if (!b.bodies) body.append(row('BODIES', 'Body reports unavailable right now. Trying again shortly.'));
  else if (!b.bodies.known) body.append(row('BODIES', 'No community reports for this system. Honk and see what is here.'));
  else {
    const worth = b.bodies.worth;
    body.append(row('BODIES', `${b.bodies.reported} reported${worth.length ? ` · ${credits(b.bodies.estimatedValue)} worth mapping` : ' · nothing of high value reported'}`));
    if (worth.length) {
      const list = set('ol'); list.className = 'brief-worth';
      for (const w of worth) {
        const li = set('li');
        li.append(set('b', w.short), set('span', w.reason), set('em', `${ls(w.distanceLs)}${w.far ? ', far' : ''} · ${credits(w.value)}`));
        if (w.far) li.className = 'far';
        list.append(li);
      }
      body.append(list);
    }
  }
  const ports = b.ports.map(p => `${p.name} (${PADS[p.pad] || '?'} pad, market ${reportAge(p.updatedAt)})`);
  const carriers = b.carriers ? `${b.carriers} fleet carrier${b.carriers > 1 ? 's' : ''}` : '';
  if (b.docked) body.append(row('DOCKED', b.docked));
  body.append(row('PORTS', ports.length ? ports.slice(0, 3).join(' · ') + (ports.length > 3 ? ` · ${ports.length - 3} more` : '') + (carriers ? ` · ${carriers}` : '') : carriers || 'No ports on record here'));
  body.append(row('TRAFFIC', `${b.lanes.count ? `${b.lanes.count} lane${b.lanes.count > 1 ? 's' : ''}` : 'No lanes'} within ${b.lanes.radiusLy} ly${b.lanes.neutron ? ` · neutron lane ${format(b.lanes.neutron.distanceLy)} ly away` : ''}`));
  if (b.next) body.append(row('NEXT', `${b.next.system}${b.next.distance != null ? ' · ' + format(b.next.distance) + ' ly' : ''}${b.next.scoopable === true ? ' · scoopable' : b.next.scoopable === false ? ' · not scoopable' : ''}${b.next.remainingJumps ? ` · ${b.next.remainingJumps} jumps to ${b.next.destination || 'destination'}` : ''}`));
  el('brief-note').textContent = b.notice;
}

async function loadBrief(open) {
  clearTimeout(retry);
  if (open) { el('brief').hidden = false; el('brief-system').textContent = api.data().system || 'Position unknown'; el('brief-body').replaceChildren(set('p', 'Reading the system…')); }
  try {
    const r = await fetch(api.remotePath('arrival-brief'), {cache: 'no-store', signal: AbortSignal.timeout(13000)});
    const b = await r.json(); if (!r.ok) throw Error(b.error || 'Brief unavailable');
    briefFor = b.system; render(b);
    if (!b.bodies && !el('brief').hidden) retry = setTimeout(() => loadBrief(false), 6500);
  } catch (e) { el('brief-body').replaceChildren(set('p', e.message === 'No recorded system position' ? 'No recorded position yet. Enter the game to record one.' : 'The brief is unavailable right now.')); }
}

function onData(d) {
  const system = d.system || null;
  if (lastSystem === undefined) { lastSystem = system; return; }
  if (system === lastSystem) return;
  lastSystem = system;
  if (!system) return;
  if (el('followShip').checked && Array.isArray(d.position)) api.follow(d.position);
  loadBrief(true);
}

el('briefOpen').addEventListener('click', () => { if (el('brief').hidden || briefFor !== api.data().system) loadBrief(true); else el('brief').hidden = true; });
el('brief-close').addEventListener('click', () => { el('brief').hidden = true; clearTimeout(retry); });
el('followShip').addEventListener('change', () => { const p = api.data().position; if (el('followShip').checked && Array.isArray(p)) api.follow(p); });

return {onData};
};
