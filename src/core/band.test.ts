import { describe, expect, it } from "vitest"
import { band, type HourSeries } from "./band"

const WEEK = 168
const H0 = 1_780_000_000 - (1_780_000_000 % 3600)

describe("band", () => {
  const counts = new Array(5 * WEEK).fill(0)
  const target = 4 * WEEK + 10
  counts[target - 4 * WEEK] = 100
  counts[target - 3 * WEEK] = 120
  counts[target - 2 * WEEK] = 80
  counts[target - WEEK] = 110
  const series: HourSeries = { start: H0, counts }

  it("takes the median, min and max of the same hour over 4 weeks", () => {
    expect(band(series, H0 + target * 3600)).toEqual({
      median: 105,
      lo: 80,
      hi: 120,
    })
  })

  it("counts a zero hour as 0", () => {
    const c = [...counts]
    c[target - WEEK] = 0
    expect(band({ start: H0, counts: c }, H0 + target * 3600)).toEqual({
      median: 90,
      lo: 0,
      hi: 120,
    })
  })

  it("is null with under 4 weeks of history", () => {
    expect(band(series, H0 + (3 * WEEK + 10) * 3600)).toBeNull()
  })
})
