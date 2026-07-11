// One-time asset preprocessing: chroma-key the magenta background to full
// transparency, despill magenta fringes, and trim empty borders so every
// sprite ships as a clean transparent PNG.
import sharp from "sharp"
import { readdir } from "node:fs/promises"
import path from "node:path"

const DIR = path.resolve(process.cwd(), process.argv[2] ?? "public/assets")

function isMagenta(r, g, b) {
  // Magenta family: strong red + blue, weak green relative to both
  return r > 120 && b > 120 && g < r * 0.62 && g < b * 0.62
}

async function processFile(file) {
  const fp = path.join(DIR, file)
  const img = sharp(fp).ensureAlpha()
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info

  for (let i = 0; i < data.length; i += channels) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (isMagenta(r, g, b)) {
      data[i + 3] = 0
    } else if (r > 100 && b > 100 && g < Math.min(r, b) * 0.85) {
      // Despill: soften magenta fringe pixels on edges
      const spill = Math.min(r, b) - g
      data[i] = Math.max(0, r - spill * 0.6)
      data[i + 2] = Math.max(0, b - spill * 0.6)
      data[i + 3] = Math.max(0, data[i + 3] - Math.floor(spill * 0.9))
    }
  }

  await sharp(data, { raw: { width, height, channels } })
    .png()
    .trim({ threshold: 10 })
    .toFile(fp + ".tmp.png")

  const { rename } = await import("node:fs/promises")
  await rename(fp + ".tmp.png", fp)
  console.log("processed", file)
}

const files = (await readdir(DIR)).filter((f) => f.endsWith(".png"))
for (const f of files) {
  try {
    await processFile(f)
  } catch (e) {
    console.error("failed", f, e.message)
  }
}
console.log("done")
