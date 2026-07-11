"use client"

// Battle HUD (troop deployment bar, destruction meter, stars, timer) and the
// end-of-battle results overlay.
import { Flag, Star } from "lucide-react"
import { TROOPS, fmt, fmtTime, type TroopType } from "@/lib/game/config"
import { state, setMode } from "@/lib/game/state"
import type { GameEngine } from "@/lib/game/engine"

export function BattleHud({ engine, onEnd }: { engine: GameEngine; onEnd: () => void }) {
  const battle = engine.battle
  if (!battle) return null
  const destruction = battle.destruction()
  const stars = battle.stars()
  const troopTypes = (Object.keys(TROOPS) as TroopType[]).filter((t) => (state.army[t] ?? 0) > 0 || engine.selectedTroop === t)

  return (
    <>
      {/* top: stars + destruction + timer */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-1 p-2">
        <div className="flex items-center gap-2 rounded-xl border border-black/40 bg-[#20232bcc] px-3 py-1.5 shadow-md backdrop-blur-sm">
          <div className="flex gap-0.5" aria-label={`${stars} نجوم`}>
            {[0, 1, 2].map((i) => (
              <Star
                key={i}
                className={`size-5 ${i < stars ? "fill-[#ffd93b] text-[#ffd93b]" : "text-white/30"}`}
                aria-hidden="true"
              />
            ))}
          </div>
          <span className="text-sm font-extrabold text-white">{destruction}%</span>
          <span className="text-xs font-bold text-[#ff8b1f]">{fmtTime(battle.timeLeft)}</span>
        </div>
        <div className="flex items-center gap-2 rounded-lg bg-[#20232b99] px-2 py-1 text-[11px] font-bold text-white">
          <span className="flex items-center gap-1">
            <img src="/ui/icon-gold.png" alt="ذهب" className="size-3.5" />
            {fmt(battle.lootedGold)}
          </span>
          <span className="flex items-center gap-1">
            <img src="/ui/icon-elixir.png" alt="إكسير" className="size-3.5" />
            {fmt(battle.lootedElixir)}
          </span>
        </div>
      </div>

      {/* bottom: troop selector + end button */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 p-2">
        <button
          type="button"
          onClick={onEnd}
          className="pointer-events-auto flex items-center gap-1.5 rounded-xl border-2 border-[#6b1f16] bg-[#c0392b] px-3 py-2 text-sm font-extrabold text-white shadow-[0_3px_0_#7e2419] transition active:translate-y-0.5 active:shadow-none"
        >
          <Flag className="size-4" aria-hidden="true" />
          إنهاء
        </button>

        <div className="pointer-events-auto flex gap-1.5 overflow-x-auto rounded-xl border border-black/40 bg-[#20232bcc] p-1.5 shadow-md backdrop-blur-sm">
          {troopTypes.length === 0 && (
            <span className="px-2 py-1 text-xs font-bold text-white/60">لا جنود متبقين</span>
          )}
          {troopTypes.map((t) => {
            const n = state.army[t] ?? 0
            const active = engine.selectedTroop === t
            return (
              <button
                key={t}
                type="button"
                disabled={n === 0}
                onClick={() => { engine.selectedTroop = t }}
                className={`relative flex flex-col items-center rounded-lg border-2 p-1 transition active:scale-95 ${
                  active ? "border-[#ffd93b] bg-[#4a3a24]" : "border-transparent bg-[#2c2f38]"
                } ${n === 0 ? "opacity-40" : ""}`}
                aria-label={`اختيار ${TROOPS[t].nameAr}`}
              >
                <img src={`/assets/${TROOPS[t].sprite}.png`} alt="" className="h-10 object-contain" />
                <span className="absolute -right-1 -top-1 rounded-full bg-[#ffd93b] px-1 text-[10px] font-extrabold text-[#3a2d1c]">
                  {n}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

export function BattleResults() {
  const r = state.lastBattle
  if (!r) return null
  const win = r.stars > 0
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-sm rounded-2xl border-2 border-[#5a4326] bg-[#3a2d1c] p-5 text-center shadow-2xl">
        <h2 className={`text-2xl font-extrabold ${win ? "text-[#ffd93b]" : "text-[#ff9c8a]"}`}>
          {win ? "انتصار!" : "هزيمة"}
        </h2>
        <div className="mt-3 flex justify-center gap-1" aria-label={`${r.stars} نجوم`}>
          {[0, 1, 2].map((i) => (
            <Star
              key={i}
              className={`size-10 ${i < r.stars ? "fill-[#ffd93b] text-[#ffd93b] animate-in zoom-in duration-500" : "text-white/20"}`}
              style={{ animationDelay: `${i * 200}ms` }}
              aria-hidden="true"
            />
          ))}
        </div>
        <p className="mt-2 text-sm font-bold text-white/80">نسبة التدمير: {r.destruction}%</p>

        <div className="mt-4 flex flex-col gap-2 rounded-xl bg-[#2c2318] p-3 text-sm font-bold text-white">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5"><img src="/ui/icon-gold.png" alt="" className="size-5" /> ذهب منهوب</span>
            <span className="text-[#ffd93b]">+{fmt(r.goldLoot)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5"><img src="/ui/icon-elixir.png" alt="" className="size-5" /> إكسير منهوب</span>
            <span className="text-[#ff6ec7]">+{fmt(r.elixirLoot)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5"><img src="/ui/icon-trophy.png" alt="" className="size-5" /> كؤوس</span>
            <span className={r.trophyDelta >= 0 ? "text-[#4fd35c]" : "text-[#ff9c8a]"}>
              {r.trophyDelta >= 0 ? "+" : ""}{r.trophyDelta}
            </span>
          </div>
          {r.stars > 0 && (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5"><img src="/ui/icon-gem.png" alt="" className="size-5" /> مكافأة جواهر</span>
              <span className="text-[#4fd35c]">+{r.stars * 10}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMode("home")}
          className="mt-4 w-full rounded-xl bg-[#4fd35c] px-4 py-3 text-base font-extrabold text-[#10331a] shadow-[0_4px_0_#2e7a38] transition active:translate-y-0.5 active:shadow-none"
        >
          العودة للقرية
        </button>
      </div>
    </div>
  )
}
