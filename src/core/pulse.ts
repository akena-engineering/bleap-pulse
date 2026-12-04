// Flatlines (silences long and unlikely enough to fire) and rate drops,
// both measured against the hour-of-week band.
import { band, countAt, type HourSeries, hourFloor } from "./band"
import { HOUR } from "./day"
import {
  FLATLINE_EXPECTED,
  FLATLINE_MIN_SILENCE_SEC,
  RATE_DROP_MIN_EXPECTED,
  RATE_DROP_RATIO,
} from "./thresholds"

export type Silence = {
  start: number // last debit before the gap
  end: number | null // next debit; null = still silent at `until`
  expected: number // debits the band expected across the gap
  firedAt: number // when the flatline rule would have fired
}

/**
 * Integrates the band median per second over [a, b]. Returns the total and
 * the first second at which it reached `target` (null if never).
 * Hours with a null band contribute 0.
 */
function integrate(series: HourSeries, a: number, b: number, target: number) {
  let total = 0
  let reached: number | null = null
  for (let h = hourFloor(a); h < b; h += HOUR) {
    const rate = (band(series, h)?.median ?? 0) / HOUR
    const lo = Math.max(a, h)
    const hi = Math.min(b, h + HOUR)
    const add = rate * (hi - lo)
    if (reached === null && total + add >= target && rate > 0)
      reached = lo + Math.ceil((target - total) / rate - 1e-9)
    total += add
  }
  return { total, reached }
}

/** The flatline rule: silent long enough while enough debits were expected. */
const fires = (silentSec: number, expected: number) =>
  silentSec >= FLATLINE_MIN_SILENCE_SEC && expected >= FLATLINE_EXPECTED

/** A silence [a, b]: debits the band expected across it, and if it fires. */
export function flatline(series: HourSeries, a: number, b: number) {
  const { total } = integrate(series, a, b, Infinity)
  return { expected: total, fires: fires(b - a, total) }
}

/** Silences between sorted debit timestamps, and the open one at `until`. */
export function findSilences(
  debitTs: number[],
  series: HourSeries,
  until: number,
): Silence[] {
  const out: Silence[] = []
  const check = (a: number, b: number, open: boolean) => {
    if (b - a < FLATLINE_MIN_SILENCE_SEC) return // skip the integration
    const { total, reached } = integrate(series, a, b, FLATLINE_EXPECTED)
    if (!fires(b - a, total) || reached === null) return
    out.push({
      start: a,
      end: open ? null : b,
      expected: total,
      firedAt: Math.max(a + FLATLINE_MIN_SILENCE_SEC, reached),
    })
  }
  for (let i = 1; i < debitTs.length; i++)
    check(debitTs[i - 1] as number, debitTs[i] as number, false)
  const last = debitTs.at(-1)
  if (last !== undefined && until > last) check(last, until, true)
  return out
}

export type RateDrop = { hour: number; actual: number; expected: number }

/** Complete hours with actual < RATE_DROP_RATIO × an expected ≥ the minimum. */
export function rateDrops(series: HourSeries): RateDrop[] {
  const out: RateDrop[] = []
  series.counts.forEach((_, i) => {
    const hour = series.start + i * HOUR
    const expected = band(series, hour)?.median ?? 0
    const actual = countAt(series, hour) ?? 0
    if (
      expected >= RATE_DROP_MIN_EXPECTED &&
      actual < RATE_DROP_RATIO * expected
    )
      out.push({ hour, actual, expected })
  })
  return out
}
