const test = require('node:test')
const assert = require('node:assert/strict')
const {createLookup} = require('../src/service/edsm-neighborhood')

test('bounded nearby lookup validates, sorts, caches, and excludes malformed systems', async () => {
  let calls = 0, clock = 100000
  const lookup = createLookup(async url => {
    calls++
    assert.equal(url.hostname, 'www.edsm.net')
    assert.equal(url.pathname, '/api-v1/sphere-systems')
    assert.equal(url.searchParams.get('radius'), '20')
    assert.equal(url.searchParams.get('x'), '10')
    return {ok:true, headers:{get:()=>null}, text:async()=>JSON.stringify([
      {name:'Far', coords:{x:18,y:0,z:0}, primaryStar:{type:'K',isScoopable:true}},
      {name:'Bad position', coords:{x:'12',y:0,z:0}},
      {name:'Near', coords:{x:12,y:0,z:0}, primaryStar:{type:'M',isScoopable:false}},
      {name:'Unknown star', coords:{x:13,y:0,z:0}},
      {name:'Outside', coords:{x:31,y:0,z:0}}
    ])}
  }, () => clock)
  const first = await lookup([10,0,0], 20)
  assert.deepEqual(first.systems.map(x=>x.name), ['Near','Unknown star','Far'])
  assert.deepEqual(first.systems[0].position, [12,0,0])
  assert.equal(first.systems[2].scoopable, true)
  assert.equal(first.systems[1].scoopable, null)
  assert.equal(first.returned, 3)
  assert.equal((await lookup([10,0,0], 20)).cache, 'hit')
  assert.equal(calls, 1)
  assert.match(first.notice, /not proof of first discovery/)
  clock += 600001
  assert.equal((await lookup([10,0,0], 20)).cache, 'miss')
  assert.equal(calls, 2)
  await assert.rejects(lookup([10,0], 20), {status:409})
  await assert.rejects(lookup([10,0,0], 100), {status:400})
})

test('EDSM outage falls back to a bounded, explicitly sampled Spansh neighborhood', async () => {
  let edsmCalls = 0, spanshCalls = 0
  const lookup = createLookup(async url => {
    if(url.hostname === 'www.edsm.net'){edsmCalls++;return {ok:false,status:503}}
    spanshCalls++
    assert.equal(url.hostname,'spansh.co.uk')
    assert.equal(url.pathname,'/api/nearest')
    const right = Number(url.searchParams.get('x')) > 10
    return {ok:true,headers:{get:()=>null},text:async()=>JSON.stringify({system:{name:right?'Right':'Left',x:right?12:8,y:0,z:0}})}
  })
  const result = await lookup([10,0,0],20)
  assert.equal(result.sampled,true)
  assert.equal(result.source,'Spansh nearest-system probes')
  assert.equal(result.successfulProbes,11)
  assert.equal(result.probes,11)
  assert.deepEqual(result.systems.map(x=>x.name),['Left','Right'])
  assert.match(result.notice,/sparse sample/)
  assert.equal(edsmCalls,1)
  assert.equal(spanshCalls,11)
  assert.equal((await lookup([10,0,0],20)).cache,'hit')
  assert.equal(spanshCalls,11)
})

test('oversized EDSM response and failed Spansh probes report an outage', async () => {
  const large = createLookup(async url=>url.hostname === 'www.edsm.net'?{ok:true, headers:{get:()=> '2000001'}}:{ok:false,status:503})
  await assert.rejects(large([0,0,0],20), /EDSM and Spansh/)
  const streamed = createLookup(async url=>url.hostname === 'www.edsm.net'?{ok:true,headers:{get:()=>null},body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2000001));controller.close()}})}:{ok:false,status:503})
  await assert.rejects(streamed([0,0,0],20), /EDSM and Spansh/)
})
