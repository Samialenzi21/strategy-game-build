// Progressive asset loader with progress reporting for the loading screen.
import { SPRITES } from "./config"

export type SpriteName = (typeof SPRITES)[number]

const images = new Map<string, HTMLImageElement>()

export function getSprite(name: string): HTMLImageElement | undefined {
  return images.get(name)
}

export async function loadAssets(onProgress: (loaded: number, total: number) => void): Promise<void> {
  const total = SPRITES.length
  let loaded = 0
  await Promise.all(
    SPRITES.map(
      (name) =>
        new Promise<void>((resolve) => {
          const img = new Image()
          img.crossOrigin = "anonymous"
          img.onload = () => {
            images.set(name, img)
            loaded++
            onProgress(loaded, total)
            resolve()
          }
          img.onerror = () => {
            loaded++
            onProgress(loaded, total)
            resolve() // engine draws a fallback shape for missing sprites
          }
          img.src = `/assets/${name}.png`
        }),
    ),
  )
}
