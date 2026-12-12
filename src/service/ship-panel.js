'use strict'

const finite = value => typeof value === 'number' && Number.isFinite(value)
const number = value => finite(value) ? value : (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null)
const known = value => typeof value === 'string' && value.trim() && value !== 'Unknown' ? value.trim() : null
const cosmeticSlot = /^(?:PaintJob|Decal\d+|ShipName\d*|ShipID\d*|Bobble\d+|ShipKit.*|WeaponColour|EngineColour|VesselVoice)$/i

function moduleRecord(raw) {
  if (!raw || typeof raw !== 'object') return null
  const slot = known(raw.slot)
  if (!slot || cosmeticSlot.test(slot)) return null
  const health = number(raw.health)
  const category = raw.core ? 'core' : raw.utility ? 'utility' : raw.hardpoint ? 'hardpoint' : 'optional'
  return {
    slot,
    slotName: known(raw.slotName) || slot,
    name: known(raw.name) || known(raw.symbol) || 'Unidentified module',
    category,
    health: health !== null && health >= 0 && health <= 1 ? health : null,
    on: typeof raw.on === 'boolean' ? raw.on : null,
    priority: Number.isInteger(raw.priority) && raw.priority >= 0 ? raw.priority : null,
    power: number(raw.power),
    size: known(raw.size),
    rating: known(raw.rating),
    engineering: known(raw.engineering?.name),
    engineeringLevel: Number.isInteger(raw.engineering?.level) ? raw.engineering.level : null
  }
}

function deriveShipPanel(journey, rawShip) {
  const loaded = journey?.loaded === true
  const type = loaded ? known(rawShip?.type) : null
  if (!type) return { loaded, ship: null, modules: [], attention: [], fuel: null, source: 'No confirmed ship loadout in the current commander session.' }
  const modules = Object.values(rawShip.modules || {}).map(moduleRecord).filter(Boolean).slice(0, 120)
  const attention = modules.filter(module => module.health !== null && module.health < 0.8)
  const fuel = journey.fuel?.usable === true && finite(journey.fuel?.main) && finite(journey.fuel?.capacity)
    ? { main: journey.fuel.main, capacity: journey.fuel.capacity, ageSeconds: number(journey.fuel.ageSeconds) }
    : null
  return {
    loaded: true,
    ship: {
      type,
      name: known(rawShip.name),
      ident: known(rawShip.ident),
      rebuy: number(rawShip.rebuy),
      maxJumpRange: number(rawShip.maxJumpRange),
      cargoCount: number(rawShip.cargo?.count),
      cargoCapacity: number(rawShip.cargo?.capacity),
      modulePowerDraw: modules.some(module => module.power !== null) ? number(rawShip.modulePowerDraw) : null,
      onBoard: rawShip.onBoard === true
    },
    modules,
    attention,
    fuel,
    source: 'Modules and rebuy are the last recorded Loadout. Power and health can change in-game; confirm critical readings on the ship panel.'
  }
}

module.exports = { deriveShipPanel, moduleRecord }
