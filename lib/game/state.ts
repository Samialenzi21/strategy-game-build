// Game state store: a mutable singleton with a subscribe/notify API so both
// the canvas engine (60fps reads) and React HUD (useSyncExternalStore) share
// one source of truth. Save system is in-memory (serializable snapshot),
// designed to be swappable for a backend later.

import { BUILDINGS, TROOPS, GRID, BASE_MIN, BASE_MAX, type BuildingType, type TroopType } from "./config"

export interface PlacedBuilding {
  id: number
  type: BuildingType
  level: number // 1-based current level
  gx: number
  gy: number
  // construction / upgrade in progress
  buildEndsAt?: number // epoch ms
  buildTotal?: number // seconds
  upgrading?: boolean // true => upgrade to level+1 when done
  stored?: number // collector internal storage
  hp: number
}

export interface TrainJob {
  id: number
  troop: TroopType
  endsAt: number
  total: number
}

export type GameMode = "home" | "attack" | "battle-results"

export interface BattleResult {
  stars: number
  destruction: number
  goldLoot: number
  elixirLoot: number
  trophyDelta: number
}

export interface GameState {
  gold: number
  elixir: number
  gems: number
  trophies: number
  shieldUntil: number
  buildings: PlacedBuilding[]
  decor: { sprite: "tree" | "rock"; gx: number; gy: number }[]
  army: Partial<Record<TroopType, number>>
  trainQueue: TrainJob[]
  mode: GameMode
  lastBattle: BattleResult | null
  tutorialStep: number
  nextId: number
}

let listeners: Array<() => void> = []
let version = 0

function makeInitialState(): GameState {
  const now = Date.now()
  const decor: GameState["decor"] = []
  // scatter decor around the border ring, deterministic
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let i = 0; i < 26; i++) {
    const side = Math.floor(rand() * 4)
    const t = 1 + Math.floor(rand() * (GRID - 2))
    const d = Math.floor(rand() * (BASE_MIN - 1))
    let gx = t, gy = d
    if (side === 1) { gx = GRID - 1 - d; gy = t }
    else if (side === 2) { gx = t; gy = GRID - 1 - d }
    else if (side === 3) { gx = d; gy = t }
    decor.push({ sprite: rand() > 0.35 ? "tree" : "rock", gx, gy })
  }
  return {
    gold: 750,
    elixir: 750,
    gems: 250,
    trophies: 0,
    shieldUntil: now + 3 * 60 * 1000,
    buildings: [
      { id: 1, type: "townhall", level: 1, gx: 18, gy: 18, hp: BUILDINGS.townhall.levels[0].hp },
      { id: 2, type: "goldmine", level: 1, gx: 13, gy: 19, hp: BUILDINGS.goldmine.levels[0].hp, stored: 120 },
      { id: 3, type: "elixircollector", level: 1, gx: 23, gy: 19, hp: BUILDINGS.elixircollector.levels[0].hp, stored: 120 },
      { id: 4, type: "builderhut", level: 1, gx: 24, gy: 15, hp: BUILDINGS.builderhut.levels[0].hp },
      { id: 5, type: "cannon", level: 1, gx: 14, gy: 13, hp: BUILDINGS.cannon.levels[0].hp },
      { id: 6, type: "archertower", level: 1, gx: 20, gy: 13, hp: BUILDINGS.archertower.levels[0].hp },
      { id: 7, type: "mortar", level: 1, gx: 26, gy: 13, hp: BUILDINGS.mortar.levels[0].hp },
      { id: 8, type: "wizardtower", level: 1, gx: 17, gy: 24, hp: BUILDINGS.wizardtower.levels[0].hp },
    ],
    decor,
    army: { barbarian: 6, archer: 4, wizard: 3, goblin: 4, giant: 2 },
    trainQueue: [],
    mode: "home",
    lastBattle: null,
    tutorialStep: 0,
    nextId: 100,
  }
}

export const state: GameState = makeInitialState()

export function subscribe(fn: () => void): () => void {
  listeners.push(fn)
  return () => {
    listeners = listeners.filter((l) => l !== fn)
  }
}

export function getVersion() {
  return version
}

export function notify() {
  version++
  for (const l of listeners) l()
}

// ------- derived helpers -------

export function goldCap(): number {
  let cap = 0
  for (const b of state.buildings) {
    if (b.type === "townhall") cap += BUILDINGS.townhall.levels[b.level - 1].capacity ?? 0
    if (b.type === "goldstorage" && !isUnderConstruction(b)) cap += BUILDINGS.goldstorage.levels[b.level - 1].capacity ?? 0
  }
  return cap
}

export function elixirCap(): number {
  let cap = 0
  for (const b of state.buildings) {
    if (b.type === "townhall") cap += BUILDINGS.townhall.levels[b.level - 1].capacity ?? 0
    if (b.type === "elixirstorage" && !isUnderConstruction(b)) cap += BUILDINGS.elixirstorage.levels[b.level - 1].capacity ?? 0
  }
  return cap
}

export function thLevel(): number {
  return state.buildings.find((b) => b.type === "townhall")?.level ?? 1
}

export function isUnderConstruction(b: PlacedBuilding): boolean {
  return b.buildEndsAt !== undefined && b.buildEndsAt > Date.now()
}

export function buildersTotal(): number {
  return state.buildings.filter((b) => b.type === "builderhut" && !isUnderConstruction(b)).length
}

export function buildersBusy(): number {
  return state.buildings.filter((b) => isUnderConstruction(b) && b.type !== "builderhut").length
}

export function buildersFree(): number {
  return Math.max(0, buildersTotal() - buildersBusy())
}

export function armySpace(): { used: number; max: number } {
  let max = 0
  for (const b of state.buildings) {
    if (b.type === "armycamp" && !isUnderConstruction(b)) {
      max += BUILDINGS.armycamp.levels[b.level - 1].campSpace ?? 0
    }
  }
  let used = 0
  for (const [t, n] of Object.entries(state.army)) {
    used += TROOPS[t as TroopType].housing * (n ?? 0)
  }
  for (const j of state.trainQueue) used += TROOPS[j.troop].housing
  return { used, max }
}

export function countBuilding(type: BuildingType): number {
  return state.buildings.filter((b) => b.type === type).length
}

export function maxAllowed(type: BuildingType): number {
  return BUILDINGS[type].maxPerTH[thLevel() - 1] ?? 0
}

// occupancy map for placement checks; excludes `except` id
export function isAreaFree(gx: number, gy: number, size: number, exceptId?: number): boolean {
  if (gx < BASE_MIN || gy < BASE_MIN || gx + size > BASE_MAX || gy + size > BASE_MAX) return false
  for (const b of state.buildings) {
    if (b.id === exceptId) continue
    const s = BUILDINGS[b.type].size
    if (gx < b.gx + s && gx + size > b.gx && gy < b.gy + s && gy + size > b.gy) return false
  }
  return true
}

// ------- actions -------

export function canAfford(cost: { gold?: number; elixir?: number }): boolean {
  return state.gold >= (cost.gold ?? 0) && state.elixir >= (cost.elixir ?? 0)
}

export function spend(cost: { gold?: number; elixir?: number }) {
  state.gold -= cost.gold ?? 0
  state.elixir -= cost.elixir ?? 0
}

export function addResources(gold: number, elixir: number) {
  state.gold = Math.min(goldCap(), state.gold + gold)
  state.elixir = Math.min(elixirCap(), state.elixir + elixir)
  notify()
}

export function placeBuilding(type: BuildingType, gx: number, gy: number): PlacedBuilding | null {
  const def = BUILDINGS[type]
  const lvl = def.levels[0]
  const needsBuilder = lvl.buildTime > 0
  if (!isAreaFree(gx, gy, def.size)) return null
  if (countBuilding(type) >= maxAllowed(type)) return null
  if (!canAfford(lvl.cost)) return null
  if (needsBuilder && buildersFree() <= 0) return null
  spend(lvl.cost)
  const b: PlacedBuilding = {
    id: state.nextId++,
    type,
    level: 1,
    gx,
    gy,
    hp: lvl.hp,
    stored: def.levels[0].production ? 0 : undefined,
  }
  if (needsBuilder) {
    b.buildEndsAt = Date.now() + lvl.buildTime * 1000
    b.buildTotal = lvl.buildTime
  }
  state.buildings.push(b)
  notify()
  return b
}

export function moveBuilding(id: number, gx: number, gy: number): boolean {
  const b = state.buildings.find((x) => x.id === id)
  if (!b) return false
  if (!isAreaFree(gx, gy, BUILDINGS[b.type].size, id)) return false
  b.gx = gx
  b.gy = gy
  notify()
  return true
}

export type UpgradeError = "max" | "cost" | "builder" | "busy" | "th" | null

export function upgradeCheck(b: PlacedBuilding): UpgradeError {
  const def = BUILDINGS[b.type]
  if (b.level >= def.levels.length) return "max"
  if (isUnderConstruction(b)) return "busy"
  const next = def.levels[b.level]
  // town hall gating: non-TH buildings can only reach TH level
  if (b.type !== "townhall" && b.level + 1 > thLevel()) return "th"
  if (!canAfford(next.cost)) return "cost"
  if (next.buildTime > 0 && buildersFree() <= 0) return "builder"
  return null
}

export function startUpgrade(b: PlacedBuilding): boolean {
  if (upgradeCheck(b)) return false
  const next = BUILDINGS[b.type].levels[b.level]
  spend(next.cost)
  if (next.buildTime > 0) {
    b.buildEndsAt = Date.now() + next.buildTime * 1000
    b.buildTotal = next.buildTime
    b.upgrading = true
  } else {
    b.level += 1
    b.hp = next.hp
  }
  notify()
  return true
}

export function gemSpeedupCost(b: PlacedBuilding): number {
  if (!b.buildEndsAt) return 0
  const remaining = Math.max(0, (b.buildEndsAt - Date.now()) / 1000)
  return Math.max(1, Math.ceil(remaining / 6))
}

export function gemSpeedup(b: PlacedBuilding): boolean {
  const cost = gemSpeedupCost(b)
  if (state.gems < cost || !b.buildEndsAt) return false
  state.gems -= cost
  b.buildEndsAt = Date.now() - 1
  tick() // resolve immediately
  return true
}

export function collect(b: PlacedBuilding): { gold: number; elixir: number } {
  const def = BUILDINGS[b.type]
  const gained = { gold: 0, elixir: 0 }
  if (b.stored && b.stored > 1 && !isUnderConstruction(b)) {
    const amt = Math.floor(b.stored)
    if (b.type === "goldmine") {
      gained.gold = Math.min(amt, goldCap() - state.gold)
      state.gold += gained.gold
    } else if (b.type === "elixircollector") {
      gained.elixir = Math.min(amt, elixirCap() - state.elixir)
      state.elixir += gained.elixir
    }
    b.stored -= b.type === "goldmine" ? gained.gold : gained.elixir
    if (gained.gold || gained.elixir) notify()
  }
  void def
  return gained
}

export function trainTroop(troop: TroopType): boolean {
  const def = TROOPS[troop]
  if (def.thRequired > thLevel()) return false
  const space = armySpace()
  if (space.used + def.housing > space.max) return false
  if (state.elixir < def.cost) return false
  const hasBarracks = state.buildings.some((b) => b.type === "barracks" && !isUnderConstruction(b))
  if (!hasBarracks) return false
  state.elixir -= def.cost
  const queueEnd = state.trainQueue.length
    ? state.trainQueue[state.trainQueue.length - 1].endsAt
    : Date.now()
  state.trainQueue.push({
    id: state.nextId++,
    troop,
    endsAt: Math.max(queueEnd, Date.now()) + def.trainTime * 1000,
    total: def.trainTime,
  })
  notify()
  return true
}

export function cancelTrain(jobId: number) {
  const idx = state.trainQueue.findIndex((j) => j.id === jobId)
  if (idx === -1) return
  const job = state.trainQueue[idx]
  state.elixir = Math.min(elixirCap(), state.elixir + TROOPS[job.troop].cost)
  state.trainQueue.splice(idx, 1)
  notify()
}

export function consumeTroop(troop: TroopType): boolean {
  const n = state.army[troop] ?? 0
  if (n <= 0) return false
  state.army[troop] = n - 1
  notify()
  return true
}

export function setMode(mode: GameMode) {
  state.mode = mode
  notify()
}

export function finishBattle(result: BattleResult) {
  state.lastBattle = result
  state.gold = Math.min(goldCap(), state.gold + result.goldLoot)
  state.elixir = Math.min(elixirCap(), state.elixir + result.elixirLoot)
  state.trophies = Math.max(0, state.trophies + result.trophyDelta)
  if (result.stars > 0) state.gems += result.stars * 10
  state.mode = "battle-results"
  notify()
}

export function advanceTutorial(step: number) {
  if (state.tutorialStep < step) {
    state.tutorialStep = step
    notify()
  }
}

// ------- tick: production / construction / training -------

let lastTick = Date.now()

export function tick() {
  const now = Date.now()
  const dt = Math.min(5, (now - lastTick) / 1000)
  lastTick = now
  let changed = false

  for (const b of state.buildings) {
    const def = BUILDINGS[b.type]
    // finish construction / upgrade
    if (b.buildEndsAt !== undefined && b.buildEndsAt <= now) {
      b.buildEndsAt = undefined
      b.buildTotal = undefined
      if (b.upgrading) {
        b.upgrading = false
        b.level += 1
      }
      b.hp = def.levels[b.level - 1].hp
      changed = true
    }
    // production
    const lvl = def.levels[b.level - 1]
    if (lvl.production && b.buildEndsAt === undefined) {
      const cap = lvl.capacity ?? 0
      const prev = b.stored ?? 0
      b.stored = Math.min(cap, prev + (lvl.production / 60) * dt)
    }
  }

  // training queue
  while (state.trainQueue.length && state.trainQueue[0].endsAt <= now) {
    const job = state.trainQueue.shift()!
    state.army[job.troop] = (state.army[job.troop] ?? 0) + 1
    changed = true
  }

  if (changed) notify()
}

// ------- in-memory save manager (backend-ready) -------

let savedSnapshot: string | null = null

export function saveGame() {
  savedSnapshot = JSON.stringify(state)
}

export function loadGame(): boolean {
  if (!savedSnapshot) return false
  Object.assign(state, JSON.parse(savedSnapshot))
  notify()
  return true
}
