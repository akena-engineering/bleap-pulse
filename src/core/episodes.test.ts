import { describe, expect, it } from "vitest"
import type { HourSeries } from "./band"
import { bounceSpikes, pickStory, toEpisodes, worstDay } from "./episodes"
import type { Silence } from "./pulse"

const H0 = 1_780_000_000 - (1_780_000_000 % 3600)
const WEEK = 168
const D = H0 + 4 * WEEK * 3600 // a day in week 5, 00:00
const series = (): HourSeries => ({
  start: H0,
  counts: new Array(5 * WEEK).fill(70.5),
})
const at = (h: number, m = 0) => D + h * 3600 + m * 60
const sil = (a: number, b: number | null): Silence => ({
  start: a,
  end: b,
  expected: 25,
  firedAt: a + 600,
})

describe("toEpisodes", () => {
  it("merges signals under 4 h apart", () => {
    const e = toEpisodes(
      [sil(at(1, 32), at(2, 57)), sil(at(6, 23), at(6, 50))],
      [],
      series(),
    )
    expect(e).toHaveLength(1)
    expect(e[0]).toMatchObject({
      start: at(1, 32),
      end: at(6, 50),
      firedAt: at(1, 42),
      rules: ["flatline"],
    })
  })

  it("keeps signals 5 h apart separate", () => {
    const e = toEpisodes(
      [sil(at(1), at(1, 30)), sil(at(6, 30), at(7))],
      [],
      series(),
    )
    expect(e).toHaveLength(2)
  })

  it("finds a catch-up burst in the hour the episode ends", () => {
    const s = series()
    const endHour = 4 * WEEK + 20
    for (const h of [17, 18, 19]) s.counts[4 * WEEK + h] = 0
    s.counts[endHour] = 415
    const [e] = toEpisodes([sil(at(16, 36), at(20, 5))], [], s)
    expect(e?.catchUp).toEqual({ hour: at(20), actual: 415, expected: 70.5 })
    // complete hours 17–19: 0 debits vs 3 × 70.5 expected
    expect(e?.debits).toBe(0)
    expect(e?.expected).toBeCloseTo(211.5)
  })

  it("finds a burst in the hour after an episode that ends late in an hour", () => {
    const s = series()
    s.counts[4 * WEEK + 16] = 600
    const [e] = toEpisodes([sil(at(14, 10), at(15, 57))], [], s)
    expect(e?.catchUp).toEqual({ hour: at(16), actual: 600, expected: 70.5 })
  })

  it("has no catch-up without a burst, and merges rate drops", () => {
    const s = series()
    s.counts[4 * WEEK + 10] = 10
    const [e] = toEpisodes(
      [sil(at(9, 27), at(9, 50))],
      [{ hour: at(10), actual: 10, expected: 70.5 }],
      s,
    )
    expect(e).toMatchObject({
      start: at(9, 27),
      end: at(11),
      rules: ["flatline", "rate-drop"],
      catchUp: null,
    })
  })

  it("marks an episode still open at the index end as ongoing", () => {
    const [e] = toEpisodes([sil(at(9), null)], [], series(), at(9, 40))
    expect(e?.ongoing).toBe(true)
    expect(e?.end).toBe(at(9, 40))
    expect(e?.catchUp).toBeNull()
  })
})

describe("bounceSpikes", () => {
  it("flags a day above 3 × the trailing median with ≥ 20 bounces", () => {
    const days = Array.from({ length: 20 }, (_, i) => ({
      day: `2026-06-${String(i + 1).padStart(2, "0")}`,
      swipes: 1000,
      bounces: 15,
    }))
    days[15] = { day: "2026-06-16", swipes: 1000, bounces: 60 }
    days[16] = { day: "2026-06-17", swipes: 100, bounces: 10 } // < 20
    expect(bounceSpikes(days)).toEqual(["2026-06-16"])
  })
})

describe("worstDay and pickStory", () => {
  const day = (d: string, debits: number, weekBefore: number) => ({
    day: d,
    debits,
    weekBefore,
  })
  const ep = (id: string, hours: number, days: number[], burst = 0) => ({
    id,
    start: 0,
    end: hours * 3600,
    days: days.map((r, i) => day(`2026-06-0${i + 1}`, r * 100, 100)),
    catchUp: burst ? { hour: 0, actual: burst, expected: 10 } : null,
  })

  it("picks the first day with the lowest ratio", () => {
    expect(worstDay(ep("a", 48, [0.5, 0.2, 0.2]))?.day).toBe("2026-06-02")
  })

  it("picks the deepest multi-day fall and the biggest one-day burst", () => {
    const story = pickStory([
      ep("short", 2, [0.1]),
      ep("deep", 48, [0.3, 0.1]),
      ep("shallow", 30, [0.6, 0.5]),
      ep("burst", 3, [0.9], 50),
      ep("bigger", 3, [0.9], 80),
    ])
    expect(story).toEqual({ flat: "deep", hidden: "bigger" })
  })
})
