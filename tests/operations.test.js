const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {deriveOperations} = require('../src/service/operations')
const {createReader} = require('../src/service/journey')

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

test('combat awards preserve event type, system, faction and separate earned totals', () => {
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'A'}),
    at('Location', '2026-12-12T09:01:00Z', {StarSystem: 'Alpha'}),
    at('Bounty', '2026-12-12T09:02:00Z', {Target: 'empire_eagle', VictimFaction: 'Pirates', Rewards: [{Faction: 'Authority', Reward: 900}, {Faction: 'Other', Reward: 100}], TotalReward: 1000}),
    at('FactionKillBond', '2026-12-12T09:03:00Z', {Reward: 500, AwardingFaction: 'Defenders', VictimFaction: 'Raiders'}),
    at('FSDJump', '2026-12-12T09:05:00Z', {StarSystem: 'Beta'}),
    at('CapShipBond', '2026-12-12T09:06:00Z', {Reward: 2500, AwardingFaction: 'Defenders', VictimFaction: 'Raiders'}),
    at('Bounty', '2026-12-12T09:07:00Z', {Target: 'Skimmer', Reward: 300, Faction: 'Beta Authority', VictimFaction: 'Outlaws'})
  ]
  const result = deriveOperations(events, null, now)
  assert.deepEqual([result.combat.recordedBounties, result.combat.recordedBonds, result.combat.recordedBountyKills], [1300, 3000, 2])
  assert.deepEqual(result.combat.patrols.map(row => [row.system, row.total, row.bountyEvents, row.bondEvents]), [['Beta', 2800, 1, 1], ['Alpha', 1500, 1, 1]])
  assert.deepEqual(result.combat.patrols[1].victimFactions, ['Pirates', 'Raiders'])
  assert.deepEqual(result.combat.recentAwards.map(row => row.type), ['bounty', 'capital bond', 'combat bond', 'bounty'])
  assert.deepEqual([result.combat.recentAwards[0].system, result.combat.recentAwards[0].victimFaction, result.combat.recentAwards[0].payingFaction], ['Beta', 'Outlaws', 'Beta Authority'])
})

test('journal reader passes capital ship awards into the combat ledger', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-capital-bond-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'A'}),
    at('Location', '2026-12-12T09:01:00Z', {StarSystem: 'Alpha', StarPos: [1, 2, 3]}),
    at('CapShipBond', '2026-12-12T09:02:00Z', {Reward: 2500, AwardingFaction: 'Defenders', VictimFaction: 'Raiders'})
  ]
  fs.writeFileSync(path.join(dir, 'Journal.2026-12-12T090000.01.log'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  const combat = createReader(dir)().operations.combat
  assert.equal(combat.recordedBonds, 2500)
  assert.deepEqual(combat.recentAwards.map(a => [a.type, a.system, a.payingFaction]), [['capital bond', 'Alpha', 'Defenders']])
})

test('new commander identity clears previous combat history', () => {
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'A'}),
    at('Location', '2026-12-12T09:01:00Z', {StarSystem: 'Alpha'}),
    at('Bounty', '2026-12-12T09:02:00Z', {TotalReward: 1000}),
    at('LoadGame', '2026-12-12T10:00:00Z', {FID: 'B'}),
    at('Location', '2026-12-12T10:01:00Z', {StarSystem: 'Beta'}),
    at('FactionKillBond', '2026-12-12T10:02:00Z', {Reward: 700})
  ]
  const combat = deriveOperations(events, null, now).combat
  assert.deepEqual([combat.recordedBounties, combat.recordedBonds, combat.recordedBountyKills], [0, 700, 0])
  assert.deepEqual(combat.patrols.map(row => row.system), ['Beta'])
  assert.equal(combat.recentAwards.length, 1)
})
