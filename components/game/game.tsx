"use client"

// Main game orchestrator: asset loading screen, canvas + engine lifecycle,
// and composition of every HUD layer / panel on top of the canvas.
import { useCallback, useEffect, useRef, useState } from "react"
import { loadAssets } from "@/lib/game/assets"
import { GameEngine } from "@/lib/game/engine"
import { state, setMode, saveGame, type PlacedBuilding } from "@/lib/game/state"
import { BUILDINGS, type BuildingType } from "@/lib/game/config"
import { useGameVersion } from "./use-game"
import { HudTop, HudSide, HudBottom, TutorialHint } from "./hud"
import { ShopPanel, ArmyPanel, BuildingPopup } from "./panels"
import { BattleHud, BattleResults } from "./battle"

type Panel = "none" | "shop" | "army"

export default function Game() {
  useGameVersion() // re-render on any game state change

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const engineRef = useRef<GameEngine | null>(null)

  const [progress, setProgress] = useState(0)
  const [ready, setReady] = useState(false)
  const [engineReady, setEngineReady] = useState(false)
  const [selected, setSelected] = useState<PlacedBuilding | null>(null)
  const [panel, setPanel] = useState<Panel>("none")
  const [placing, setPlacing] = useState<BuildingType | null>(null)
  const [, setBattleV] = useState(0) // bumps to refresh battle HUD
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  // load assets once
  useEffect(() => {
    let cancelled = false
    loadAssets((loaded, total) => {
      if (!cancelled) setProgress(Math.round((loaded / total) * 100))
    }).then(() => {
      if (!cancelled) setReady(true)
    })
    return () => { cancelled = true }
  }, [])

  // init engine when canvas is mounted
  useEffect(() => {
    if (!ready || !canvasRef.current) return
    const engine = new GameEngine(canvasRef.current, {
      onSelect: (b) => {
        setSelected(b)
        if (b) setPanel("none")
      },
      onPlacementEnd: () => setPlacing(null),
      onBattleTick: () => setBattleV((v) => v + 1),
    })
    engineRef.current = engine
    setEngineReady(true)
    // periodic autosave (in-memory snapshot, backend-ready)
    const saveId = setInterval(saveGame, 15000)
    return () => {
      clearInterval(saveId)
      engine.destroy()
      engineRef.current = null
      setEngineReady(false)
    }
  }, [ready])

  const engine = engineRef.current
  const mode = state.mode

  const openPanel = useCallback((p: Panel) => {
    engine?.cancelPlacement()
    setPlacing(null)
    setSelected(null)
    if (engine) { engine.selected = null }
    setPanel((cur) => (cur === p ? "none" : p))
  }, [engine])

  const startPlacement = useCallback((t: BuildingType) => {
    if (!engine) return
    setPanel("none")
    setPlacing(t)
    engine.startPlacement(t)
  }, [engine])

  const cancelPlacement = useCallback(() => {
    engine?.cancelPlacement()
    setPlacing(null)
  }, [engine])

  const startAttack = useCallback(() => {
    if (!engine) return
    const troops = Object.values(state.army).reduce((a, b) => a + (b ?? 0), 0)
    if (troops === 0) {
      showToast("درّب جيشك أولًا من زر الجيش!")
      setPanel("army")
      return
    }
    setPanel("none")
    setSelected(null)
    setPlacing(null)
    engine.cancelPlacement()
    setMode("attack")
    engine.startAttack()
  }, [engine, showToast])

  const endAttack = useCallback(() => {
    engine?.endAttack(true)
  }, [engine])

  // -------- loading screen --------
  if (!ready) {
    return (
      <div className="flex h-dvh w-full flex-col items-center justify-center gap-6 bg-[#2c5218] p-8">
        <img src="/assets/townhall3.png" alt="" className="h-36 animate-pulse object-contain drop-shadow-2xl" />
        <h1 className="text-balance text-center text-3xl font-extrabold text-[#ffd93b] [text-shadow:0_2px_4px_rgba(0,0,0,0.6)]">
          صراع القرى
        </h1>
        <div className="w-full max-w-xs">
          <div className="h-4 overflow-hidden rounded-full border-2 border-black/40 bg-black/40">
            <div className="h-full rounded-full bg-[#4fd35c] transition-all duration-300" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-center text-sm font-bold text-white/80">جاري تحميل الأصول... {progress}%</p>
        </div>
      </div>
    )
  }

  return (
    <div className="relative h-dvh w-full select-none overflow-hidden bg-[#4a8f2e]">
      <canvas ref={canvasRef} className="size-full touch-none" aria-label="ساحة اللعبة" />

      {engineReady && engine && (
        <>
          {mode === "home" && (
            <>
              <HudTop />
              <HudSide onToast={showToast} />
              {!placing && !selected && panel === "none" && (
                <HudBottom onAttack={startAttack} onShop={() => openPanel("shop")} onArmy={() => openPanel("army")} />
              )}
              {panel === "none" && !placing && !selected && <TutorialHint />}

              {/* placement bar */}
              {placing && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-center gap-3 p-3">
                  <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border-2 border-[#5a4326] bg-[#3a2d1cee] px-4 py-2.5 shadow-2xl">
                    <span className="text-sm font-extrabold text-white">
                      {"ضع "}{BUILDINGS[placing].nameAr}{" — انقر موضعًا أخضر"}
                    </span>
                    <button
                      type="button"
                      onClick={cancelPlacement}
                      className="rounded-xl bg-[#c0392b] px-3 py-1.5 text-sm font-extrabold text-white shadow-[0_3px_0_#7e2419] transition active:translate-y-0.5 active:shadow-none"
                    >
                      إنهاء
                    </button>
                  </div>
                </div>
              )}

              {panel === "shop" && (
                <ShopPanel onPick={startPlacement} onClose={() => setPanel("none")} onToast={showToast} />
              )}
              {panel === "army" && <ArmyPanel onClose={() => setPanel("none")} onToast={showToast} />}
              {selected && !placing && (
                <BuildingPopup
                  b={selected}
                  onClose={() => {
                    setSelected(null)
                    engine.selected = null
                  }}
                  onToast={showToast}
                />
              )}
            </>
          )}

          {mode === "attack" && <BattleHud engine={engine} onEnd={endAttack} />}
          {mode === "battle-results" && <BattleResults />}
        </>
      )}

      {/* toast */}
      {toast && (
        <div className="pointer-events-none absolute inset-x-0 top-20 z-50 flex justify-center px-4">
          <p className="animate-in fade-in slide-in-from-top-2 rounded-xl border border-black/40 bg-[#20232bee] px-4 py-2 text-sm font-bold text-white shadow-xl">
            {toast}
          </p>
        </div>
      )}
    </div>
  )
}
