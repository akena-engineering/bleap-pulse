import { describe, expect, it } from "vitest"
import type { Hours, Window } from "../data/snapshot"
import { ecgPoints, toSeries } from "./model"

const WEEK = 168
const H0 = 1_780_000_000 - (1_780_000_000 % 3600)

describe("ecgPoints", () => {
  // Five weeks at 120 debits an hour (90 EUR + 30 USD): band 2 per minute.
  const hours: Hours = {
    start: H0,
    eur: new Array(5 * WEEK).fill(90),
    usd: new Array(5 * WEEK).fill(30),
  }

  it("turns minute counts into stacked spikes with the band per minute", () => {
    const w: Window = {
      id: "x",
      label: "x",
      kind: "recent",
      start: H0 + 4 * WEEK * 3600,
      eur: [3, 0],
      usd: [1, 0],
    }
    const pts = ecgPoints(w, toSeries(hours))
    expect(pts).toEqual([
      { t: w.start, eur: 3, usd: 1, band: { median: 2, lo: 2, hi: 2 } },
      { t: w.start + 60, eur: 0, usd: 0, band: { median: 2, lo: 2, hi: 2 } },
    ])
  })

  it("has no band in the first four weeks", () => {
    const w: Window = {
      id: "x",
      label: "x",
      kind: "recent",
      start: H0,
      eur: [1],
      usd: [0],
    }
    expect(ecgPoints(w, toSeries(hours))[0]?.band).toBeNull()
  })
})
