"use client"

// Bottom-sheet panels: Shop (build), Army (train) and the selected-building popup.
import { X } from "lucide-react"
import { useState } from "react"
import {
  BUILDINGS, TROOPS, TH_UNLOCKS, fmt, fmtTime,
  type BuildingType, type TroopType,
} from "@/lib/game/config"
import {
  state, thLevel, countBuilding, maxAllowed, canAfford, buildersFree,
  upgradeCheck, startUpgrade, gemSpeedup, gemSpeedupCost, isUnderConstruction,
  trainTroop, cancelTrain, armySpace, advanceTutorial,
  type PlacedBuilding,
} from "@/lib/game/state"
import { useNow } from "./use-game"

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 max-h-[62%] overflow-hidden rounded-t-2xl border-2 border-b-0 border-[#5a4326] bg-[#3a2d1c] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[#5a4326] bg-[#4a3a24] px-3 py-2">
        <h2 className="text-base font-extrabold text-[#ffd93b] [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="flex size-8 items-center justify-center rounded-lg bg-[#c0392b] text-white transition active:scale-90"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="overflow-y-auto p-2" style={{ maxHeight: "calc(62vh - 48px)" }}>{children}</div>
    </div>
  )
}

function CostTag({ resource, amount }: { resource: "gold" | "elixir"; amount: number }) {
  return (
    <span className="flex items-center gap-1 text-xs font-bold text-white">
      <img src={resource === "gold" ? "/ui/icon-gold.png" : "/ui/icon-elixir.png"} alt={resource === "gold" ? "ذهب" : "إكسير"} className="size-4" />
      {fmt(amount)}
    </span>
  )
}

// ---------------- Shop ----------------

const CATEGORIES: Array<{ key: string; label: string; filter: (t: BuildingType) => boolean }> = [
  { key: "resource", label: "الموارد", filter: (t) => BUILDINGS[t].category === "resource" },
  { key: "defense", label: "الدفاعات", filter: (t) => BUILDINGS[t].category === "defense" },
  { key: "army", label: "الجيش", filter: (t) => BUILDINGS[t].category === "army" },
  { key: "other", label: "أخرى", filter: (t) => BUILDINGS[t].category === "other" && t !== "townhall" },
]

export function ShopPanel({ onPick, onClose, onToast }: {
  onPick: (t: BuildingType) => void
  onClose: () => void
  onToast: (msg: string) => void
}) {
  const [cat, setCat] = useState("resource")
  const th = thLevel()
  const types = (Object.keys(BUILDINGS) as BuildingType[]).filter((t) => CATEGORIES.find((c) => c.key === cat)?.filter(t))

  return (
    <Sheet title="المتجر" onClose={onClose}>
      <div className="mb-2 flex gap-1.5" role="tablist">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={cat === c.key}
            onClick={() => setCat(c.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition active:scale-95 ${
              cat === c.key ? "bg-[#ffd93b] text-[#3a2d1c]" : "bg-[#4a3a24] text-white/80"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {types.map((t) => {
          const def = BUILDINGS[t]
          const count = countBuilding(t)
          const max = maxAllowed(t)
          const cost = def.levels[0].cost
          const lockedTH = def.thRequired > th
          const full = count >= max
          const affordable = canAfford(cost)
          const needsBuilder = def.levels[0].buildTime > 0 && buildersFree() <= 0
          const disabled = lockedTH || full
          return (
            <button
              key={t}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (!affordable) { onToast("لا تملك موارد كافية!"); return }
                if (needsBuilder) { onToast("كل البنّائين مشغولون!"); return }
                onPick(t)
              }}
              className={`flex flex-col items-center gap-1 rounded-xl border-2 p-2 text-center transition active:scale-95 ${
                disabled
                  ? "border-black/30 bg-[#2c2318] opacity-50"
                  : "border-[#6d5432] bg-[#4a3a24] shadow-md"
              }`}
            >
              <img src={`/assets/${def.spriteByLevel ? def.spriteByLevel[0] : def.sprite}.png`} alt={def.nameAr} className="h-14 object-contain drop-shadow" />
              <span className="text-xs font-extrabold text-white">{def.nameAr}</span>
              {lockedTH ? (
                <span className="text-[10px] font-bold text-[#ff8b1f]">يتطلب تاون هول {def.thRequired}</span>
              ) : (
                <>
                  <CostTag resource={def.costResource} amount={(cost.gold ?? 0) + (cost.elixir ?? 0)} />
                  <span className="text-[10px] text-white/60">{count}/{max}</span>
                </>
              )}
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

// ---------------- Army / training ----------------

export function ArmyPanel({ onClose, onToast }: { onClose: () => void; onToast: (msg: string) => void }) {
  const now = useNow(250)
  const th = thLevel()
  const space = armySpace()
  const types = Object.keys(TROOPS) as TroopType[]

  return (
    <Sheet title="تدريب الجيش" onClose={onClose}>
      <div className="mb-2 flex items-center justify-between rounded-lg bg-[#2c2318] px-3 py-1.5">
        <span className="text-xs font-bold text-white/80">سعة المعسكر</span>
        <span className="text-sm font-extrabold text-[#ffd93b]">{space.used}/{space.max}</span>
      </div>

      {space.max === 0 && (
        <p className="mb-2 rounded-lg bg-[#c0392b33] px-3 py-2 text-xs font-bold text-[#ff9c8a]">
          ابنِ معسكر جيش أولًا من المتجر!
        </p>
      )}

      {/* train queue */}
      {state.trainQueue.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {state.trainQueue.map((j) => {
            const remain = Math.max(0, (j.endsAt - now) / 1000)
            const prog = 1 - remain / j.total
            return (
              <button
                key={j.id}
                type="button"
                onClick={() => cancelTrain(j.id)}
                aria-label={`إلغاء تدريب ${TROOPS[j.troop].nameAr}`}
                className="relative flex flex-col items-center rounded-lg border border-[#6d5432] bg-[#2c2318] p-1"
              >
                <img src={`/assets/${TROOPS[j.troop].sprite}.png`} alt="" className="h-9 object-contain" />
                <div className="mt-0.5 h-1 w-10 overflow-hidden rounded-full bg-black/50">
                  <div className="h-full bg-[#4fd35c]" style={{ width: `${Math.max(0, Math.min(1, prog)) * 100}%` }} />
                </div>
              </button>
            )
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {types.map((t) => {
          const def = TROOPS[t]
          const locked = def.thRequired > th
          const owned = state.army[t] ?? 0
          return (
            <div
              key={t}
              className={`flex flex-col items-center gap-1 rounded-xl border-2 p-2 text-center ${
                locked ? "border-black/30 bg-[#2c2318] opacity-50" : "border-[#6d5432] bg-[#4a3a24]"
              }`}
            >
              <div className="relative">
                <img src={`/assets/${def.sprite}.png`} alt={def.nameAr} className="h-14 object-contain drop-shadow" />
                {owned > 0 && (
                  <span className="absolute -right-2 -top-1 rounded-full bg-[#ffd93b] px-1.5 text-[11px] font-extrabold text-[#3a2d1c]">
                    x{owned}
                  </span>
                )}
              </div>
              <span className="text-xs font-extrabold text-white">{def.nameAr}</span>
              {locked ? (
                <span className="text-[10px] font-bold text-[#ff8b1f]">تاون هول {def.thRequired}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (trainTroop(t)) advanceTutorial(3)
                    else onToast(state.elixir < def.cost ? "إكسير غير كافٍ!" : "لا توجد سعة أو ثكنة جاهزة!")
                  }}
                  className="flex items-center gap-1 rounded-lg bg-[#4fd35c] px-2.5 py-1 text-xs font-extrabold text-[#10331a] transition active:scale-95"
                >
                  <CostTag resource="elixir" amount={def.cost} />
                  تدريب
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Sheet>
  )
}

// ---------------- Selected building popup ----------------

export function BuildingPopup({ b, onClose, onToast }: {
  b: PlacedBuilding
  onClose: () => void
  onToast: (msg: string) => void
}) {
  const now = useNow(250)
  const def = BUILDINGS[b.type]
  const under = isUnderConstruction(b)
  const err = upgradeCheck(b)
  const next = b.level < def.levels.length ? def.levels[b.level] : null
  const unlocks = b.type === "townhall" && b.level < 3 ? TH_UNLOCKS[b.level + 1] : null

  const errText: Record<string, string> = {
    max: "المستوى الأقصى",
    cost: "موارد غير كافية",
    builder: "لا يوجد بنّاء متاح",
    busy: "قيد العمل حاليًا",
    th: "رقِّ التاون هول أولًا",
  }

  return (
    <div className="pointer-events-auto absolute inset-x-2 bottom-2 z-30 rounded-2xl border-2 border-[#5a4326] bg-[#3a2d1cee] p-3 shadow-2xl backdrop-blur-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <img
            src={`/assets/${def.spriteByLevel ? def.spriteByLevel[Math.min(b.level - 1, def.spriteByLevel.length - 1)] : def.sprite}.png`}
            alt=""
            className="h-14 object-contain drop-shadow"
          />
          <div>
            <h2 className="text-base font-extrabold text-[#ffd93b]">
              {def.nameAr} <span className="text-xs text-white/70">مستوى {b.level}</span>
            </h2>
            <p className="max-w-56 text-pretty text-[11px] leading-relaxed text-white/70">{def.desc}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#c0392b] text-white transition active:scale-90"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>

      {/* TH unlock preview */}
      {unlocks && !under && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-[#2c2318] px-2 py-1.5">
          <span className="text-[10px] font-bold text-[#ffd93b]">الترقية تفتح:</span>
          {unlocks.buildings.map((t) => (
            <span key={t} className="rounded bg-[#4a3a24] px-1.5 py-0.5 text-[10px] font-bold text-white">
              {BUILDINGS[t].nameAr}
            </span>
          ))}
          {unlocks.troops.map((t) => (
            <span key={t} className="rounded bg-[#274d1a] px-1.5 py-0.5 text-[10px] font-bold text-[#a8e88a]">
              {TROOPS[t].nameAr}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center gap-2">
        {under && b.buildEndsAt && b.buildTotal ? (
          <>
            <div className="flex-1">
              <div className="mb-1 flex justify-between text-[11px] font-bold text-white/80">
                <span>{b.upgrading ? "جاري الترقية..." : "جاري البناء..."}</span>
                <span>{fmtTime((b.buildEndsAt - now) / 1000)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-black/50">
                <div
                  className="h-full rounded-full bg-[#4fd35c] transition-all"
                  style={{ width: `${Math.max(0, Math.min(1, 1 - (b.buildEndsAt - now) / 1000 / b.buildTotal)) * 100}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => { if (!gemSpeedup(b)) onToast("جواهر غير كافية!") }}
              className="flex items-center gap-1 rounded-xl bg-[#4fd35c] px-3 py-2 text-xs font-extrabold text-[#10331a] shadow-[0_3px_0_#2e7a38] transition active:translate-y-0.5 active:shadow-none"
            >
              <img src="/ui/icon-gem.png" alt="جواهر" className="size-4" />
              {gemSpeedupCost(b)} تسريع
            </button>
          </>
        ) : next ? (
          <button
            type="button"
            onClick={() => { if (!startUpgrade(b)) onToast(errText[err ?? "cost"]) }}
            disabled={err === "max"}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-extrabold shadow-[0_3px_0_rgba(0,0,0,0.35)] transition active:translate-y-0.5 active:shadow-none ${
              err ? "bg-[#5b6270] text-white/70" : "bg-[#4fd35c] text-[#10331a]"
            }`}
          >
            {"ترقية لمستوى "}{b.level + 1}
            <CostTag resource={def.costResource} amount={(next.cost.gold ?? 0) + (next.cost.elixir ?? 0)} />
            {err && <span className="text-[10px]">({errText[err]})</span>}
          </button>
        ) : (
          <span className="flex-1 rounded-xl bg-[#2c2318] px-3 py-2 text-center text-xs font-extrabold text-[#ffd93b]">
            المستوى الأقصى!
          </span>
        )}
      </div>
    </div>
  )
}
