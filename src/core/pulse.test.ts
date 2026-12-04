import { describe, expect, it } from "vitest"
import type { HourSeries } from "./band"
import { findSilences, flatline, rateDrops } from "./pulse"

const H0 = 1_780_000_000 - (1_780_000_000 % 3600)
const WEEK = 168
// Five weeks at a flat hourly count; tests look at week 5.
const flat = (perHour: number, weeks = 5): HourSeries => ({
  start: H0,
  counts: new Array(weeks * WEEK).fill(perHour),
})
const W5 = H0 + 4 * WEEK * 3600 + 12 * 3600 // week 5, 12:00

describe("flatline", () => {
  it("fires only when long enough and enough debits were expected", () => {
    expect(flatline(flat(120), W5, W5 + 600)).toEqual({
      expected: 20,
      fires: true,
    })
    expect(flatline(flat(120), W5, W5 + 590).fires).toBe(false)
    expect(flatline(flat(60), W5, W5 + 900).fires).toBe(false)
  })
})

describe("findSilences", () => {
  it("fires 10 min into a silence at 2/min (expected 30)", () => {
    const s = findSilences([W5, W5 + 900, W5 + 1000], flat(120), W5 + 1000)
    expect(s).toEqual([
      { start: W5, end: W5 + 900, expected: 30, firedAt: W5 + 600 },
    ])
  })

  it("ignores 15 min at 1/min and 60 min at night rates", () => {
    expect(findSilences([W5, W5 + 900], flat(60), W5 + 900)).toEqual([])
    expect(findSilences([W5, W5 + 3600], flat(12), W5 + 3600)).toEqual([])
  })

  it("integrates expected debits across hours with different bands", () => {
    // 13 Jun shape: medians 111, 119.5, 107, 87 for 16:00–19:59
    const series = flat(0)
    const d0 = H0 + 4 * WEEK * 3600
    const medians = [111, 119.5, 107, 87, 70.5]
    for (let w = 0; w < 5; w++)
      medians.forEach((m, k) => {
        series.counts[w * WEEK + 16 + k] = m
      })
    const start = d0 + 16 * 3600 + 36 * 60
    const end = d0 + 20 * 3600 + 5 * 60
    const [s, ...rest] = findSilences([start, end], series, end)
    expect(rest).toEqual([])
    expect(s?.end).toBe(end)
    // 20 / (111/3600) s after 16:36 → 16:46:49
    expect(s?.firedAt).toBe(start + Math.ceil((20 * 3600) / 111))
    expect(s?.expected).toBeCloseTo(
      (24 / 60) * 111 + 119.5 + 107 + 87 + (5 / 60) * 70.5,
      6,
    )
  })

  it("reports a silence still open at `until` as ongoing", () => {
    const s = findSilences([W5], flat(120), W5 + 1200)
    expect(s).toEqual([
      { start: W5, end: null, expected: 40, firedAt: W5 + 600 },
    ])
  })

  it("contributes nothing while the band is null", () => {
    expect(findSilences([H0 + 3600, H0 + 7200], flat(120), H0 + 7200)).toEqual(
      [],
    )
  })
})

describe("rateDrops", () => {
  it("flags an hour under 40 % of an expected ≥ 60", () => {
    const s = flat(100)
    const h = 4 * WEEK + 12
    s.counts[h] = 30
    s.counts[h + 1] = 41
    expect(rateDrops(s)).toEqual([
      { hour: H0 + h * 3600, actual: 30, expected: 100 },
    ])
  })

  it("ignores hours expected below 60", () => {
    const s = flat(50)
    s.counts[4 * WEEK + 12] = 0
    expect(rateDrops(s)).toEqual([])
  })
})
