"use client"

// React bindings for the mutable game state singleton.
import { useEffect, useState, useSyncExternalStore } from "react"
import { subscribe, getVersion } from "@/lib/game/state"

// Re-render whenever the game state notifies (building placed, resources changed...)
export function useGameVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion)
}

// Ticking clock for countdowns (build timers, shield, training queue)
export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
