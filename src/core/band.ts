// Expected band: the same UTC hour-of-week over the previous BAND_WEEKS weeks.
import { DAY, HOUR } from "./day"
import { BAND_WEEKS } from "./thresholds"

/** Debits per UTC hour, dense (zeros included) from `start`. */
export type HourSeries = { start: number; counts: number[] }
export type Band = { median: number; lo: number; hi: number }

const WEEK_SEC = 7 * DAY

export const hourFloor = (ts: number) => ts - (((ts % HOUR) + HOUR) % HOUR)

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2
    ? (s[m] as number)
    : ((s[m - 1] as number) + (s[m] as number)) / 2
}

/** Null when any of the BAND_WEEKS reference hours is outside the series. */
export function band(series: HourSeries, hourTs: number): Band | null {
  const xs: number[] = []
  for (let w = 1; w <= BAND_WEEKS; w++) {
    const i = (hourFloor(hourTs) - w * WEEK_SEC - series.start) / HOUR
    const c = series.counts[i]
    if (i < 0 || c === undefined) return null
    xs.push(c)
  }
  return { median: median(xs), lo: Math.min(...xs), hi: Math.max(...xs) }
}

/** Actual count of the hour starting at `hourTs` (undefined outside). */
export const countAt = (series: HourSeries, hourTs: number) =>
  series.counts[(hourFloor(hourTs) - series.start) / HOUR]
