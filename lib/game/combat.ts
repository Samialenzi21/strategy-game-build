// Battle simulation: enemy base layouts, troop AI (targeting, simple wall-aware
// pathing), defense targeting, projectiles, destruction % and star scoring.

import { BUILDINGS, GRID, TROOPS, TILE_H, TILE_W, type BuildingType, type TroopType } from "./config"
import type { BattleResult } from "./state"

export interface BattleBuilding {
  id: number
  type: BuildingType
  level: number
  gx: number
  gy: number
  size: number
  hp: number
  maxHp: number
  dps: number
  range: number
  splash: number
  attackSpeed: number
  cooldown: number
  dead: boolean
  hitFlash: number // seconds remaining of hit shake
  turretAngle: number // screen-space angle used by rotating defenses
  recoil: number
}

export type TroopState = "walk" | "attack" | "dying" | "dead"

export interface BattleTroop {
  id: number
  type: TroopType
  x: number // grid coords (float)
  y: number
  hp: number
  maxHp: number
  target: BattleBuilding | null
  state: TroopState
  facing: 1 | -1
  attackT: number // attack cycle timer
  deathT: number
  walkT: number
  vx: number
  vy: number
  path: Array<{ x: number; y: number }>
  pathTargetId: number
  repathT: number
}

export interface Projectile {
  x: number
  y: number
  sx: number
  sy: number
  tx: number
  ty: number
  t: number // 0..1 progress
  speed: number // progress per second
  kind: "cannon" | "arrow" | "mortar" | "fireball" | "troop-arrow" | "troop-fire"
  damage: number
  splash: number
  arc: number // arc height in px-equivalent grid units
  targetTroopId?: number
  targetBuildingId?: number
}

export interface Fx {
  kind: "hit" | "explosion" | "smoke" | "spark"
  x: number
  y: number
  t: number
}

// Hand-crafted enemy layouts per player TH level (positions on the 40x40 grid).
function enemyLayout(th: number): Array<{ type: BuildingType; level: number; gx: number; gy: number }> {
  const L: Array<{ type: BuildingType; level: number; gx: number; gy: number }> = []
  const add = (type: BuildingType, level: number, gx: number, gy: number) => L.push({ type, level, gx, gy })

  add("townhall", th, 18, 18)
  add("goldmine", th, 12, 14)
  add("elixircollector", th, 25, 14)
  add("goldstorage", th, 12, 24)
  add("elixirstorage", th, 25, 24)
  add("cannon", th, 15, 11)
  add("cannon", th, 23, 26)
  add("barracks", 1, 27, 19)
  add("armycamp", 1, 9, 19)

  if (th >= 2) {
    add("archertower", th - 1, 15, 26)
    add("archertower", th - 1, 23, 11)
    add("mortar", th - 1, 19, 14)
    add("clancastle", 1, 14, 19)
  }
  if (th >= 3) {
    add("wizardtower", 1, 19, 25)
    add("cannon", 3, 10, 10)
  }

  // wall ring around the core
  const w = th >= 2 ? 2 : 1
  const ring = { x0: 15, y0: 15, x1: 24, y1: 24 }
  for (let x = ring.x0; x <= ring.x1; x++) {
    add("wall", w, x, ring.y0 - 1)
    add("wall", w, x, ring.y1 + 1)
  }
  for (let y = ring.y0 - 1; y <= ring.y1 + 1; y++) {
    add("wall", w, ring.x0 - 1, y)
    add("wall", w, ring.x1 + 1, y)
  }
  return L
}

const LOOT_POOL: Record<number, { gold: number; elixir: number }> = {
  1: { gold: 900, elixir: 900 },
  2: { gold: 3200, elixir: 3200 },
  3: { gold: 9000, elixir: 9000 },
}

let idc = 1

export class Battle {
  buildings: BattleBuilding[] = []
  troops: BattleTroop[] = []
  projectiles: Projectile[] = []
  fx: Fx[] = []
  timeLeft = 120
  started = false
  ended = false
  thLevel: number
  lootedGold = 0
  lootedElixir = 0
  private lootPool: { gold: number; elixir: number }

  constructor(playerTh: number) {
    this.thLevel = playerTh
    this.lootPool = LOOT_POOL[playerTh] ?? LOOT_POOL[1]
    for (const item of enemyLayout(playerTh)) {
      const def = BUILDINGS[item.type]
      const lvl = def.levels[item.level - 1]
      this.buildings.push({
        id: idc++,
        type: item.type,
        level: item.level,
        gx: item.gx,
        gy: item.gy,
        size: def.size,
        hp: lvl.hp,
        maxHp: lvl.hp,
        dps: lvl.dps ?? 0,
        range: lvl.range ?? 0,
        splash: lvl.splash ?? 0,
        attackSpeed: lvl.attackSpeed ?? 1,
        cooldown: Math.random() * 0.5,
        dead: false,
        hitFlash: 0,
        turretAngle: -Math.PI / 2,
        recoil: 0,
      })
    }
  }

  center(b: BattleBuilding): { x: number; y: number } {
    return { x: b.gx + b.size / 2, y: b.gy + b.size / 2 }
  }

  isTileBlocked(gx: number, gy: number): boolean {
    for (const b of this.buildings) {
      if (b.dead) continue
      if (gx >= b.gx && gx < b.gx + b.size && gy >= b.gy && gy < b.gy + b.size) return true
    }
    return false
  }

  deploy(type: TroopType, x: number, y: number): BattleTroop | null {
    if (this.isTileBlocked(Math.floor(x), Math.floor(y))) return null
    const def = TROOPS[type]
    const t: BattleTroop = {
      id: idc++,
      type,
      x,
      y,
      hp: def.hp,
      maxHp: def.hp,
      target: null,
      state: "walk",
      facing: 1,
      attackT: 0,
      deathT: 0,
      walkT: Math.random() * 10,
      vx: 0,
      vy: 0,
      path: [],
      pathTargetId: -1,
      repathT: 0,
    }
    this.troops.push(t)
    this.started = true
    return t
  }

  private pickTarget(t: BattleTroop): BattleBuilding | null {
    const def = TROOPS[t.type]
    const alive = this.buildings.filter((b) => !b.dead && b.type !== "wall")
    if (!alive.length) return null
    let pool = alive
    if (def.preferred === "defense") {
      const defs = alive.filter((b) => b.dps > 0)
      if (defs.length) pool = defs
    } else if (def.preferred === "resource") {
      const res = alive.filter((b) => BUILDINGS[b.type].category === "resource" || b.type === "townhall")
      if (res.length) pool = res
    }
    let best: BattleBuilding | null = null
    let bd = Number.POSITIVE_INFINITY
    for (const b of pool) {
      const c = this.center(b)
      const d = (c.x - t.x) ** 2 + (c.y - t.y) ** 2
      if (d < bd) {
        bd = d
        best = b
      }
    }
    return best
  }

  // Wall lookup for the pathfinder + waypoint attacks.
  private wallAt(gx: number, gy: number): BattleBuilding | null {
    for (const b of this.buildings) {
      if (b.dead || b.type !== "wall") continue
      if (b.gx === gx && b.gy === gy) return b
    }
    return null
  }

  // Cost-aware A*: moving one tile costs its travel time; a wall tile additionally
  // costs the time this troop needs to break it (hp / dps). This makes troops walk
  // around long wall lines to an opening — or break exactly ONE wall when that is
  // genuinely faster — instead of chewing through many walls in a straight line.
  private findPath(t: BattleTroop, target: BattleBuilding): Array<{ x: number; y: number }> {
    const def = TROOPS[t.type]
    const moveCost = 1 / Math.max(0.1, def.speed) // seconds per tile
    const wallExtra = (b: BattleBuilding) => b.hp / Math.max(1, def.dps) + 1.5 // break time + commitment penalty

    // occupancy: -1 free, -2 solid building (impassable), >=0 wall building id index
    const occ = new Int32Array(GRID * GRID).fill(-1)
    const wallRef: BattleBuilding[] = []
    for (const b of this.buildings) {
      if (b.dead) continue
      const isTarget = b.id === target.id
      for (let x = b.gx; x < b.gx + b.size; x++) {
        for (let y = b.gy; y < b.gy + b.size; y++) {
          if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue
          if (isTarget) continue // target tiles stay walkable so goal is reachable
          if (b.type === "wall") {
            occ[y * GRID + x] = wallRef.length
            wallRef.push(b)
          } else {
            occ[y * GRID + x] = -2
          }
        }
      }
    }

    const sx = Math.max(0, Math.min(GRID - 1, Math.round(t.x - 0.5)))
    const sy = Math.max(0, Math.min(GRID - 1, Math.round(t.y - 0.5)))
    const tc = this.center(target)
    const goalX = Math.max(0, Math.min(GRID - 1, Math.floor(tc.x)))
    const goalY = Math.max(0, Math.min(GRID - 1, Math.floor(tc.y)))

    const g = new Float64Array(GRID * GRID).fill(Number.POSITIVE_INFINITY)
    const parent = new Int32Array(GRID * GRID).fill(-1)
    const closed = new Uint8Array(GRID * GRID)
    const startIdx = sy * GRID + sx
    g[startIdx] = 0
    // simple binary heap of [f, idx]
    const heap: Array<[number, number]> = [[0, startIdx]]
    const push = (f: number, idx: number) => {
      heap.push([f, idx])
      let i = heap.length - 1
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heap[p][0] <= heap[i][0]) break
        ;[heap[p], heap[i]] = [heap[i], heap[p]]
        i = p
      }
    }
    const pop = (): [number, number] | undefined => {
      if (!heap.length) return undefined
      const top = heap[0]
      const last = heap.pop()!
      if (heap.length) {
        heap[0] = last
        let i = 0
        for (;;) {
          const l = i * 2 + 1
          const r = l + 1
          let m = i
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r
          if (m === i) break
          ;[heap[m], heap[i]] = [heap[i], heap[m]]
          i = m
        }
      }
      return top
    }
    const h = (idx: number) => {
      const x = idx % GRID
      const y = (idx / GRID) | 0
      return (Math.abs(x - goalX) + Math.abs(y - goalY)) * moveCost
    }

    const goalIdx = goalY * GRID + goalX
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [1, -1], [-1, 1], [-1, -1],
    ]
    let found = false
    let iterations = 0
    while (heap.length && iterations++ < 6000) {
      const node = pop()!
      const idx = node[1]
      if (closed[idx]) continue
      closed[idx] = 1
      if (idx === goalIdx) {
        found = true
        break
      }
      const cx = idx % GRID
      const cy = (idx / GRID) | 0
      for (const [ddx, ddy] of dirs) {
        const nx = cx + ddx
        const ny = cy + ddy
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue
        const nIdx = ny * GRID + nx
        if (closed[nIdx]) continue
        const o = occ[nIdx]
        if (o === -2) continue // solid building blocks
        const diagonal = ddx !== 0 && ddy !== 0
        // no cutting diagonally between two blocked tiles
        if (diagonal) {
          const a = occ[cy * GRID + nx]
          const bb = occ[ny * GRID + cx]
          if (a !== -1 || bb !== -1) continue
        }
        let cost = moveCost * (diagonal ? 1.414 : 1)
        if (o >= 0) cost += wallExtra(wallRef[o])
        const ng = g[idx] + cost
        if (ng < g[nIdx]) {
          g[nIdx] = ng
          parent[nIdx] = idx
          push(ng + h(nIdx), nIdx)
        }
      }
    }
    if (!found) return []
    const path: Array<{ x: number; y: number }> = []
    let cur = goalIdx
    while (cur !== startIdx && cur !== -1) {
      path.push({ x: (cur % GRID) + 0.5, y: ((cur / GRID) | 0) + 0.5 })
      cur = parent[cur]
    }
    path.reverse()
    return path
  }

  update(dt: number) {
    if (this.ended) return
    if (this.started) this.timeLeft -= dt

    // troops
    for (const t of this.troops) {
      if (t.state === "dead") continue
      if (t.state === "dying") {
        t.deathT += dt
        if (t.deathT > 0.6) t.state = "dead"
        continue
      }
      const def = TROOPS[t.type]
      if (!t.target || t.target.dead) {
        t.target = this.pickTarget(t)
        t.state = "walk"
        if (!t.target) continue
      }
      const c = this.center(t.target)
      const dx = c.x - t.x
      const dy = c.y - t.y
      const dist = Math.hypot(dx, dy) - t.target.size * 0.45
      const inRange = dist <= def.range

      if (inRange) {
        t.state = "attack"
        t.vx *= Math.exp(-dt * 12)
        t.vy *= Math.exp(-dt * 12)
        t.attackT += dt
        const period = 0.8
        if (t.attackT >= period) {
          t.attackT = 0
          if (def.range > 1.5) {
            // ranged troop: spawn projectile
            this.projectiles.push({
              x: t.x, y: t.y, sx: t.x, sy: t.y, tx: c.x, ty: c.y, t: 0,
              speed: 2.2,
              kind: t.type === "wizard" ? "troop-fire" : "troop-arrow",
              damage: def.dps * period,
              splash: def.splash ?? 0,
              arc: 0.6,
              targetBuildingId: t.target.id,
            })
          } else {
            this.damageBuilding(t.target, def.dps * period)
          }
        }
      } else {
        t.state = "walk"

        // (Re)compute the cheapest route when the target changed, the path is
        // exhausted, or periodically (walls broken elsewhere may open shortcuts).
        t.repathT -= dt
        if (t.pathTargetId !== t.target.id || (!t.path.length && dist > def.range + 0.5) || t.repathT <= 0) {
          t.path = this.findPath(t, t.target)
          t.pathTargetId = t.target.id
          t.repathT = 1.5 + Math.random() * 0.5
        }

        // advance along waypoints — never skip past a waypoint that still holds
        // a live wall, otherwise the troop would ghost through it
        let wx = c.x
        let wy = c.y
        if (t.path.length) {
          while (
            t.path.length &&
            Math.hypot(t.path[0].x - t.x, t.path[0].y - t.y) < 0.35 &&
            !this.wallAt(Math.floor(t.path[0].x), Math.floor(t.path[0].y))
          ) {
            t.path.shift()
          }
          if (t.path.length) {
            wx = t.path[0].x
            wy = t.path[0].y
          }
        }

        // only break a wall if it sits on OUR chosen route (the cheap opening),
        // never just because it happens to be straight ahead
        const wall = t.path.length ? this.wallAt(Math.floor(wx), Math.floor(wy)) : null
        const wallClose = wall && Math.hypot(wx - t.x, wy - t.y) < 1.2
        if (wall && wallClose) {
          t.vx *= Math.exp(-dt * 12)
          t.vy *= Math.exp(-dt * 12)
          t.facing = wx - t.x - (wy - t.y) >= 0 ? 1 : -1
          t.attackT += dt
          if (t.attackT >= 0.8) {
            t.attackT = 0
            this.damageBuilding(wall, def.dps * 0.8 * (t.type === "barbarian" ? 1.2 : 1))
          }
          t.state = "attack"
        } else {
          const wdx = wx - t.x
          const wdy = wy - t.y
          const nx = wdx / (Math.hypot(wdx, wdy) || 1)
          const ny = wdy / (Math.hypot(wdx, wdy) || 1)
          // Steering gives units weight instead of sliding in a perfectly straight line.
          // A small separation force also prevents a deployed group becoming one sprite.
          let steerX = nx
          let steerY = ny
          for (const other of this.troops) {
            if (other.id === t.id || other.state === "dead" || other.state === "dying") continue
            const ox = t.x - other.x
            const oy = t.y - other.y
            const od = Math.hypot(ox, oy)
            if (od > 0.001 && od < 0.75) {
              const force = (0.75 - od) / 0.75
              steerX += (ox / od) * force * 0.9
              steerY += (oy / od) * force * 0.9
            }
          }
          const steerLength = Math.hypot(steerX, steerY) || 1
          const desiredX = (steerX / steerLength) * def.speed
          const desiredY = (steerY / steerLength) * def.speed
          const responsiveness = 1 - Math.exp(-dt * 7)
          t.vx += (desiredX - t.vx) * responsiveness
          t.vy += (desiredY - t.vy) * responsiveness
          t.x += t.vx * dt
          t.y += t.vy * dt
          t.walkT += Math.hypot(t.vx, t.vy) * dt
        }
        if (Math.hypot(t.vx, t.vy) > 0.05) t.facing = t.vx - t.vy >= 0 ? 1 : -1
      }
    }

    // defenses
    const aliveTroops = this.troops.filter((t) => t.state === "walk" || t.state === "attack")
    for (const b of this.buildings) {
      if (b.dead || b.dps <= 0 || b.type === "wall") continue
      if (b.hitFlash > 0) b.hitFlash -= dt
      b.cooldown -= dt
      b.recoil = Math.max(0, b.recoil - dt * 5)
      if (!aliveTroops.length) continue
      const c = this.center(b)
      let best: BattleTroop | null = null
      let bd = Number.POSITIVE_INFINITY
      for (const t of aliveTroops) {
        const d = Math.hypot(t.x - c.x, t.y - c.y)
        if (b.type === "mortar" && d < 3) continue // mortar dead zone
        if (d <= b.range && d < bd) {
          bd = d
          best = t
        }
      }
      if (!best) continue

      // Aim in screen space, then turn along the shortest arc so the barrel tracks
      // the unit continuously rather than snapping only when a shot is fired.
      const gridDx = best.x - c.x
      const gridDy = best.y - c.y
      const desiredAngle = Math.atan2((gridDx + gridDy) * TILE_H / 2, (gridDx - gridDy) * TILE_W / 2)
      let angleDelta = ((desiredAngle - b.turretAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      b.turretAngle += angleDelta * (1 - Math.exp(-dt * 10))

      if (b.cooldown > 0) continue
      b.cooldown = b.attackSpeed
      b.recoil = 1
      const kind: Projectile["kind"] =
        b.type === "cannon" ? "cannon" : b.type === "mortar" ? "mortar" : b.type === "wizardtower" ? "fireball" : "arrow"
      const distance = Math.hypot(gridDx, gridDy) || 1
      const muzzleDistance = b.type === "cannon" ? 1.25 : b.type === "mortar" ? 0.55 : 0.35
      const muzzleX = c.x + (gridDx / distance) * muzzleDistance
      const muzzleY = c.y + (gridDy / distance) * muzzleDistance
      this.projectiles.push({
        x: muzzleX, y: muzzleY, sx: muzzleX, sy: muzzleY, tx: best.x, ty: best.y, t: 0,
        speed: kind === "mortar" ? 0.55 : 2.4,
        kind,
        damage: b.dps * b.attackSpeed,
        splash: b.splash,
        arc: kind === "mortar" ? 3 : kind === "arrow" ? 0.8 : 0.2,
        targetTroopId: kind === "mortar" ? undefined : best.id,
      })
    }

    // projectiles
    for (const p of this.projectiles) {
      // homing for troop-targeted projectiles
      if (p.targetTroopId !== undefined) {
        const tt = this.troops.find((t) => t.id === p.targetTroopId && t.state !== "dead")
        if (tt) {
          p.tx = tt.x
          p.ty = tt.y
        }
      }
      p.t += p.speed * dt
      p.x = p.sx + (p.tx - p.sx) * Math.min(1, p.t)
      p.y = p.sy + (p.ty - p.sy) * Math.min(1, p.t)
      if (p.t >= 1) {
        // impact
        if (p.targetBuildingId !== undefined) {
          const b = this.buildings.find((x) => x.id === p.targetBuildingId)
          if (b && !b.dead) {
            this.damageBuilding(b, p.damage)
            if (p.splash > 0) {
              for (const ob of this.buildings) {
                if (ob.dead || ob.id === b.id) continue
                const oc = this.center(ob)
                if (Math.hypot(oc.x - p.tx, oc.y - p.ty) <= p.splash + ob.size * 0.4) {
                  this.damageBuilding(ob, p.damage * 0.5)
                }
              }
            }
          }
        } else {
          // hits troops
          for (const t of this.troops) {
            if (t.state === "dead" || t.state === "dying") continue
            const d = Math.hypot(t.x - p.tx, t.y - p.ty)
            const radius = p.splash > 0 ? p.splash : 0.5
            if (d <= radius) {
              t.hp -= p.splash > 0 ? p.damage * (1 - (d / radius) * 0.4) : p.damage
              if (t.hp <= 0) {
                t.state = "dying"
                t.deathT = 0
                this.fx.push({ kind: "smoke", x: t.x, y: t.y, t: 0 })
              }
            }
          }
        }
        this.fx.push({
          kind: p.kind === "mortar" || p.kind === "fireball" || p.kind === "troop-fire" ? "explosion" : "hit",
          x: p.tx,
          y: p.ty,
          t: 0,
        })
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.t < 1)

    for (const f of this.fx) f.t += dt
    this.fx = this.fx.filter((f) => f.t < 0.6)

    // end conditions
    const anyAliveTroop = this.troops.some((t) => t.state === "walk" || t.state === "attack")
    const allDestroyed = this.destruction() >= 100
    if (this.started && (this.timeLeft <= 0 || allDestroyed)) this.ended = true
    if (this.started && !anyAliveTroop && this.noTroopsRemaining) this.ended = true
  }

  noTroopsRemaining = false // set by engine when player has no more troops to deploy

  private damageBuilding(b: BattleBuilding, dmg: number) {
    if (b.dead) return
    b.hp -= dmg
    b.hitFlash = 0.15
    if (b.hp <= 0) {
      b.dead = true
      const c = this.center(b)
      this.fx.push({ kind: "explosion", x: c.x, y: c.y, t: 0 })
      // loot share for resource buildings + townhall
      const cat = BUILDINGS[b.type].category
      if (cat === "resource" || b.type === "townhall") {
        const share = b.type === "townhall" ? 0.3 : 0.14
        this.lootedGold += Math.floor(this.lootPool.gold * share)
        this.lootedElixir += Math.floor(this.lootPool.elixir * share)
      }
    }
  }

  destruction(): number {
    const scored = this.buildings.filter((b) => b.type !== "wall")
    const total = scored.length
    const dead = scored.filter((b) => b.dead).length
    return total === 0 ? 0 : Math.round((dead / total) * 100)
  }

  stars(): number {
    let s = 0
    const d = this.destruction()
    if (d >= 50) s++
    const th = this.buildings.find((b) => b.type === "townhall")
    if (th?.dead) s++
    if (d >= 100) s++
    return s
  }

  result(): BattleResult {
    const stars = this.stars()
    const d = this.destruction()
    return {
      stars,
      destruction: d,
      goldLoot: this.lootedGold,
      elixirLoot: this.lootedElixir,
      trophyDelta: stars > 0 ? 10 + stars * 6 : -8,
    }
  }
}
