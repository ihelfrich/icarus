'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const {nextStep, createGuideHandler} = require('../src/service/guide')

const body = (name, extra = {}) => ({name: `Sol ${name}`, kind: 'Icy body', isStar: false, terraformable: false, landable: false, first: false, mapped: false, value: 1000, mapValue: 3000, worthMapping: false, arrivalLs: 100, bio: 0, geo: 0, footfallOpen: false, species: [], bioValue: 0, ...extra})
const pilot = (extra = {}) => ({system: 'Sol', verdict: 'visited', bodyCount: 3, scanned: 3, remaining: 0, bodies: [], next: null, carrying: {systems: 0, bodies: 0, firsts: 0, value: 0}, record: {tested: 0, untouched: 0}, ...extra})
const census = (run, system = 'Sol') => ({system, unseen: run.length, run})
const stop = (name, odds, reach = 'certain') => ({names: [name], odds, reach, stars: 'Mostly red dwarfs', hopLy: 20})

test('with no system on record the guide waits for the game', () => {
  assert.equal(nextStep({copilot: pilot({system: null})}).kind, 'wait')
})

test('a system whose bodies are not counted yet asks for the discovery scanner', () => {
  const s = nextStep({copilot: pilot({bodyCount: null, scanned: 0, remaining: null, verdict: 'unknown'})})
  assert.equal(s.kind, 'honk'); assert.match(s.title, /discovery scanner/i)
})

test('unresolved bodies come before anything else, and an untouched system says so', () => {
  const s = nextStep({copilot: pilot({verdict: 'untouched', bodyCount: 9, scanned: 1, remaining: 8}), census: census([stop('Next One', 40)])})
  assert.equal(s.kind, 'scan'); assert.equal(s.level, 'untouched'); assert.match(s.title, /8 bodies/); assert.match(s.text, /first discovery/i)
})

test('bodies worth mapping are named richest first, without the system prefix', () => {
  const s = nextStep({copilot: pilot({bodies: [body('A 2', {worthMapping: true, mapValue: 200000}), body('A 1', {worthMapping: true, mapValue: 900000, terraformable: true}), body('A 3', {worthMapping: true, mapped: true, mapValue: 5e6})]})})
  assert.equal(s.kind, 'map'); assert.equal(s.title, 'Map A 1'); assert.match(s.text, /900,000/)
  assert.deepEqual(s.items.map(i => i.name), ['A 1', 'A 2'], 'a mapped body is left out')
})

test('with the system finished the guide names the best unseen system, a certain one-jump stop first', () => {
  const s = nextStep({copilot: pilot(), census: census([stop('Far Odds', 60, 'possible'), stop('Near Low', 20), stop('Near High', 35)])})
  assert.equal(s.kind, 'jump'); assert.equal(s.title, 'Plot to Near High'); assert.equal(s.copy, 'Near High'); assert.match(s.text, /35%/); assert.match(s.text, /one jump/i)
  assert.deepEqual(s.items.map(i => i.name), ['Near Low', 'Far Odds'])
})

test('thin odds are said plainly and point to the frontier map', () => {
  const s = nextStep({copilot: pilot(), census: census([stop('Meh', 6)])})
  assert.equal(s.kind, 'jump'); assert.match(s.text, /Best odds/)
})

test('a census for another system is ignored and the plotted route is offered while it loads', () => {
  const s = nextStep({copilot: pilot({next: {name: 'Route Star', starClass: 'K', jumpsLeft: 3}}), census: census([stop('Old', 50)], 'Elsewhere'), pending: true})
  assert.equal(s.kind, 'route'); assert.equal(s.copy, 'Route Star'); assert.match(s.text, /unseen systems/i)
  assert.equal(nextStep({copilot: pilot(), pending: true}).kind, 'survey')
  assert.equal(nextStep({copilot: pilot(), census: census([])}).kind, 'frontier', 'nothing unseen nearby sends you to the frontier map')
})

test('landing targets and unsold data ride along as notes', () => {
  const s = nextStep({copilot: pilot({carrying: {systems: 4, bodies: 20, firsts: 3, value: 2400000}, bodies: [body('B 1', {landable: true, bio: 2, bioValue: 19e6, footfallOpen: true})]}), census: census([stop('X', 30)])})
  assert.equal(s.kind, 'jump')
  assert.ok(s.notes.some(n => /B 1/.test(n.text) && /2 biological signals/.test(n.text) && /footfall/i.test(n.text)))
  assert.ok(s.notes.some(n => n.kind === 'warn' && /3 first discoveries/.test(n.text) && /sell/i.test(n.text)))
})

test('the handler runs one census per system in the background and never blocks on it', async () => {
  let system = 'Sol', calls = 0, release
  const handler = createGuideHandler({
    read: () => pilot({system}), journeyReader: () => ({system, position: [0, 0, 0], routeProfile: {maxJumpRange: 50}}),
    census: async ({system: from}) => { calls++; await new Promise(r => { release = r }); return census([stop('Found', 44)], from) }})
  const get = () => new Promise(resolve => { const res = {headers: {}, setHeader(k, v) { this.headers[k] = v }, end(b) { resolve(JSON.parse(b)) }}; handler({url: '/cockpit/guide', method: 'GET'}, res, () => resolve(null)) })
  const first = await get(); assert.equal(first.step.kind, 'survey'); assert.equal(first.system, 'Sol')
  await get(); assert.equal(calls, 1, 'a second poll does not start a second census')
  release(); await new Promise(r => setImmediate(r))
  const ready = await get(); assert.equal(ready.step.kind, 'jump'); assert.equal(ready.step.copy, 'Found')
  system = 'Vega'; const moved = await get(); assert.equal(moved.step.kind, 'survey'); assert.equal(calls, 2)
})
