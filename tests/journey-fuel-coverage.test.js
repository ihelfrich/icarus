'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {derive} = require('../src/service/journey')

const now = Date.parse('2026-12-12T12:10:00Z')
const at = minute => `2026-12-12T12:${String(minute).padStart(2, '0')}:00Z`

function plan(nextDistance, nextPosition) {
  const events = [
    {event:'LoadGame', timestamp:at(0), FID:'pilot', Ship:'CobraMkIII', FuelLevel:30},
    {event:'Loadout', timestamp:at(0), Ship:'CobraMkIII', ShipID:1, FuelCapacity:{Main:32}, Modules:[{Slot:'Slot01', Item:'Int_FuelScoop_Size3_Class1', On:true}]},
    {event:'FSDJump', timestamp:at(1), StarSystem:'A', SystemAddress:1, StarPos:[0,0,0], JumpDist:10, FuelUsed:.5, FuelLevel:29.5},
    {event:'FSDJump', timestamp:at(2), StarSystem:'B', SystemAddress:2, StarPos:[10,0,0], JumpDist:15, FuelUsed:.8, FuelLevel:28.7},
    {event:'FSDJump', timestamp:at(3), StarSystem:'C', SystemAddress:3, StarPos:[25,0,0], JumpDist:20, FuelUsed:1.2, FuelLevel:27.5}
  ]
  const position = nextPosition === undefined ? [25 + nextDistance,0,0] : nextPosition
  const nav = {timestamp:at(4),Route:[
    {StarSystem:'C',SystemAddress:3,StarPos:[25,0,0],StarClass:'K'},
    {StarSystem:'D',SystemAddress:4,StarPos:position,StarClass:'G'}
  ]}
  const status = {timestamp:at(10),Fuel:{FuelMain:27.5}}
  return derive(events, nav, status, now)
}

test('withholds next-scoop fuel cost beyond the longest sampled jump', () => {
  const result = plan(25)
  assert.equal(result.fuel.longestObservedLeg, 20)
  assert.equal(result.fuel.longestLegToScoop, 25)
  assert.equal(result.fuel.unprofiledLegsToScoop, 1)
  assert.equal(result.fuel.costToScoop, null)
  assert.match(result.alerts.find(a => a.text.includes('fuel estimate is withheld'))?.text || '', /25\.0 ly leg.*20\.0 ly jump/)
})

test('estimates a sampled-distance leg and keeps the 20 percent reserve', () => {
  const result = plan(15)
  assert.equal(result.fuel.costToScoop, 1.2)
  assert.equal(result.fuel.reserve, 6.4)
  assert.equal(result.fuel.estimatedJumpsAboveReserve, 17)
  assert.equal(result.fuel.unprofiledLegsToScoop, 0)
})

test('withholds cost when route coordinates cannot establish leg distance', () => {
  const result = plan(15, null)
  assert.equal(result.fuel.costToScoop, null)
  assert.equal(result.fuel.unprofiledLegsToScoop, 1)
})
