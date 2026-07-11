// Isometric canvas engine: rendering (ground, buildings, troops, particles),
// camera pan/zoom (mouse + touch), building placement/moving, collection,
// idle animations, and the attack-mode battle loop.

import { BUILDINGS, GRID, TILE_W, TILE_H, BASE_MIN, BASE_MAX, type BuildingType, type TroopType, fmt } from "./config"
import { getSprite } from "./assets"
import {
  state, tick, notify, isAreaFree, placeBuilding, moveBuilding, collect,
  isUnderConstruction, consumeTroop, finishBattle, thLevel, advanceTutorial,
  type PlacedBuilding,
} from "./state"
import { Battle } from "./combat"

// Per-troop spritesheet animation config. `frames` = frame count per state strip,
// `height` = on-screen draw height (world px) of a frame. Sheets are right-facing.
const TROOP_SHEETS: Record<TroopType, {
  frames: { idle: number; walk: number; attack: number }
  height: number
  idleFps: number
  walkFps: number
}> = {
  barbarian: { frames: { idle: 4, walk: 4, attack: 4 }, height: 94, idleFps: 4, walkFps: 9 },
  archer: { frames: { idle: 4, walk: 4, attack: 4 }, height: 88, idleFps: 4, walkFps: 9 },
  wizard: { frames: { idle: 4, walk: 4, attack: 4 }, height: 98, idleFps: 4, walkFps: 8 },
  goblin: { frames: { idle: 1, walk: 4, attack: 2 }, height: 66, idleFps: 2, walkFps: 12 },
  giant: { frames: { idle: 1, walk: 4, attack: 2 }, height: 150, idleFps: 2, walkFps: 7 },
}

// MCP-generated animated defense spritesheets (4 frames each, right-facing):
// [0] idle, [1] wind-up/charge, [2] fire/flash, [3] recover/smoke.
// `widen` scales the padded frame so the tower content ≈ its tile footprint.
const DEF_SHEETS: Partial<Record<BuildingType, { frames: number; widen: number }>> = {
  cannon: { frames: 4, widen: 1.62 },
  archertower: { frames: 4, widen: 1.55 },
  mortar: { frames: 4, widen: 1.33 },
  wizardtower: { frames: 4, widen: 1.42 },
}

// Rotating-turret defenses: a static base plate + a SEPARATE barrel sprite that
// rotates a full 360° to track its target (true aim, any direction). Barrel art
// points straight up; we rotate by the screen-space aim angle + 90°.
// Assets: OpenGameArt "Tower Defence Basic Towers" by Nido (CC0) — 3 barrel levels.
const TURRETS: Partial<Record<BuildingType, {
  base: string
  barrels: string[] // per building level
  baseScale: number // base width relative to footprint width
  barrelScale: number // barrel length relative to footprint width
  pivotRatio: number // rotation pivot, fraction of barrel image height from top
}>> = {
  cannon: {
    base: "base-oga",
    barrels: ["barrel1-oga", "barrel2-oga", "barrel3-oga"],
    baseScale: 0.8,
    barrelScale: 0.6,
    pivotRatio: 0.68,
  },
}

interface FloatText {
  x: number
  y: number
  text: string
  color: string
  t: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  t: number
  life: number
  size: number
  color: string
  kind: "smoke" | "spark" | "glow" | "confetti"
}

export interface EngineCallbacks {
  onSelect: (b: PlacedBuilding | null) => void
  onPlacementEnd: () => void
  onBattleTick: () => void
}

export class GameEngine {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  cb: EngineCallbacks
  raf = 0
  time = 0
  lastFrame = 0

  cam = { x: 0, y: (GRID * TILE_H) / 2, zoom: 1 }
  dpr = 1

  // interactions
  private pointers = new Map<number, { x: number; y: number }>()
  private panStart: { x: number; y: number; camX: number; camY: number } | null = null
  private pinchStart: { dist: number; zoom: number } | null = null
  private downAt: { x: number; y: number; time: number } | null = null
  private moved = false

  selected: PlacedBuilding | null = null
  private dragBuilding: { b: PlacedBuilding; origX: number; origY: number; gx: number; gy: number } | null = null

  placingType: BuildingType | null = null
  private ghost: { gx: number; gy: number } | null = null

  battle: Battle | null = null
  selectedTroop: TroopType | null = null

  private floats: FloatText[] = []
  private particles: Particle[] = []
  private ground: HTMLCanvasElement | null = null
  private battleNotifyAcc = 0

  // Frame-animated troop spritesheets sourced from OpenGameArt (see public/sheets/,
  // CREDITS.md). Each troop has right-facing idle/walk/attack strips; we flip for
  // left-facing. troopImg[type][state] -> loaded strip image.
  private troopImg: Partial<Record<TroopType, Record<string, HTMLImageElement>>> = {}
  // MCP-generated animated defense strips, keyed by building type.
  private defImg: Partial<Record<BuildingType, HTMLImageElement>> = {}
  // Destroyed/wrecked sprite shown when a defense is knocked out in battle.
  private defDead: Partial<Record<BuildingType, HTMLImageElement>> = {}
  // Rotating-turret assets: static base + one barrel image per level.
  private turretImg: Partial<Record<BuildingType, { base: HTMLImageElement; barrels: HTMLImageElement[] }>> = {}

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.cb = cb
    this.resize()
    this.buildGround()
    this.loadSheets()
    this.bind()
    this.lastFrame = performance.now()
    this.loop(this.lastFrame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.unbind()
  }

  // ---------- coordinate math ----------
  worldOf(gx: number, gy: number) {
    return { x: ((gx - gy) * TILE_W) / 2, y: ((gx + gy) * TILE_H) / 2 }
  }
  gridOfWorld(wx: number, wy: number) {
    return { gx: wx / TILE_W + wy / TILE_H, gy: wy / TILE_H - wx / TILE_W }
  }
  screenToWorld(px: number, py: number) {
    const r = this.canvas.getBoundingClientRect()
    return {
      x: (px - r.left - r.width / 2) / this.cam.zoom + this.cam.x,
      y: (py - r.top - r.height / 2) / this.cam.zoom + this.cam.y,
    }
  }
  screenToGrid(px: number, py: number) {
    const w = this.screenToWorld(px, py)
    const g = this.gridOfWorld(w.x, w.y)
    return { gx: Math.floor(g.gx), gy: Math.floor(g.gy) }
  }

  // ---------- setup ----------
  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    const r = this.canvas.getBoundingClientRect()
    this.canvas.width = Math.round(r.width * this.dpr)
    this.canvas.height = Math.round(r.height * this.dpr)
    // pick a sensible initial zoom for small screens
    if (r.width < 700 && this.time === 0) this.cam.zoom = 0.62
  }

  private buildGround() {
    // Pre-render the whole ground once (world-space) for performance.
    const pad = TILE_W
    const w = GRID * TILE_W + pad * 2
    const h = GRID * TILE_H + pad * 2
    const c = document.createElement("canvas")
    c.width = w
    c.height = h
    const g = c.getContext("2d")!
    g.translate(w / 2, pad)
    for (let gx = 0; gx < GRID; gx++) {
      for (let gy = 0; gy < GRID; gy++) {
        const inBase = gx >= BASE_MIN && gx < BASE_MAX && gy >= BASE_MIN && gy < BASE_MAX
        const even = (gx + gy) % 2 === 0
        const p = this.worldOf(gx, gy)
        g.beginPath()
        g.moveTo(p.x, p.y)
        g.lineTo(p.x + TILE_W / 2, p.y + TILE_H / 2)
        g.lineTo(p.x, p.y + TILE_H)
        g.lineTo(p.x - TILE_W / 2, p.y + TILE_H / 2)
        g.closePath()
        if (inBase) g.fillStyle = even ? "#7fbf4d" : "#77b747"
        else g.fillStyle = even ? "#68a63e" : "#619c39"
        g.fill()
      }
    }
    // base plateau border
    const a = this.worldOf(BASE_MIN, BASE_MIN)
    const b = this.worldOf(BASE_MAX, BASE_MIN)
    const cpt = this.worldOf(BASE_MAX, BASE_MAX)
    const d = this.worldOf(BASE_MIN, BASE_MAX)
    g.beginPath()
    g.moveTo(a.x, a.y)
    g.lineTo(b.x, b.y)
    g.lineTo(cpt.x, cpt.y)
    g.lineTo(d.x, d.y)
    g.closePath()
    g.strokeStyle = "rgba(255,255,255,0.35)"
    g.lineWidth = 3
    g.stroke()
    this.ground = c
    this.groundOffset = { x: -w / 2, y: -pad }
  }
  private groundOffset = { x: 0, y: 0 }

  // ---------- input ----------
  private onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.moved = false
    if (this.pointers.size === 1) {
      this.downAt = { x: e.clientX, y: e.clientY, time: performance.now() }
      this.panStart = { x: e.clientX, y: e.clientY, camX: this.cam.x, camY: this.cam.y }
      // start dragging selected building (home mode)
      if (state.mode === "home" && this.selected && !this.placingType) {
        const g = this.screenToGrid(e.clientX, e.clientY)
        const b = this.selected
        const s = BUILDINGS[b.type].size
        if (g.gx >= b.gx && g.gx < b.gx + s && g.gy >= b.gy && g.gy < b.gy + s) {
          this.dragBuilding = { b, origX: b.gx, origY: b.gy, gx: b.gx, gy: b.gy }
          this.panStart = null
        }
      }
    } else if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()]
      this.pinchStart = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), zoom: this.cam.zoom }
      this.panStart = null
      this.dragBuilding = null
    }
  }

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 8) this.moved = true

    if (this.pinchStart && this.pointers.size === 2) {
      const pts = [...this.pointers.values()]
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      this.cam.zoom = Math.min(2.2, Math.max(0.35, (this.pinchStart.zoom * dist) / this.pinchStart.dist))
      return
    }
    if (this.dragBuilding) {
      const g = this.screenToGrid(e.clientX, e.clientY)
      const s = BUILDINGS[this.dragBuilding.b.type].size
      this.dragBuilding.gx = Math.round(g.gx - s / 2 + 0.5)
      this.dragBuilding.gy = Math.round(g.gy - s / 2 + 0.5)
      return
    }
    if (this.placingType && this.moved) {
      const g = this.screenToGrid(e.clientX, e.clientY)
      const s = BUILDINGS[this.placingType].size
      this.ghost = { gx: Math.round(g.gx - s / 2 + 0.5), gy: Math.round(g.gy - s / 2 + 0.5) }
      return
    }
    if (this.panStart && this.moved) {
      this.cam.x = this.panStart.camX - (e.clientX - this.panStart.x) / this.cam.zoom
      this.cam.y = this.panStart.camY - (e.clientY - this.panStart.y) / this.cam.zoom
      const lim = (GRID * TILE_W) / 2 + 200
      this.cam.x = Math.max(-lim, Math.min(lim, this.cam.x))
      this.cam.y = Math.max(-200, Math.min(GRID * TILE_H + 200, this.cam.y))
    }
  }

  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId)
    this.pinchStart = null
    if (this.dragBuilding) {
      const d = this.dragBuilding
      this.dragBuilding = null
      if (this.moved) {
        if (!moveBuilding(d.b.id, d.gx, d.gy)) {
          // invalid -> revert (moveBuilding left it unchanged)
        }
        return
      }
    }
    if (!this.moved && this.downAt) this.onTap(e.clientX, e.clientY)
    this.panStart = null
    this.downAt = null
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const f = e.deltaY > 0 ? 0.9 : 1.1
    this.cam.zoom = Math.min(2.2, Math.max(0.35, this.cam.zoom * f))
  }

  private bind() {
    this.canvas.addEventListener("pointerdown", this.onPointerDown)
    this.canvas.addEventListener("pointermove", this.onPointerMove)
    this.canvas.addEventListener("pointerup", this.onPointerUp)
    this.canvas.addEventListener("pointercancel", this.onPointerUp)
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false })
    window.addEventListener("resize", this.onResize)
  }
  private unbind() {
    this.canvas.removeEventListener("pointerdown", this.onPointerDown)
    this.canvas.removeEventListener("pointermove", this.onPointerMove)
    this.canvas.removeEventListener("pointerup", this.onPointerUp)
    this.canvas.removeEventListener("pointercancel", this.onPointerUp)
    this.canvas.removeEventListener("wheel", this.onWheel)
    window.removeEventListener("resize", this.onResize)
  }
  private onResize = () => this.resize()

  private onTap(px: number, py: number) {
    if (state.mode === "attack" && this.battle && !this.battle.ended) {
      // deploy troop
      if (!this.selectedTroop) return
      const w = this.screenToWorld(px, py)
      const g = this.gridOfWorld(w.x, w.y)
      if (g.gx < 1 || g.gy < 1 || g.gx > GRID - 1 || g.gy > GRID - 1) return
      if (consumeTroop(this.selectedTroop)) {
        const t = this.battle.deploy(this.selectedTroop, g.gx, g.gy)
        if (!t) {
          // refund if blocked tile
          state.army[this.selectedTroop] = (state.army[this.selectedTroop] ?? 0) + 1
          notify()
        } else {
          advanceTutorial(5)
        }
        const remaining = Object.values(state.army).reduce((a, b) => a + (b ?? 0), 0)
        if (remaining === 0) this.battle.noTroopsRemaining = true
        if ((state.army[this.selectedTroop] ?? 0) === 0) {
          const next = (Object.entries(state.army).find(([, n]) => (n ?? 0) > 0)?.[0] as TroopType) ?? null
          this.selectedTroop = next
        }
        this.cb.onBattleTick()
      }
      return
    }

    if (state.mode !== "home") return

    // placement tap
    if (this.placingType) {
      const def = BUILDINGS[this.placingType]
      const g = this.screenToGrid(px, py)
      const gx = Math.round(g.gx - def.size / 2 + 0.5)
      const gy = Math.round(g.gy - def.size / 2 + 0.5)
      if (isAreaFree(gx, gy, def.size)) {
        const placed = placeBuilding(this.placingType, gx, gy)
        if (placed) {
          this.burst(placed, "spark", 8)
          advanceTutorial(2)
          if (this.placingType !== "wall") {
            this.placingType = null
            this.ghost = null
            this.cb.onPlacementEnd()
          } else {
            this.ghost = { gx, gy }
          }
          return
        }
        // couldn't afford / no builder -> exit placement
        this.placingType = null
        this.ghost = null
        this.cb.onPlacementEnd()
        return
      }
      this.ghost = { gx, gy }
      return
    }

    // select building
    const hit = this.buildingAt(px, py)
    if (hit) {
      // collectors: tap collects
      const gained = collect(hit)
      if (gained.gold > 0 || gained.elixir > 0) {
        const c = this.buildingWorldCenter(hit)
        this.floats.push({
          x: c.x, y: c.y - 40,
          text: `+${fmt(gained.gold || gained.elixir)}`,
          color: gained.gold ? "#ffd93b" : "#ff6ec7",
          t: 0,
        })
        this.burst(hit, "confetti", 10, gained.gold ? "#ffd93b" : "#ff6ec7")
        advanceTutorial(1)
      }
      this.selected = hit
      this.cb.onSelect(hit)
    } else {
      this.selected = null
      this.cb.onSelect(null)
    }
  }

  private buildingAt(px: number, py: number): PlacedBuilding | null {
    const g = this.screenToGrid(px, py)
    // iterate topmost first (higher gx+gy renders in front)
    const sorted = [...state.buildings].sort((a, b) => b.gx + b.gy - (a.gx + a.gy))
    for (const b of sorted) {
      const s = BUILDINGS[b.type].size
      if (g.gx >= b.gx && g.gx < b.gx + s && g.gy >= b.gy && g.gy < b.gy + s) return b
    }
    return null
  }

  private buildingWorldCenter(b: PlacedBuilding) {
    const s = BUILDINGS[b.type].size
    return this.worldOf(b.gx + s / 2, b.gy + s / 2)
  }

  // ---------- public API ----------
  startPlacement(type: BuildingType) {
    this.placingType = type
    this.selected = null
    this.cb.onSelect(null)
    const def = BUILDINGS[type]
    // ghost at camera center
    const g = this.gridOfWorld(this.cam.x, this.cam.y)
    this.ghost = {
      gx: Math.round(Math.min(BASE_MAX - def.size, Math.max(BASE_MIN, g.gx - def.size / 2))),
      gy: Math.round(Math.min(BASE_MAX - def.size, Math.max(BASE_MIN, g.gy - def.size / 2))),
    }
  }
  cancelPlacement() {
    this.placingType = null
    this.ghost = null
  }
  startAttack() {
    this.battle = new Battle(thLevel())
    const first = (Object.entries(state.army).find(([, n]) => (n ?? 0) > 0)?.[0] as TroopType) ?? null
    this.selectedTroop = first
    this.selected = null
    this.cb.onSelect(null)
    this.cam = { x: 0, y: (GRID * TILE_H) / 2, zoom: this.cam.zoom }
    advanceTutorial(4)
  }
  endAttack(surrender: boolean) {
    if (!this.battle) return
    const res = this.battle.result()
    this.battle = null
    void surrender
    finishBattle(res)
  }

  // ---------- render loop ----------
  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, (t - this.lastFrame) / 1000)
    this.lastFrame = t
    this.time += dt

    tick()

    if (state.mode === "attack" && this.battle) {
      this.battle.update(dt)
      this.battleNotifyAcc += dt
      if (this.battleNotifyAcc > 0.25) {
        this.battleNotifyAcc = 0
        this.cb.onBattleTick()
      }
      if (this.battle.ended) {
        this.endAttack(false)
      }
    }

    this.render(dt)
  }

  private render(dt: number) {
    const { ctx, canvas, cam, dpr } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = "#4a8f2e"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(
      cam.zoom * dpr, 0, 0, cam.zoom * dpr,
      dpr * (canvas.width / (2 * dpr) - cam.x * cam.zoom),
      dpr * (canvas.height / (2 * dpr) - cam.y * cam.zoom),
    )

    if (this.ground) ctx.drawImage(this.ground, this.groundOffset.x, this.groundOffset.y)

    const inBattle = state.mode === "attack" && this.battle

    // grid overlay while placing / moving
    if (this.placingType || this.dragBuilding) this.drawGridOverlay()

    // gather renderables and sort by depth
    type R = { depth: number; draw: () => void }
    const items: R[] = []

    if (!inBattle) {
      for (const d of state.decor) {
        const p = this.worldOf(d.gx + 0.5, d.gy + 0.5)
        items.push({
          depth: d.gx + d.gy,
          draw: () => this.drawSprite(d.sprite, p.x, p.y + TILE_H / 2, TILE_W * (d.sprite === "tree" ? 1.3 : 1)),
        })
      }
      for (const b of state.buildings) {
        items.push({ depth: b.gx + b.gy + BUILDINGS[b.type].size, draw: () => this.drawBuilding(b) })
      }
    } else if (this.battle) {
      for (const b of this.battle.buildings) {
        if (b.dead && b.type === "wall") continue
        items.push({ depth: b.gx + b.gy + b.size, draw: () => this.drawBattleBuilding(b) })
      }
      for (const tr of this.battle.troops) {
        if (tr.state === "dead") continue
        items.push({ depth: tr.x + tr.y + 0.6, draw: () => this.drawTroop(tr) })
      }
    }

    items.sort((a, b) => a.depth - b.depth)
    for (const it of items) it.draw()

    // ghost building while placing
    if (this.placingType && this.ghost) this.drawGhost()
    if (this.dragBuilding) this.drawDragPreview()

    // battle projectiles + fx
    if (inBattle && this.battle) this.drawBattleFx()

    // particles + floats
    this.updateParticles(dt)
    this.updateFloats(dt)
  }

  // ---------- drawing helpers ----------
  private diamond(gx: number, gy: number, size: number) {
    const { ctx } = this
    const a = this.worldOf(gx, gy)
    const b = this.worldOf(gx + size, gy)
    const c = this.worldOf(gx + size, gy + size)
    const d = this.worldOf(gx, gy + size)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.lineTo(c.x, c.y)
    ctx.lineTo(d.x, d.y)
    ctx.closePath()
  }

  private drawGridOverlay() {
    const { ctx } = this
    ctx.strokeStyle = "rgba(255,255,255,0.18)"
    ctx.lineWidth = 1
    for (let gx = BASE_MIN; gx < BASE_MAX; gx++) {
      for (let gy = BASE_MIN; gy < BASE_MAX; gy++) {
        this.diamond(gx, gy, 1)
        ctx.stroke()
      }
    }
  }

  private drawSprite(name: string, cx: number, bottomY: number, width: number, alpha = 1, squashT = 0) {
    const { ctx } = this
    const img = getSprite(name)
    if (!img) {
      ctx.fillStyle = "rgba(120,90,60,0.9)"
      ctx.fillRect(cx - width / 2, bottomY - width, width, width)
      return
    }
    const h = (img.height / img.width) * width
    const squash = 1 + squashT
    ctx.globalAlpha = alpha
    // soft programmatic shadow
    ctx.save()
    ctx.fillStyle = "rgba(0,0,0,0.28)"
    ctx.beginPath()
    ctx.ellipse(cx, bottomY - width * 0.14, width * 0.5, width * 0.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    ctx.drawImage(img, cx - width / 2, bottomY - h * squash, width, h * squash)
    ctx.globalAlpha = 1
  }

  private drawBuilding(b: PlacedBuilding) {
    const { ctx } = this
    const def = BUILDINGS[b.type]
    const s = def.size
    const under = isUnderConstruction(b)
    const sprite = def.spriteByLevel ? def.spriteByLevel[Math.min(b.level - 1 + (b.upgrading && !under ? 0 : 0), def.spriteByLevel.length - 1)] : def.sprite
    const bottom = this.worldOf(b.gx + s / 2, b.gy + s / 2)
    // Sink the sprite into its footprint so the base reads as planted in the
    // ground instead of hovering over the front tip of the tile diamond.
    const sink = (b.type === "wall" ? 0.06 : 0.2) * s * TILE_H
    const bottomY = bottom.y + (s * TILE_H) / 2 + sink
    const width = s * TILE_W * (b.type === "wall" ? 0.8 : 0.98)

    // selected highlight
    if (this.selected?.id === b.id) {
      this.diamond(b.gx, b.gy, s)
      ctx.fillStyle = "rgba(255,255,255,0.25)"
      ctx.fill()
      ctx.strokeStyle = "rgba(255,255,255,0.8)"
      ctx.lineWidth = 2
      ctx.stroke()
    }

    // idle animation: soft breathing squash, unique phase per building
    const squashT = b.type === "wall" ? 0 : Math.sin(this.time * 1.6 + b.id * 1.7) * 0.008

    // packed-dirt foundation so the building reads as planted in the terrain
    if (b.type !== "wall") this.drawFoundation(bottom.x, bottomY, width)

    // Animated defenses render from their MCP spritesheet; at home they rest on
    // the idle frame (frame 0) — they only fire during an attack, not on their own.
    if (this.defImg[b.type] && !under && this.drawDefenseSprite(b.type, bottom.x, bottomY, width, 0, 1, false)) {
      // drawn from sheet
    } else {
      this.drawSprite(sprite, bottom.x, bottomY, width, under ? 0.55 : 1, squashT)
    }

    // living idle effects
    if (!under) {
      if (b.type === "townhall" || b.type === "builderhut") {
        if (Math.random() < 0.025) {
          this.particles.push({
            x: bottom.x + width * 0.05, y: bottomY - width * 0.75,
            vx: (Math.random() - 0.5) * 4, vy: -14 - Math.random() * 8,
            t: 0, life: 1.6, size: 4 + Math.random() * 4, color: "rgba(230,230,230,0.5)", kind: "smoke",
          })
        }
      }
      if (b.type === "elixircollector" || b.type === "elixirstorage") {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4 + b.id)
        ctx.save()
        ctx.globalAlpha = 0.10 + pulse * 0.10
        ctx.fillStyle = "#ff6ec7"
        ctx.beginPath()
        ctx.ellipse(bottom.x, bottomY - width * 0.5, width * 0.4, width * 0.4, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      // legacy procedural turret only for defenses without an animated sheet
      if (def.category === "defense" && b.type !== "wall" && !this.defImg[b.type]) {
        const idleAngle = Math.sin(this.time * 0.5 + b.id * 1.3) * 1.15 - Math.PI / 2
        this.drawDefenseTurret(b.type, bottom.x, bottomY, width, idleAngle, 0)
      }
    }

    // collector-full badge
    const lvl = def.levels[b.level - 1]
    if (!under && lvl.production && (b.stored ?? 0) > (lvl.capacity ?? 1) * 0.2) {
      const bob = Math.sin(this.time * 3 + b.id) * 3
      const y = bottomY - width * 0.95 + bob
      ctx.save()
      ctx.beginPath()
      ctx.arc(bottom.x, y, 11, 0, Math.PI * 2)
      ctx.fillStyle = b.type === "goldmine" ? "#ffd93b" : "#ff6ec7"
      ctx.fill()
      ctx.strokeStyle = "rgba(0,0,0,0.35)"
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = "rgba(0,0,0,0.55)"
      ctx.font = "bold 13px sans-serif"
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(b.type === "goldmine" ? "G" : "E", bottom.x, y + 1)
      ctx.restore()
    }

    // construction progress bar + sparks
    if (under && b.buildEndsAt && b.buildTotal) {
      const remain = (b.buildEndsAt - Date.now()) / 1000
      const prog = 1 - remain / b.buildTotal
      const barW = Math.max(50, width * 0.6)
      const y = bottomY - width * 0.9
      ctx.fillStyle = "rgba(0,0,0,0.45)"
      ctx.fillRect(bottom.x - barW / 2, y, barW, 8)
      ctx.fillStyle = "#4fd35c"
      ctx.fillRect(bottom.x - barW / 2 + 1, y + 1, (barW - 2) * Math.max(0, Math.min(1, prog)), 6)
      if (Math.random() < 0.08) {
        this.particles.push({
          x: bottom.x + (Math.random() - 0.5) * width * 0.5,
          y: bottomY - Math.random() * width * 0.4,
          vx: (Math.random() - 0.5) * 30, vy: -30 - Math.random() * 20,
          t: 0, life: 0.5, size: 2.5, color: "#ffcf4d", kind: "spark",
        })
      }
    }

    // level pips (small dots)
    if (b.type !== "wall" && b.level > 1) {
      ctx.save()
      for (let i = 0; i < b.level; i++) {
        ctx.beginPath()
        ctx.arc(bottom.x - 12 + i * 12, bottomY + 8, 3.5, 0, Math.PI * 2)
        ctx.fillStyle = "#ffd93b"
        ctx.fill()
        ctx.strokeStyle = "rgba(0,0,0,0.4)"
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  private drawGhost() {
    if (!this.placingType || !this.ghost) return
    const { ctx } = this
    const def = BUILDINGS[this.placingType]
    const valid = isAreaFree(this.ghost.gx, this.ghost.gy, def.size)
    this.diamond(this.ghost.gx, this.ghost.gy, def.size)
    ctx.fillStyle = valid ? "rgba(80,220,90,0.4)" : "rgba(230,60,60,0.4)"
    ctx.fill()
    ctx.strokeStyle = valid ? "rgba(80,220,90,0.9)" : "rgba(230,60,60,0.9)"
    ctx.lineWidth = 2
    ctx.stroke()
    const bottom = this.worldOf(this.ghost.gx + def.size / 2, this.ghost.gy + def.size / 2)
    const sprite = def.spriteByLevel ? def.spriteByLevel[0] : def.sprite
    this.drawSprite(sprite, bottom.x, bottom.y + (def.size * TILE_H) / 2, def.size * TILE_W * 0.92, 0.7)
  }

  private drawDragPreview() {
    if (!this.dragBuilding) return
    const { ctx } = this
    const d = this.dragBuilding
    const def = BUILDINGS[d.b.type]
    const valid = isAreaFree(d.gx, d.gy, def.size, d.b.id)
    this.diamond(d.gx, d.gy, def.size)
    ctx.fillStyle = valid ? "rgba(80,220,90,0.4)" : "rgba(230,60,60,0.4)"
    ctx.fill()
  }

  // ---------- battle drawing ----------
  private drawBattleBuilding(b: import("./combat").BattleBuilding) {
    const { ctx } = this
    const def = BUILDINGS[b.type]
    const sprite = def.spriteByLevel ? def.spriteByLevel[Math.min(b.level - 1, def.spriteByLevel.length - 1)] : def.sprite
    const bottom = this.worldOf(b.gx + b.size / 2, b.gy + b.size / 2)
    const sink = (b.type === "wall" ? 0.06 : 0.2) * b.size * TILE_H
    const bottomY = bottom.y + (b.size * TILE_H) / 2 + sink
    const width = b.size * TILE_W * (b.type === "wall" ? 0.8 : 0.98)

    if (b.dead) {
      const dead = this.defDead[b.type]
      if (dead && dead.complete && dead.naturalWidth > 0) {
        // proper wrecked sprite for animated defenses
        this.drawFoundation(bottom.x, bottomY, width)
        const w = width * (DEF_SHEETS[b.type]?.widen ?? 1.3)
        const h = (dead.height / dead.width) * w
        ctx.save()
        ctx.imageSmoothingEnabled = true
        ctx.drawImage(dead, bottom.x - w / 2, bottomY - h, w, h)
        ctx.restore()
      } else {
        // generic rubble ellipse for everything else
        ctx.save()
        ctx.fillStyle = "rgba(80,70,60,0.8)"
        ctx.beginPath()
        ctx.ellipse(bottom.x, bottomY - 6, width * 0.35, width * 0.14, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      return
    }

    if (b.type !== "wall") this.drawFoundation(bottom.x, bottomY, width)

    const shake = b.hitFlash > 0 ? Math.sin(this.time * 60) * 2.5 : 0

    // Animated defenses: pick a frame from the shot's recoil and flip toward the
    // target so the barrel / bow / bolt fires in the aimed screen direction.
    if (this.defImg[b.type]) {
      const frame = b.recoil > 0.6 ? 2 : b.recoil > 0.25 ? 3 : 0
      const flip = Math.cos(b.turretAngle) < -0.12
      this.drawDefenseSprite(b.type, bottom.x + shake, bottomY, width, frame, 1, flip)
    } else {
      this.drawSprite(sprite, bottom.x + shake, bottomY, width)
      // Static-art defenses get a procedural articulated turret instead.
      if (def.category === "defense" && b.type !== "wall") {
        this.drawDefenseTurret(b.type, bottom.x + shake, bottomY, width, b.turretAngle, b.recoil)
      }
    }

    // hp bar if damaged
    if (b.hp < b.maxHp) {
      const barW = Math.max(40, width * 0.55)
      const y = bottomY - width * 0.85
      ctx.fillStyle = "rgba(0,0,0,0.5)"
      ctx.fillRect(bottom.x - barW / 2, y, barW, 6)
      const p = Math.max(0, b.hp / b.maxHp)
      ctx.fillStyle = p > 0.5 ? "#4fd35c" : p > 0.25 ? "#ffcf4d" : "#e64a4a"
      ctx.fillRect(bottom.x - barW / 2 + 1, y + 1, (barW - 2) * p, 4)
    }
  }

  // Articulated, animated turret drawn on top of a defense sprite. `angle` is the
  // screen-space aim angle (0 = pointing right), `recoil` runs 1 -> 0 after a shot.
  // Shared by battle mode (real aim/recoil) and home mode (idle scanning).
  private drawDefenseTurret(
    type: BuildingType,
    cx: number,
    bottomY: number,
    width: number,
    angle: number,
    recoil: number,
  ) {
    const { ctx } = this
    const firing = recoil > 0.72

    if (type === "cannon") {
      const pivotY = bottomY - width * 0.31
      const barrelLength = width * 0.34
      const rec = recoil * width * 0.055
      ctx.save()
      ctx.translate(cx, pivotY)
      ctx.rotate(angle)
      ctx.translate(-rec, 0)
      ctx.lineCap = "round"
      ctx.strokeStyle = "#17191c"
      ctx.lineWidth = Math.max(12, width * 0.105)
      ctx.beginPath()
      ctx.moveTo(-width * 0.03, 0)
      ctx.lineTo(barrelLength, 0)
      ctx.stroke()
      ctx.strokeStyle = "#626970"
      ctx.lineWidth = Math.max(6, width * 0.055)
      ctx.beginPath()
      ctx.moveTo(0, -1)
      ctx.lineTo(barrelLength, -1)
      ctx.stroke()
      ctx.fillStyle = "#22262a"
      ctx.beginPath()
      ctx.arc(barrelLength, 0, width * 0.07, 0, Math.PI * 2)
      ctx.fill()
      if (firing) {
        ctx.fillStyle = "rgba(255,190,55,0.95)"
        ctx.beginPath()
        ctx.moveTo(barrelLength + width * 0.04, 0)
        ctx.lineTo(barrelLength + width * 0.2, -width * 0.07)
        ctx.lineTo(barrelLength + width * 0.15, 0)
        ctx.lineTo(barrelLength + width * 0.2, width * 0.07)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
      return
    }

    if (type === "archertower") {
      // A hooded archer that rotates to face the target and draws/looses a bow.
      // recoil ~1 right after a shot => string released; recoil ~0 => arrow nocked.
      const pivotY = bottomY - width * 0.52
      ctx.save()
      ctx.translate(cx, pivotY)
      ctx.rotate(angle)
      // archer body + head
      ctx.fillStyle = "#5b4636"
      ctx.beginPath()
      ctx.ellipse(-width * 0.03, 0, width * 0.075, width * 0.1, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = "#e2b98d"
      ctx.beginPath()
      ctx.arc(-width * 0.03, -width * 0.075, width * 0.04, 0, Math.PI * 2)
      ctx.fill()
      // bow limbs
      const bowX = width * 0.12
      const bowR = width * 0.13
      ctx.strokeStyle = "#4a2f16"
      ctx.lineWidth = Math.max(3, width * 0.022)
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.arc(bowX, 0, bowR, -1.15, 1.15)
      ctx.stroke()
      const topX = bowX + Math.cos(-1.15) * bowR
      const topY = Math.sin(-1.15) * bowR
      const botX = bowX + Math.cos(1.15) * bowR
      const botY = Math.sin(1.15) * bowR
      const pull = (1 - Math.min(1, recoil)) * width * 0.1 // pulled back when loaded
      const nockX = bowX - pull
      // arrow (visible while nocked, gone right after release)
      if (recoil < 0.5) {
        ctx.strokeStyle = "#3a2a1a"
        ctx.lineWidth = Math.max(2, width * 0.014)
        ctx.beginPath()
        ctx.moveTo(nockX, 0)
        ctx.lineTo(bowX + bowR * 0.9, 0)
        ctx.stroke()
      }
      // bowstring
      ctx.strokeStyle = "rgba(240,240,240,0.9)"
      ctx.lineWidth = Math.max(1.4, width * 0.009)
      ctx.beginPath()
      ctx.moveTo(topX, topY)
      ctx.lineTo(nockX, 0)
      ctx.lineTo(botX, botY)
      ctx.stroke()
      ctx.restore()
      return
    }

    if (type === "mortar") {
      // Stubby cauldron-tube that swivels toward the target azimuth and kicks back
      // with a smoke puff when it lobs a shell.
      const pivotY = bottomY - width * 0.26
      const rec = recoil * width * 0.05
      const len = width * 0.19
      ctx.save()
      ctx.translate(cx, pivotY)
      ctx.rotate(angle)
      ctx.translate(-rec, 0)
      ctx.lineCap = "round"
      ctx.strokeStyle = "#2b2e33"
      ctx.lineWidth = Math.max(16, width * 0.17)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(len, 0)
      ctx.stroke()
      // bore
      ctx.fillStyle = "#0e0f11"
      ctx.beginPath()
      ctx.arc(len, 0, width * 0.088, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = "#494f56"
      ctx.lineWidth = Math.max(2, width * 0.02)
      ctx.beginPath()
      ctx.arc(len, 0, width * 0.088, 0, Math.PI * 2)
      ctx.stroke()
      if (recoil > 0.35) {
        ctx.fillStyle = `rgba(210,210,210,${recoil * 0.5})`
        ctx.beginPath()
        ctx.arc(len + width * 0.12, -width * 0.04, width * 0.11 * recoil, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
      return
    }

    if (type === "wizardtower") {
      // A floating arcane orb that pulses while idle and flares white on discharge.
      const orbY = bottomY - width * 0.56
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6 + cx)
      const r = width * 0.085 * (1 + pulse * 0.18 + recoil * 0.6)
      const glow = ctx.createRadialGradient(cx, orbY, 0, cx, orbY, r * 2.6)
      glow.addColorStop(0, `rgba(120,210,255,${0.45 + recoil * 0.45})`)
      glow.addColorStop(1, "rgba(120,210,255,0)")
      ctx.save()
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(cx, orbY, r * 2.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = firing ? "#ffffff" : "#a9e2ff"
      ctx.beginPath()
      ctx.arc(cx, orbY, r, 0, Math.PI * 2)
      ctx.fill()
      // crackling sparks around the orb
      for (let i = 0; i < 3; i++) {
        const a = this.time * 4 + i * 2.1 + cx
        const rr = r * (1.6 + 0.4 * Math.sin(this.time * 9 + i))
        ctx.strokeStyle = "rgba(180,235,255,0.7)"
        ctx.lineWidth = Math.max(1, width * 0.008)
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * r, orbY + Math.sin(a) * r)
        ctx.lineTo(cx + Math.cos(a) * rr, orbY + Math.sin(a) * rr)
        ctx.stroke()
      }
      ctx.restore()
      return
    }
  }

  private loadSheets() {
    for (const type of Object.keys(TROOP_SHEETS) as TroopType[]) {
      const states: Record<string, HTMLImageElement> = {}
      for (const st of ["idle", "walk", "attack"]) {
        const img = new Image()
        img.src = `/sheets/${type}/${st}.png`
        states[st] = img
      }
      this.troopImg[type] = states
    }
    for (const type of Object.keys(DEF_SHEETS) as BuildingType[]) {
      const img = new Image()
      img.src = `/sheets/defenses/${type}.png`
      this.defImg[type] = img
      const dead = new Image()
      dead.src = `/sheets/defenses/${type}-destroyed.png`
      this.defDead[type] = dead
    }
    for (const type of Object.keys(TURRETS) as BuildingType[]) {
      const cfg = TURRETS[type]!
      const base = new Image()
      base.src = `/sheets/turret/${cfg.base}.png`
      const barrels = cfg.barrels.map((n) => {
        const img = new Image()
        img.src = `/sheets/turret/${n}.png`
        return img
      })
      this.turretImg[type] = { base, barrels }
    }
  }

  // Draw a rotating turret: flattened base plate at the footprint center and a
  // barrel rotated to `angle` (screen-space; 0 = pointing right). `recoil` 1->0
  // pulls the barrel back along its axis and shows a muzzle flash when fresh.
  private drawRotatingTurret(
    type: BuildingType,
    cx: number,
    centerY: number,
    foot: number,
    level: number,
    angle: number,
    recoil: number,
    alpha: number,
  ): boolean {
    const cfg = TURRETS[type]
    const set = this.turretImg[type]
    if (!cfg || !set) return false
    const barrel = set.barrels[Math.min(level - 1, set.barrels.length - 1)]
    if (!set.base.complete || !set.base.naturalWidth || !barrel.complete || !barrel.naturalWidth) return false
    const { ctx } = this

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.imageSmoothingEnabled = true
    // static base, squashed to lie on the isometric ground
    const bw = foot * cfg.baseScale
    const bh = bw * (set.base.height / set.base.width) * 0.6
    ctx.drawImage(set.base, cx - bw / 2, centerY - bh / 2, bw, bh)

    // rotating barrel around its mount pivot
    const bl = foot * cfg.barrelScale
    const bwid = bl * (barrel.width / barrel.height)
    ctx.translate(cx, centerY - foot * 0.03)
    ctx.rotate(angle + Math.PI / 2)
    ctx.translate(0, recoil * bl * 0.14) // recoil kick along the barrel axis
    ctx.drawImage(barrel, -bwid / 2, -bl * cfg.pivotRatio, bwid, bl)
    // muzzle flash right after a shot
    if (recoil > 0.7) {
      const my = -bl * cfg.pivotRatio - foot * 0.02
      ctx.fillStyle = "rgba(255,190,55,0.95)"
      ctx.beginPath()
      ctx.moveTo(0, my)
      ctx.lineTo(-foot * 0.05, my - foot * 0.1)
      ctx.lineTo(0, my - foot * 0.07)
      ctx.lineTo(foot * 0.05, my - foot * 0.1)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = "rgba(255,235,140,0.9)"
      ctx.beginPath()
      ctx.arc(0, my - foot * 0.03, foot * 0.035, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    return true
  }

  // Draw one frame of an animated defense strip, bottom-anchored + flippable.
  // A soft packed-earth patch drawn on the ground under a building so its base
  // visibly meets the terrain instead of hovering over the grass.
  private drawFoundation(cx: number, groundY: number, width: number) {
    const { ctx } = this
    ctx.save()
    ctx.fillStyle = "rgba(74,58,36,0.30)"
    ctx.beginPath()
    ctx.ellipse(cx, groundY, width * 0.52, width * 0.23, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "rgba(60,46,28,0.22)"
    ctx.beginPath()
    ctx.ellipse(cx, groundY + width * 0.02, width * 0.4, width * 0.17, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawDefenseSprite(
    type: BuildingType,
    cx: number,
    bottomY: number,
    footWidth: number,
    frame: number,
    alpha: number,
    flip: boolean,
  ) {
    const img = this.defImg[type]
    const cfg = DEF_SHEETS[type]
    if (!img || !cfg || !img.complete || img.naturalWidth === 0) return false
    const fw = img.width / cfg.frames
    const fh = img.height
    const w = footWidth * cfg.widen
    const h = (fh / fw) * w
    const { ctx } = this
    ctx.save()
    ctx.globalAlpha = alpha
    // contact shadow sized to the tile footprint, not the padded frame
    ctx.fillStyle = "rgba(0,0,0,0.28)"
    ctx.beginPath()
    ctx.ellipse(cx, bottomY - footWidth * 0.04, footWidth * 0.44, footWidth * 0.17, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.translate(cx, bottomY)
    if (flip) ctx.scale(-1, 1)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(img, Math.floor(frame) * fw, 0, fw, fh, -w / 2, -h, w, h)
    ctx.restore()
    return true
  }


  private drawTroop(tr: import("./combat").BattleTroop) {
    const { ctx } = this
    const cfg = TROOP_SHEETS[tr.type]
    const p = this.worldOf(tr.x, tr.y)
    const groundY = p.y + TILE_H / 2

    const st = tr.state === "attack" ? "attack" : tr.state === "walk" ? "walk" : "idle"
    const img = this.troopImg[tr.type]?.[st]
    const alpha = tr.state === "dying" ? Math.max(0, 1 - tr.deathT / 0.6) : 1

    if (!img || !img.complete || img.naturalWidth === 0) {
      // fallback marker until the sheet finishes loading
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.fillStyle = "#c9702f"
      ctx.beginPath()
      ctx.ellipse(p.x, groundY - cfg.height * 0.3, 10, cfg.height * 0.3, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      return
    }

    const nFrames = cfg.frames[st as keyof typeof cfg.frames]
    const fw = img.width / nFrames
    const fh = img.height
    const h = cfg.height
    const w = (fw / fh) * h

    // pick the frame for this animation state
    let frame = 0
    if (st === "walk") frame = Math.floor(tr.walkT * cfg.walkFps) % nFrames
    else if (st === "attack") frame = Math.min(nFrames - 1, Math.floor((tr.attackT / 0.8) * nFrames))
    else frame = Math.floor(this.time * cfg.idleFps) % nFrames

    // subtle walk bob for extra life (the sheet already animates the legs)
    const bob = st === "walk" ? Math.abs(Math.sin(tr.walkT * cfg.walkFps * Math.PI)) * 1.5 : 0

    ctx.save()
    ctx.globalAlpha = alpha
    // soft contact shadow sized to the character, not the (often wide) frame
    ctx.fillStyle = "rgba(0,0,0,0.22)"
    ctx.beginPath()
    ctx.ellipse(p.x, groundY, Math.min(w, h) * 0.32, Math.min(w, h) * 0.13, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.translate(p.x, groundY - bob)
    if (tr.facing === -1) ctx.scale(-1, 1)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(img, frame * fw, 0, fw, fh, -w / 2, -h, w, h)
    ctx.restore()

    // hp bar
    if (tr.hp < tr.maxHp && tr.state !== "dying") {
      const barW = Math.max(26, h * 0.3)
      ctx.fillStyle = "rgba(0,0,0,0.5)"
      ctx.fillRect(p.x - barW / 2, groundY - h - 8, barW, 4)
      ctx.fillStyle = "#4fd35c"
      ctx.fillRect(p.x - barW / 2, groundY - h - 8, barW * Math.max(0, tr.hp / tr.maxHp), 4)
    }
  }

  private drawBattleFx() {
    if (!this.battle) return
    const { ctx } = this
    for (const pr of this.battle.projectiles) {
      const from = this.worldOf(pr.x, pr.y)
      const arcY = Math.sin(Math.min(1, pr.t) * Math.PI) * pr.arc * TILE_H * 2
      const x = from.x
      const y = from.y - arcY - 14
      ctx.save()
      if (pr.kind === "cannon") {
        ctx.fillStyle = "#333"
        ctx.beginPath()
        ctx.arc(x, y, 5, 0, Math.PI * 2)
        ctx.fill()
      } else if (pr.kind === "mortar") {
        ctx.fillStyle = "#222"
        ctx.beginPath()
        ctx.arc(x, y, 7, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = "#ff9c2d"
        ctx.lineWidth = 2
        ctx.stroke()
      } else if (pr.kind === "fireball" || pr.kind === "troop-fire") {
        ctx.fillStyle = "#ff9c2d"
        ctx.beginPath()
        ctx.arc(x, y, 6, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = "rgba(255,220,80,0.6)"
        ctx.beginPath()
        ctx.arc(x, y, 10, 0, Math.PI * 2)
        ctx.fill()
      } else {
        // arrow
        const dx = pr.tx - pr.sx
        const dy = pr.ty - pr.sy
        const ang = Math.atan2(dy * (TILE_H / 2), dx * (TILE_W / 2))
        ctx.translate(x, y)
        ctx.rotate(ang)
        ctx.strokeStyle = "#7a4b21"
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(-8, 0)
        ctx.lineTo(8, 0)
        ctx.stroke()
        ctx.fillStyle = "#ddd"
        ctx.beginPath()
        ctx.moveTo(8, 0)
        ctx.lineTo(3, -3)
        ctx.lineTo(3, 3)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
    }
    for (const f of this.battle.fx) {
      const p = this.worldOf(f.x, f.y)
      const prog = f.t / 0.6
      ctx.save()
      ctx.globalAlpha = 1 - prog
      if (f.kind === "explosion") {
        ctx.fillStyle = "#ff9c2d"
        ctx.beginPath()
        ctx.arc(p.x, p.y - 8, 8 + prog * 26, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = "rgba(255,230,120,0.7)"
        ctx.beginPath()
        ctx.arc(p.x, p.y - 8, 4 + prog * 14, 0, Math.PI * 2)
        ctx.fill()
      } else if (f.kind === "smoke") {
        ctx.fillStyle = "rgba(200,200,200,0.6)"
        ctx.beginPath()
        ctx.arc(p.x, p.y - 10 - prog * 18, 6 + prog * 10, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.fillStyle = "#fff"
        ctx.beginPath()
        ctx.arc(p.x, p.y - 8, 3 + prog * 8, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  // ---------- particles & floats ----------
  private burst(b: PlacedBuilding, kind: Particle["kind"], n: number, color = "#ffd93b") {
    const c = this.buildingWorldCenter(b)
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: c.x, y: c.y - 20,
        vx: (Math.random() - 0.5) * 90,
        vy: -40 - Math.random() * 70,
        t: 0, life: 0.8 + Math.random() * 0.4,
        size: 3 + Math.random() * 3,
        color, kind,
      })
    }
  }

  private updateParticles(dt: number) {
    const { ctx } = this
    for (const p of this.particles) {
      p.t += dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.kind === "confetti" || p.kind === "spark") p.vy += 160 * dt
      if (p.kind === "smoke") {
        p.vy *= 0.995
        p.size += dt * 6
      }
      const a = Math.max(0, 1 - p.t / p.life)
      ctx.save()
      ctx.globalAlpha = a * (p.kind === "smoke" ? 0.5 : 1)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    this.particles = this.particles.filter((p) => p.t < p.life)
  }

  private updateFloats(dt: number) {
    const { ctx } = this
    for (const f of this.floats) {
      f.t += dt
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.2)
      ctx.font = "bold 22px sans-serif"
      ctx.textAlign = "center"
      ctx.lineWidth = 4
      ctx.strokeStyle = "rgba(0,0,0,0.5)"
      ctx.strokeText(f.text, f.x, f.y - f.t * 40)
      ctx.fillStyle = f.color
      ctx.fillText(f.text, f.x, f.y - f.t * 40)
      ctx.restore()
    }
    this.floats = this.floats.filter((f) => f.t < 1.2)
  }
}
