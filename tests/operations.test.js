const test = require('node:test')
const assert = require('node:assert/strict')
const {deriveOperations} = require('../src/service/operations')

const at = (event, timestamp, extra = {}) => ({event, timestamp, ...extra})
const now = Date.parse('2026-12-12T12:00:00Z')

test('startup mission snapshot reconciles old acceptances and preserves a redirect', () => {
  const events = [
    at('MissionAccepted', '2026-12-12T09:00:00Z', {MissionID: 10, LocalisedName: 'Courier run', DestinationSystem: 'Old System', DestinationStation: 'Old Port', Reward: 850000, Expiry: '2026-12-12T13:00:00Z'}),
    at('MissionAccepted', '2026-12-12T09:01:00Z', {MissionID: 11, LocalisedName: 'Finished work', DestinationSystem: 'Other System'}),
    at('MissionRedirected', '2026-12-12T09:30:00Z', {MissionID: 10, NewDestinationSystem: 'New System', NewDestinationStation: 'New Port'}),
    at('Missions', '2026-12-12T10:00:00Z', {Active: [{MissionID: 10, Name: 'Mission_Courier_name', Expires: 7200}, {MissionID: 12, Name: 'Mission_Massacre_name', Expires: 3600}], Failed: [], Complete: []})
  ]
  const result = deriveOperations(events, null, now)
  assert.equal(result.missionSnapshotAt, '2026-12-12T10:00:00Z')
  assert.deepEqual(result.missions.map(m => m.id), ['10', '12'])
  assert.deepEqual([result.missions[0].destinationSystem, result.missions[0].destinationStation, result.missions[0].reward], ['New System', 'New Port', 850000])
  assert.equal(result.missions[0].expires, '2026-12-12T12:00:00.000Z')
  assert.equal(result.missions[1].source, 'startup snapshot')
})

test('later acceptance and failure update the active mission queue', () => {
  const events = [
    at('Missions', '2026-12-12T10:00:00Z', {Active: []}),
    at('MissionAccepted', '2026-12-12T10:20:00Z', {MissionID: 20, LocalisedName: 'Surface work', DestinationSystem: 'Achenar', DestinationSettlement: 'Field Base', TargetFaction: 'Pirates', KillCount: 3}),
    at('MissionAccepted', '2026-12-12T10:21:00Z', {MissionID: 21, LocalisedName: 'Another job'}),
    at('MissionFailed', '2026-12-12T10:40:00Z', {MissionID: 21})
  ]
  const result = deriveOperations(events, null, now)
  assert.equal(result.missions.length, 1)
  assert.deepEqual([result.missions[0].destinationSystem, result.missions[0].destinationSettlement, result.missions[0].targetFaction, result.missions[0].killCount], ['Achenar', 'Field Base', 'Pirates', 3])
})
