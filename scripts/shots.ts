// Headless screenshots for visual review and the video storyboard.
// usage: pnpm dev (port 5190), then: pnpm shots [url-suffix ...]
// Writes shots/<name>.png at 1920×1080 (full page) and 390×844.
import { mkdirSync } from "node:fs"
import { chromium } from "playwright"

const BASE = process.env.BASE ?? "http://localhost:5190/"
const targets = process.argv.slice(2)
const pages = targets.length
  ? targets
  : ["", "?window=2026-06-13T1636", "?window=reference"]
mkdirSync("shots", { recursive: true })
const browser = await chromium.launch()
for (const [w, h, tag] of [
  [1920, 1080, "desktop"],
  [390, 844, "phone"],
] as const) {
  const page = await browser.newPage({ viewport: { width: w, height: h } })
  for (const suffix of pages) {
    await page.goto(BASE + suffix)
    await page.waitForSelector(".monitor")
    await page.waitForTimeout(2500)
    const name = `${tag}-${suffix.replace(/[^a-z0-9-]+/gi, "_") || "home"}`
    await page.screenshot({ path: `shots/${name}.png`, fullPage: true })
    await page.screenshot({ path: `shots/${name}-fold.png` })
    const ids = await page.evaluate(() => {
      const text = document.getElementById("root")?.textContent ?? ""
      return (text.match(/0x[0-9a-fA-F]{6,}/g) ?? []).length
    })
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    console.error(
      `${name}: ${ids} hex identifiers in the DOM text${overflow ? ", HORIZONTAL OVERFLOW" : ""}`,
    )
  }
  await page.close()
}
await browser.close()
