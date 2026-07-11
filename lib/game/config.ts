// Central game configuration: buildings, troops, town hall progression.
// All numbers tuned for a playable demo pace (short build/train times).

export const GRID = 40 // 40x40 isometric grid
export const TILE_W = 60
export const TILE_H = 30
export const BASE_MIN = 6 // buildable area bounds (keeps a decor ring around the base)
export const BASE_MAX = 34

export type ResourceKind = "gold" | "elixir"

export type BuildingType =
  | "townhall"
  | "goldmine"
  | "elixircollector"
  | "goldstorage"
  | "elixirstorage"
  | "cannon"
  | "archertower"
  | "mortar"
  | "wizardtower"
  | "wall"
  | "barracks"
  | "armycamp"
  | "builderhut"
  | "clancastle"

export type TroopType = "barbarian" | "archer" | "giant" | "goblin" | "wizard"

export interface BuildingLevelDef {
  cost: { gold?: number; elixir?: number }
  buildTime: number // seconds
  hp: number
  dps?: number
  range?: number // tiles
  splash?: number // splash radius in tiles
  attackSpeed?: number // seconds between shots
  capacity?: number // storage capacity added OR collector internal capacity
  production?: number // per minute
  campSpace?: number
}

export interface BuildingDef {
  type: BuildingType
  name: string
  nameAr: string
  size: number // footprint (size x size tiles)
  sprite: string
  spriteByLevel?: string[] // overrides sprite per level (walls, townhall)
  category: "resource" | "defense" | "army" | "other"
  costResource: ResourceKind
  targetsAir?: boolean
  maxPerTH: [number, number, number] // allowed count at TH1 / TH2 / TH3
  thRequired: number
  levels: BuildingLevelDef[]
  desc: string
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  townhall: {
    type: "townhall",
    name: "Town Hall",
    nameAr: "مبنى القرية",
    size: 4,
    sprite: "townhall1",
    spriteByLevel: ["townhall1", "townhall2", "townhall3"],
    category: "other",
    costResource: "gold",
    maxPerTH: [1, 1, 1],
    thRequired: 1,
    desc: "قلب قريتك. ترقيته تفتح مبانٍ ووحدات جديدة.",
    levels: [
      { cost: { gold: 0 }, buildTime: 0, hp: 1500, capacity: 1000 },
      { cost: { gold: 800 }, buildTime: 20, hp: 2500, capacity: 5000 },
      { cost: { gold: 4000 }, buildTime: 45, hp: 4000, capacity: 20000 },
    ],
  },
  goldmine: {
    type: "goldmine",
    name: "Gold Mine",
    nameAr: "منجم الذهب",
    size: 3,
    sprite: "goldmine",
    category: "resource",
    costResource: "elixir",
    maxPerTH: [2, 3, 4],
    thRequired: 1,
    desc: "ينتج الذهب بمرور الوقت. اجمعه بالنقر عليه.",
    levels: [
      { cost: { elixir: 100 }, buildTime: 5, hp: 400, production: 60, capacity: 300 },
      { cost: { elixir: 400 }, buildTime: 12, hp: 600, production: 120, capacity: 700 },
      { cost: { elixir: 1500 }, buildTime: 25, hp: 800, production: 250, capacity: 1500 },
    ],
  },
  elixircollector: {
    type: "elixircollector",
    name: "Elixir Collector",
    nameAr: "مجمع الإكسير",
    size: 3,
    sprite: "elixircollector",
    category: "resource",
    costResource: "gold",
    maxPerTH: [2, 3, 4],
    thRequired: 1,
    desc: "يضخ الإكسير الوردي من باطن الأرض.",
    levels: [
      { cost: { gold: 100 }, buildTime: 5, hp: 400, production: 60, capacity: 300 },
      { cost: { gold: 400 }, buildTime: 12, hp: 600, production: 120, capacity: 700 },
      { cost: { gold: 1500 }, buildTime: 25, hp: 800, production: 250, capacity: 1500 },
    ],
  },
  goldstorage: {
    type: "goldstorage",
    name: "Gold Storage",
    nameAr: "مخزن الذهب",
    size: 3,
    sprite: "goldstorage",
    category: "resource",
    costResource: "elixir",
    maxPerTH: [1, 2, 2],
    thRequired: 1,
    desc: "يزيد سعة تخزين الذهب.",
    levels: [
      { cost: { elixir: 150 }, buildTime: 8, hp: 800, capacity: 1000 },
      { cost: { elixir: 600 }, buildTime: 15, hp: 1200, capacity: 4000 },
      { cost: { elixir: 2500 }, buildTime: 30, hp: 1600, capacity: 10000 },
    ],
  },
  elixirstorage: {
    type: "elixirstorage",
    name: "Elixir Storage",
    nameAr: "مخزن الإكسير",
    size: 3,
    sprite: "elixirstorage",
    category: "resource",
    costResource: "gold",
    maxPerTH: [1, 2, 2],
    thRequired: 1,
    desc: "يزيد سعة تخزين الإكسير.",
    levels: [
      { cost: { gold: 150 }, buildTime: 8, hp: 800, capacity: 1000 },
      { cost: { gold: 600 }, buildTime: 15, hp: 1200, capacity: 4000 },
      { cost: { gold: 2500 }, buildTime: 30, hp: 1600, capacity: 10000 },
    ],
  },
  cannon: {
    type: "cannon",
    name: "Cannon",
    nameAr: "المدفع",
    size: 3,
    sprite: "cannon",
    category: "defense",
    costResource: "gold",
    maxPerTH: [2, 3, 4],
    thRequired: 1,
    desc: "دفاع أرضي أساسي يطلق قذائف حديدية.",
    levels: [
      { cost: { gold: 200 }, buildTime: 6, hp: 500, dps: 9, range: 5.5, attackSpeed: 0.9 },
      { cost: { gold: 800 }, buildTime: 14, hp: 700, dps: 15, range: 5.5, attackSpeed: 0.9 },
      { cost: { gold: 3000 }, buildTime: 28, hp: 950, dps: 24, range: 5.5, attackSpeed: 0.9 },
    ],
  },
  archertower: {
    type: "archertower",
    name: "Archer Tower",
    nameAr: "برج الرماة",
    size: 3,
    sprite: "archertower",
    category: "defense",
    costResource: "gold",
    maxPerTH: [0, 2, 3],
    thRequired: 2,
    desc: "برج طويل المدى يمطر الأعداء بالسهام.",
    levels: [
      { cost: { gold: 600 }, buildTime: 10, hp: 450, dps: 11, range: 7, attackSpeed: 0.6 },
      { cost: { gold: 1800 }, buildTime: 20, hp: 650, dps: 16, range: 7, attackSpeed: 0.6 },
      { cost: { gold: 4500 }, buildTime: 35, hp: 850, dps: 24, range: 7, attackSpeed: 0.6 },
    ],
  },
  mortar: {
    type: "mortar",
    name: "Mortar",
    nameAr: "الهاون",
    size: 3,
    sprite: "mortar",
    category: "defense",
    costResource: "gold",
    maxPerTH: [0, 1, 2],
    thRequired: 2,
    desc: "قذائف بطيئة بضرر مساحي مدمر للحشود.",
    levels: [
      { cost: { gold: 1000 }, buildTime: 15, hp: 500, dps: 25, range: 9, splash: 1.5, attackSpeed: 4 },
      { cost: { gold: 2500 }, buildTime: 25, hp: 650, dps: 38, range: 9, splash: 1.5, attackSpeed: 4 },
      { cost: { gold: 6000 }, buildTime: 40, hp: 800, dps: 55, range: 9, splash: 1.7, attackSpeed: 4 },
    ],
  },
  wizardtower: {
    type: "wizardtower",
    name: "Wizard Tower",
    nameAr: "برج السحرة",
    size: 3,
    sprite: "wizardtower",
    category: "defense",
    costResource: "gold",
    maxPerTH: [0, 0, 2],
    thRequired: 3,
    desc: "كرات نار سحرية بضرر مساحي سريع.",
    levels: [
      { cost: { gold: 3000 }, buildTime: 20, hp: 600, dps: 22, range: 6, splash: 1, attackSpeed: 1.3 },
      { cost: { gold: 6000 }, buildTime: 35, hp: 750, dps: 32, range: 6, splash: 1, attackSpeed: 1.3 },
      { cost: { gold: 12000 }, buildTime: 50, hp: 900, dps: 45, range: 6, splash: 1.2, attackSpeed: 1.3 },
    ],
  },
  wall: {
    type: "wall",
    name: "Wall",
    nameAr: "الجدار",
    size: 1,
    sprite: "wall1",
    spriteByLevel: ["wall1", "wall2", "wall3"],
    category: "defense",
    costResource: "gold",
    maxPerTH: [25, 50, 75],
    thRequired: 1,
    desc: "يبطئ تقدم الجيوش المهاجمة.",
    levels: [
      { cost: { gold: 20 }, buildTime: 0, hp: 300 },
      { cost: { gold: 100 }, buildTime: 0, hp: 700 },
      { cost: { gold: 400 }, buildTime: 0, hp: 1400 },
    ],
  },
  barracks: {
    type: "barracks",
    name: "Barracks",
    nameAr: "الثكنة",
    size: 3,
    sprite: "barracks",
    category: "army",
    costResource: "elixir",
    maxPerTH: [1, 1, 2],
    thRequired: 1,
    desc: "درّب جيوشك هنا. الترقية تفتح وحدات جديدة.",
    levels: [
      { cost: { elixir: 150 }, buildTime: 8, hp: 500 },
      { cost: { elixir: 800 }, buildTime: 18, hp: 700 },
      { cost: { elixir: 2500 }, buildTime: 32, hp: 900 },
    ],
  },
  armycamp: {
    type: "armycamp",
    name: "Army Camp",
    nameAr: "معسكر الجيش",
    size: 4,
    sprite: "armycamp",
    category: "army",
    costResource: "elixir",
    maxPerTH: [1, 2, 2],
    thRequired: 1,
    desc: "يحدد الحجم الأقصى لجيشك.",
    levels: [
      { cost: { elixir: 200 }, buildTime: 8, hp: 400, campSpace: 20 },
      { cost: { elixir: 1000 }, buildTime: 18, hp: 500, campSpace: 35 },
      { cost: { elixir: 3000 }, buildTime: 32, hp: 600, campSpace: 50 },
    ],
  },
  builderhut: {
    type: "builderhut",
    name: "Builder's Hut",
    nameAr: "كوخ البنّاء",
    size: 2,
    sprite: "builderhut",
    category: "other",
    costResource: "gold",
    maxPerTH: [2, 3, 4],
    thRequired: 1,
    desc: "كل بنّاء ينفذ مهمة بناء أو ترقية واحدة.",
    levels: [
      { cost: { gold: 250 }, buildTime: 4, hp: 250 },
      { cost: { gold: 250 }, buildTime: 4, hp: 250 },
      { cost: { gold: 250 }, buildTime: 4, hp: 250 },
    ],
  },
  clancastle: {
    type: "clancastle",
    name: "Clan Castle",
    nameAr: "قلعة العشيرة",
    size: 3,
    sprite: "clancastle",
    category: "other",
    costResource: "gold",
    maxPerTH: [0, 1, 1],
    thRequired: 2,
    desc: "رمز العشيرة. يمنح مكافأة كؤوس عند بنائه.",
    levels: [
      { cost: { gold: 1500 }, buildTime: 20, hp: 900 },
      { cost: { gold: 4000 }, buildTime: 35, hp: 1200 },
      { cost: { gold: 8000 }, buildTime: 50, hp: 1500 },
    ],
  },
}

export interface TroopDef {
  type: TroopType
  name: string
  nameAr: string
  sprite: string
  housing: number
  cost: number // elixir
  trainTime: number // seconds
  hp: number
  dps: number
  range: number // tiles (melee ~0.6)
  speed: number // tiles per second
  splash?: number
  preferred: "any" | "defense" | "resource"
  thRequired: number
  scale: number // draw scale relative to a tile
  desc: string
}

export const TROOPS: Record<TroopType, TroopDef> = {
  barbarian: {
    type: "barbarian",
    name: "Barbarian",
    nameAr: "البربري",
    sprite: "barbarian",
    housing: 1,
    cost: 25,
    trainTime: 3,
    hp: 90,
    dps: 14,
    range: 0.6,
    speed: 1.6,
    preferred: "any",
    thRequired: 1,
    scale: 1.15,
    desc: "مقاتل شرس بسيف ضخم يهاجم أقرب هدف.",
  },
  archer: {
    type: "archer",
    name: "Archer",
    nameAr: "الرامية",
    sprite: "archer",
    housing: 1,
    cost: 50,
    trainTime: 4,
    hp: 45,
    dps: 12,
    range: 3.5,
    speed: 1.9,
    preferred: "any",
    thRequired: 1,
    scale: 1.05,
    desc: "تمطر الأهداف بسهام دقيقة من مسافة آمنة.",
  },
  giant: {
    type: "giant",
    name: "Giant",
    nameAr: "العملاق",
    sprite: "giant",
    housing: 5,
    cost: 250,
    trainTime: 8,
    hp: 550,
    dps: 20,
    range: 0.7,
    speed: 0.9,
    preferred: "defense",
    thRequired: 2,
    scale: 1.7,
    desc: "بطيء لكنه صلب، يستهدف الدفاعات أولاً.",
  },
  goblin: {
    type: "goblin",
    name: "Goblin",
    nameAr: "الغوبلن",
    sprite: "goblin",
    housing: 1,
    cost: 25,
    trainTime: 3,
    hp: 55,
    dps: 22,
    range: 0.5,
    speed: 2.6,
    preferred: "resource",
    thRequired: 2,
    scale: 0.95,
    desc: "سريع وجشع، يستهدف الموارد أولاً.",
  },
  wizard: {
    type: "wizard",
    name: "Wizard",
    nameAr: "الساحر",
    sprite: "wizardunit",
    housing: 4,
    cost: 500,
    trainTime: 10,
    hp: 130,
    dps: 45,
    range: 3,
    speed: 1.4,
    splash: 0.8,
    preferred: "any",
    thRequired: 3,
    scale: 1.2,
    desc: "كرات نار مدمرة بضرر مساحي.",
  },
}

// What each Town Hall level unlocks (for the upgrade popup)
export const TH_UNLOCKS: Record<number, { buildings: BuildingType[]; troops: TroopType[] }> = {
  1: {
    buildings: ["cannon", "goldmine", "elixircollector", "goldstorage", "elixirstorage", "barracks", "armycamp", "builderhut", "wall"],
    troops: ["barbarian", "archer"],
  },
  2: {
    buildings: ["archertower", "mortar", "clancastle"],
    troops: ["giant", "goblin"],
  },
  3: {
    buildings: ["wizardtower"],
    troops: ["wizard"],
  },
}

export const SPRITES = [
  "townhall1", "townhall2", "townhall3",
  "goldmine", "elixircollector", "goldstorage", "elixirstorage",
  "cannon", "archertower", "mortar", "wizardtower",
  "wall1", "wall2", "wall3",
  "barracks", "armycamp", "builderhut", "clancastle",
  "barbarian", "archer", "giant", "goblin", "wizardunit",
  "tree", "rock",
] as const

export function fmt(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M"
  if (n >= 10_000) return (n / 1000).toFixed(1) + "K"
  return Math.floor(n).toLocaleString("en-US")
}

export function fmtTime(sec: number): string {
  sec = Math.max(0, Math.ceil(sec))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  if (m > 0) return `${m}د ${s}ث`
  return `${s}ث`
}
