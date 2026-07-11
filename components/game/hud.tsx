"use client"

// HUD layer: top resource counters, builder/shield chips, side buttons and
// the big Attack / Army / Shop buttons — styled after the reference screenshot.
import { Hammer, Mail, Settings, Users, X } from "lucide-react"
import { useState } from "react"
import { fmt, fmtTime } from "@/lib/game/config"
import {
  state, goldCap, elixirCap, thLevel, buildersBusy, buildersTotal,
  armySpace, saveGame, loadGame,
} from "@/lib/game/state"
import { useNow } from "./use-game"

function ResourceCounter({
  icon, value, cap, barColor, alt,
}: { icon: string; value: number; cap?: number; barColor: string; alt: string }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-black/40 bg-[#20232bcc] px-1.5 py-1 shadow-md backdrop-blur-sm">
      <img src={icon || "/placeholder.svg"} alt={alt} className="size-6 drop-shadow" />
      <div className="flex w-20 flex-col gap-0.5">
        {cap !== undefined && (
          <span className="text-right text-[9px] leading-none text-white/50">Max: {fmt(cap)}</span>
        )}
        <span className="text-right text-sm font-bold leading-none text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
          {fmt(value)}
        </span>
        {cap !== undefined && (
          <div className="h-1 overflow-hidden rounded-full bg-black/50">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, (value / Math.max(1, cap)) * 100)}%`, backgroundColor: barColor }}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-black/40 bg-[#20232bcc] px-2 py-1 text-xs font-bold text-white shadow-md backdrop-blur-sm">
      {children}
    </div>
  )
}

export function HudTop() {
  const now = useNow(1000)
  const shieldLeft = Math.max(0, state.shieldUntil - now) / 1000
  const busy = buildersBusy()
  const total = buildersTotal()

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2">
      {/* left: avatar + trophies */}
      <div className="flex flex-col items-start gap-1.5">
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="relative size-12 overflow-hidden rounded-xl border-2 border-[#ffd93b] bg-[#20232b] shadow-lg">
            <img src="/ui/avatar.png" alt="اللاعب" className="size-full object-cover" />
            <span className="absolute bottom-0 inset-x-0 bg-black/60 text-center text-[9px] font-bold text-[#ffd93b]">
              TH{thLevel()}
            </span>
          </div>
        </div>
        <Chip>
          <img src="/ui/icon-trophy.png" alt="كؤوس" className="size-4" />
          <span>{fmt(state.trophies)}</span>
        </Chip>
      </div>

      {/* center: builders + shield */}
      <div className="flex flex-col items-center gap-1.5 pt-0.5">
        <Chip>
          <Hammer className="size-3.5 text-[#ffd93b]" aria-hidden="true" />
          <span>
            {"بنّاء "}
            {total - busy}/{total}
          </span>
        </Chip>
        {shieldLeft > 0 && (
          <Chip>
            <img src="/ui/icon-shield.png" alt="درع" className="size-4" />
            <span>{fmtTime(shieldLeft)}</span>
          </Chip>
        )}
      </div>

      {/* right: resources stacked like the reference */}
      <div className="flex flex-col items-end gap-1.5">
        <ResourceCounter icon="/ui/icon-gold.png" alt="ذهب" value={state.gold} cap={goldCap()} barColor="#ffd93b" />
        <ResourceCounter icon="/ui/icon-elixir.png" alt="إكسير" value={state.elixir} cap={elixirCap()} barColor="#ff6ec7" />
        <ResourceCounter icon="/ui/icon-gem.png" alt="جواهر" value={state.gems} barColor="#4fd35c" />
      </div>
    </div>
  )
}

export function HudSide({ onToast }: { onToast: (msg: string) => void }) {
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <>
      {/* left rail */}
      <div className="pointer-events-none absolute left-2 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2">
        <button
          type="button"
          onClick={() => onToast("لا رسائل جديدة")}
          className="pointer-events-auto flex size-11 items-center justify-center rounded-xl border-2 border-black/40 bg-[#e8862d] text-white shadow-lg transition active:scale-90"
          aria-label="الرسائل"
        >
          <Mail className="size-5" aria-hidden="true" />
        </button>
      </div>

      {/* right rail */}
      <div className="pointer-events-none absolute right-2 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className="pointer-events-auto flex size-11 items-center justify-center rounded-xl border-2 border-black/40 bg-[#5b6270] text-white shadow-lg transition active:scale-90"
          aria-label="الإعدادات"
        >
          {menuOpen ? <X className="size-5" aria-hidden="true" /> : <Settings className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => onToast("العشائر قادمة قريبًا!")}
          className="pointer-events-auto flex size-11 items-center justify-center rounded-xl border-2 border-black/40 bg-[#3f8fce] text-white shadow-lg transition active:scale-90"
          aria-label="العشيرة"
        >
          <Users className="size-5" aria-hidden="true" />
        </button>
        {menuOpen && (
          <div className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-black/40 bg-[#20232bee] p-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => { saveGame(); onToast("تم حفظ اللعبة"); setMenuOpen(false) }}
              className="rounded-lg bg-[#4fd35c] px-3 py-1.5 text-xs font-bold text-[#10331a] transition active:scale-95"
            >
              حفظ
            </button>
            <button
              type="button"
              onClick={() => { onToast(loadGame() ? "تم تحميل آخر حفظ" : "لا يوجد حفظ بعد"); setMenuOpen(false) }}
              className="rounded-lg bg-[#5b6270] px-3 py-1.5 text-xs font-bold text-white transition active:scale-95"
            >
              تحميل
            </button>
          </div>
        )}
      </div>
    </>
  )
}

export function HudBottom({
  onAttack, onShop, onArmy,
}: { onAttack: () => void; onShop: () => void; onArmy: () => void }) {
  const space = armySpace()
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between p-2">
      {/* attack — bottom left like the reference */}
      <button
        type="button"
        onClick={onAttack}
        className="pointer-events-auto flex flex-col items-center gap-0.5 rounded-2xl border-2 border-[#7a3a00] bg-[#ff8b1f] px-3 py-2 shadow-[0_4px_0_#a34d00] transition active:translate-y-0.5 active:shadow-none"
      >
        <img src="/ui/icon-attack.png" alt="" className="size-9 drop-shadow" />
        <span className="text-sm font-extrabold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">هجوم!</span>
      </button>

      <div className="flex items-end gap-2">
        {/* army */}
        <button
          type="button"
          onClick={onArmy}
          className="pointer-events-auto flex flex-col items-center gap-0.5 rounded-2xl border-2 border-[#1e3f5e] bg-[#3f8fce] px-3 py-2 shadow-[0_4px_0_#255a86] transition active:translate-y-0.5 active:shadow-none"
        >
          <img src="/assets/barbarian.png" alt="" className="size-9 object-contain drop-shadow" />
          <span className="text-xs font-extrabold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
            الجيش {space.used}/{space.max}
          </span>
        </button>

        {/* shop — bottom right like the reference */}
        <button
          type="button"
          onClick={onShop}
          className="pointer-events-auto flex flex-col items-center gap-0.5 rounded-2xl border-2 border-[#274d1a] bg-[#5fae35] px-3 py-2 shadow-[0_4px_0_#33641c] transition active:translate-y-0.5 active:shadow-none"
        >
          <img src="/ui/icon-shop.png" alt="" className="size-9 drop-shadow" />
          <span className="text-sm font-extrabold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">المتجر</span>
        </button>
      </div>
    </div>
  )
}

const TUTORIAL_TEXTS = [
  "مرحبًا أيها الزعيم! انقر على منجم الذهب لجمع مواردك.",
  "افتح المتجر وابنِ مبنى جديدًا لتقوية قريتك.",
  "درّب جيشك من زر الجيش استعدادًا للمعركة.",
  "جيشك جاهز؟ اضغط زر هجوم! لغزو قاعدة العدو.",
  "انقر على أرض العدو لنشر جنودك!",
]

export function TutorialHint() {
  const step = state.tutorialStep
  if (step >= TUTORIAL_TEXTS.length) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
      <div className="animate-bounce rounded-xl border-2 border-[#ffd93b] bg-[#20232bee] px-4 py-2 text-center text-sm font-bold text-white shadow-xl">
        {TUTORIAL_TEXTS[step]}
      </div>
    </div>
  )
}
