const fs = require('node:fs')
const path = require('node:path')
const xml = require('xml2js')

const groups = [
  {id:'flight',title:'Flight',hint:'Steer, translate, and set speed',actions:[
    ['YawLeftButton','Yaw left'],['YawRightButton','Yaw right'],['LeftThrustButton','Thrust left'],['RightThrustButton','Thrust right'],['UpThrustButton','Thrust up'],['DownThrustButton','Thrust down'],['ToggleFlightAssist','Flight assist'],['UseBoostJuice','Boost'],['SetSpeedZero','Stop throttle'],['SetSpeed50','50% throttle'],['SetSpeed75','75% throttle'],['SetSpeed100','100% throttle']
  ]},
  {id:'navigation',title:'Navigation',hint:'Plot and execute a journey',actions:[
    ['GalaxyMapOpen','Galaxy map'],['SystemMapOpen','System map'],['TargetNextRouteSystem','Next route target'],['HyperSuperCombination','FSD jump'],['Supercruise','Supercruise']
  ]},
  {id:'combat',title:'Combat',hint:'Target and manage weapons',actions:[
    ['SelectTarget','Select target'],['CycleNextTarget','Next target'],['PrimaryFire','Primary fire'],['SecondaryFire','Secondary fire'],['DeployHardpointToggle','Hardpoints'],['CycleFireGroupNext','Next fire group'],['DeployHeatSink','Heat sink']
  ]},
  {id:'systems',title:'Systems',hint:'Ship configuration in flight',actions:[
    ['LandingGearToggle','Landing gear'],['ToggleCargoScoop','Cargo scoop'],['IncreaseSystemsPower','Power to systems'],['IncreaseEnginesPower','Power to engines'],['IncreaseWeaponsPower','Power to weapons'],['ResetPowerDistribution','Reset pips']
  ]},
  {id:'ground',title:'On foot',hint:'Odyssey movement and survival',actions:[
    ['HumanoidForwardButton','Move forward'],['HumanoidBackwardButton','Move back'],['HumanoidStrafeLeftButton','Strafe left'],['HumanoidStrafeRightButton','Strafe right'],['HumanoidSprintButton','Sprint'],['HumanoidCrouchButton','Crouch'],['HumanoidJumpButton','Jump'],['HumanoidPrimaryFireButton','Fire'],['HumanoidReloadButton','Reload'],['HumanoidToggleShieldsButton','Suit shields'],['HumanoidToggleNightVisionButton','Night vision'],['HumanoidHealthPack','Medkit'],['HumanoidBattery','Battery']
  ]}
]

const expected = [
  ['SetSpeedZero','Key_0'],['SetSpeed50','Key_5'],['SetSpeed75','Key_7'],['SetSpeed100','Key_9'],
  ['TargetNextRouteSystem','Key_R'],['GalaxyMapOpen','Key_G'],['SystemMapOpen','Key_M'],['Supercruise','Key_J']
]

function binding(element) {
  if (!element?.$ || ['{NoDevice}', ''].includes(element.$.Device)) return null
  const device = element.$.Device
  const key = element.$.Key
  if (!key) return null
  const modifiers = (element.Modifier || []).map(item => item.$?.Key).filter(Boolean)
  return {device,key,modifiers}
}

function action(root, name, label) {
  const element = root[name]?.[0]
  return {id:name,label,bindings:[binding(element?.Primary?.[0]),binding(element?.Secondary?.[0])].filter(Boolean)}
}

function humanize(name) {
  return name.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').replace(/\b(Fsd|Srv|Ui|Hud)\b/gi,word=>word.toUpperCase())
}

function derive(parsed, modifiedAt) {
  const root = parsed?.Root
  if (!root?.$ || root.$.PresetName !== 'EliteCockpit') throw Error('Unexpected control preset')
  const actions = new Map()
  const categories = groups.map(group => ({
    id:group.id,title:group.title,hint:group.hint,
    actions:group.actions.map(([id,label]) => {
      const row = action(root,id,label)
      actions.set(id,row)
      return row
    })
  }))
  const allActions=Object.entries(root).filter(([,value])=>Array.isArray(value)&&value[0]&&('Primary' in value[0]||'Secondary' in value[0])).map(([id])=>action(root,id,humanize(id))).sort((a,b)=>Number(!!b.bindings.length)-Number(!!a.bindings.length)||a.label.localeCompare(b.label))
  categories.push({id:'all',title:'All actions',hint:`${allActions.length} actions in the installed preset, including unbound controls`,actions:allActions})
  const customShortcuts = expected.map(([id,key]) => {
    const row = actions.get(id)
    const installed = !!row?.bindings.some(b => b.device === 'Keyboard' && b.key === key && b.modifiers.includes('Key_LeftControl') && b.modifiers.includes('Key_LeftAlt'))
    return {id,label:row?.label || id,key,installed}
  })
  return {
    installed:true,
    preset:root.$.PresetName,
    version:`${root.$.MajorVersion}.${root.$.MinorVersion}`,
    modifiedAt,
    selection:'unverified',
    note:'This file is installed. Elite does not export the active control preset here; select EliteCockpit in the in-game Controls menu and test it before flight.',
    flight:{mouseX:root.MouseXMode?.[0]?.$.Value || null,mouseY:root.MouseYMode?.[0]?.$.Value || null},
    customShortcuts,
    actionCount:allActions.length,
    categories
  }
}

function createReader(dir) {
  const file = path.join(dir,'EliteCockpit.4.0.binds')
  let cache = null
  let signature = null
  return async () => {
    let stat
    try { stat = fs.statSync(file) } catch { return {installed:false,selection:'unverified',note:'The EliteCockpit preset file was not found.',categories:[]} }
    if (stat.size > 1_000_000) throw Error('Control file too large')
    const next = `${stat.mtimeMs}:${stat.size}`
    if (cache && next === signature) return cache
    const parsed = await xml.parseStringPromise(fs.readFileSync(file,'utf8'))
    cache = derive(parsed,stat.mtime.toISOString())
    signature = next
    return cache
  }
}

module.exports = {createReader,derive}
