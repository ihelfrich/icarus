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

test('large responses and upstream outages fail without claiming an empty neighborhood', async () => {
  const large = createLookup(async()=>({ok:true, headers:{get:()=> '2000001'}}))
  await assert.rejects(large([0,0,0],20), /too large/)
  const down = createLookup(async()=>({ok:false,status:503,headers:{get:()=>null}}))
  await assert.rejects(down([0,0,0],20), /returned 503/)
  const streamed = createLookup(async()=>({ok:true,headers:{get:()=>null},body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2000001));controller.close()}})}))
  await assert.rejects(streamed([0,0,0],20), /too large/)
})
