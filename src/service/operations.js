const finite = x => typeof x === 'number' && Number.isFinite(x)
function deriveOperations(events, status, now=Date.now()) {
 let fid=null,loaded=false,sessionStart=0,system=null,target=null,shields=null,hull=null,lastAttack=null
 let bounty=0,bonds=0,kills=0,eventsLog=[],missions=new Map()
 const note=(e,text,level='normal')=>eventsLog.push({timestamp:e.timestamp||null,text,level})
 for(const e of events){
  if(e.event==='LoadGame'&&e.FID&&fid&&e.FID!==fid){bounty=0;bonds=0;kills=0;eventsLog=[];missions=new Map();target=null;shields=null;hull=null;lastAttack=null;system=null}
  if(e.event==='LoadGame'){fid=e.FID||fid;loaded=true;sessionStart=Date.parse(e.timestamp)||0;target=null;shields=null;hull=null;lastAttack=null}
  if(e.event==='Shutdown'){loaded=false;target=null}
  if(['Location','FSDJump','CarrierJump'].includes(e.event)){system=e.StarSystem||system;target=null}
  if(['ShipTargeted','ShipTargetted'].includes(e.event))target=e.TargetLocked?{pilot:e.PilotName||null,ship:e.Ship||null,rank:e.PilotRank||null,legal:e.LegalStatus||null,bounty:finite(e.Bounty)?e.Bounty:null,scanStage:finite(e.ScanStage)?e.ScanStage:null,timestamp:e.timestamp}:null
  if(e.event==='ShieldState'){shields=e.ShieldsUp===true;note(e,shields?'Shields restored':'Shields down',shields?'normal':'danger')}
  if(e.event==='HullDamage'&&e.PlayerPilot!==false&&e.Fighter!==true){hull=finite(e.Health)?e.Health:null;note(e,hull!==null?'Hull at '+Math.round(hull*100)+'%':'Hull damage recorded','danger')}
  if(e.event==='UnderAttack'){lastAttack=e.timestamp;note(e,'Under attack: '+(e.Target||'your vessel'),'danger')}
  if(e.event==='HeatWarning')note(e,'Heat above safe threshold','danger')
  if(e.event==='Died'){note(e,'Commander death recorded','danger');target=null}
  if(e.event==='Bounty'){const reward=finite(e.TotalReward)?e.TotalReward:finite(e.Reward)?e.Reward:Array.isArray(e.Rewards)?e.Rewards.reduce((n,r)=>n+(finite(r.Reward)?r.Reward:0),0):0;bounty+=reward;kills++;note(e,'Bounty awarded: '+reward.toLocaleString()+' cr')}
  if(e.event==='FactionKillBond'){const reward=finite(e.Reward)?e.Reward:0;bonds+=reward;note(e,'Combat bond awarded: '+reward.toLocaleString()+' cr')}
  if(e.event==='MissionAccepted'&&e.MissionID!=null)missions.set(String(e.MissionID),{id:String(e.MissionID),name:e.LocalisedName||e.Name||'Mission',destination:e.DestinationSystem||e.DestinationStation||null,faction:e.Faction||null,reward:finite(e.Reward)?e.Reward:null,expires:e.Expiry||null,acceptedAt:e.timestamp,status:'accepted'})
  if(['MissionCompleted','MissionFailed','MissionAbandoned'].includes(e.event)&&e.MissionID!=null){const id=String(e.MissionID),m=missions.get(id)||{id,name:e.LocalisedName||e.Name||'Mission',destination:null,faction:null,reward:null,acceptedAt:null};m.status=e.event==='MissionCompleted'?'completed':e.event==='MissionFailed'?'failed':'abandoned';missions.set(id,m)}
 }
 const stamp=Date.parse(status?.timestamp),fresh=loaded&&Number.isFinite(stamp)&&now-stamp>=0&&now-stamp<=15000&&stamp>=sessionStart
 const flags=typeof status?.Flags2==='number'?status.Flags2:null
 const onFoot=fresh&&flags!==null?!!(flags&1):null
 const vitals=onFoot?{health:finite(status.Health)?status.Health:null,oxygen:finite(status.Oxygen)?status.Oxygen:null,gravity:finite(status.Gravity)?status.Gravity:null,weapon:status.SelectedWeapon||null,lowHealth:!!(flags&128),lowOxygen:!!(flags&64)}:null
 const targetFresh=target&&loaded&&now-Date.parse(target.timestamp)<=15000?target:null
 return {loaded,system,target:targetFresh,shields:loaded?shields:null,hull:loaded?hull:null,lastAttack:loaded&&lastAttack&&now-Date.parse(lastAttack)<30000?lastAttack:null,statusAgeSeconds:Number.isFinite(stamp)?Math.max(0,Math.round((now-stamp)/1000)):null,statusFresh:fresh,onFoot,vitals,combat:{recordedBounties:bounty,recordedBonds:bonds,recordedBountyKills:kills},missions:[...missions.values()].filter(m=>m.status==='accepted').slice(-30),recent:eventsLog.slice(-25).reverse()}
}
module.exports={deriveOperations}
