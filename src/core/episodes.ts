// Merges flatline and rate-drop signals into episodes, with the catch-up
// burst (if any) in the hour the episode ends or the next; and bounce-spike
// days.
import { band, countAt, type HourSeries, hourFloor, median } from "./band"
import { DAY, HOUR } from "./day"
import type { RateDrop, Silence } from "./pulse"
import {
  BOUNCE_SPIKE_LOOKBACK_DAYS,
  BOUNCE_SPIKE_MIN,
  BOUNCE_SPIKE_RATIO,
  BOUNCE_SPIKE_WARMUP_DAYS,
  CATCH_UP_RATIO,
  EPISODE_MERGE_SEC,
} from "./thresholds"

export type Rule = "flatline" | "rate-drop"
export type HourCount = { hour: number; actual: number; expected: number }

export type Episode = {
  start: number
  end: number
  ongoing: boolean // still silent at the index end
  firedAt: number // earliest time a rule would have fired
  rules: Rule[]
  debits: number
  expected: number
  catchUp: HourCount | null
}

type Signal = {
  start: number
  end: number
  firedAt: number
  rule: Rule
  open: boolean
}

/**
 * Debits and expected count over the complete UTC hours inside the episode.
 * A shorter episode is all silence: 0 debits against the silences' expected.
 */
function tally(
  series: HourSeries,
  start: number,
  end: number,
  sig: Signal[],
  silences: Silence[],
) {
  const first = hourFloor(start + HOUR - 1)
  const last = hourFloor(end)
  if (last > first) {
    let debits = 0
    let expected = 0
    for (let h = first; h < last; h += HOUR) {
      debits += countAt(series, h) ?? 0
      expected += band(series, h)?.median ?? 0
    }
    return { debits, expected }
  }
  const inside = silences.filter((s) => sig.some((g) => g.start === s.start))
  return { debits: 0, expected: inside.reduce((a, s) => a + s.expected, 0) }
}

export function toEpisodes(
  silences: Silence[],
  drops: RateDrop[],
  series: HourSeries,
  until: number = series.start + series.counts.length * HOUR,
): Episode[] {
  const signals: Signal[] = [
    ...silences.map((s) => ({
      start: s.start,
      end: s.end ?? until,
      firedAt: s.firedAt,
      rule: "flatline" as const,
      open: s.end === null,
    })),
    ...drops.map((d) => ({
      start: d.hour,
      end: d.hour + HOUR,
      firedAt: d.hour + HOUR,
      rule: "rate-drop" as const,
      open: false,
    })),
  ].sort((a, b) => a.start - b.start)

  const groups: Signal[][] = []
  for (const s of signals) {
    const g = groups.at(-1)
    const gEnd = g ? Math.max(...g.map((x) => x.end)) : -Infinity
    if (g && s.start - gEnd < EPISODE_MERGE_SEC) g.push(s)
    else groups.push([s])
  }

  return groups.map((g) => {
    const start = Math.min(...g.map((s) => s.start))
    const end = Math.max(...g.map((s) => s.end))
    const ongoing = g.some((s) => s.open)
    const rules = (["flatline", "rate-drop"] as const).filter((r) =>
      g.some((s) => s.rule === r),
    )
    // The burst lands in the hour the episode ends or the one after.
    const catchUp = ongoing
      ? null
      : ([hourFloor(end), hourFloor(end) + HOUR]
          .map((hour) => ({
            hour,
            actual: countAt(series, hour),
            expected: band(series, hour)?.median,
          }))
          .find(
            (c): c is HourCount =>
              c.actual !== undefined &&
              c.expected !== undefined &&
              c.actual > CATCH_UP_RATIO * c.expected,
          ) ?? null)
    return {
      start,
      end,
      ongoing,
      firedAt: Math.min(...g.map((s) => s.firedAt)),
      rules,
      ...tally(series, start, end, g, silences),
      catchUp,
    }
  })
}

type DayRow = { day: string; debits: number; weekBefore: number }
const dayRatio = (d: DayRow) => d.debits / Math.max(1, d.weekBefore)

/** The day that fell furthest below the same weekday a week before. */
export const worstDay = <D extends DayRow>(e: { days: D[] }): D | undefined =>
  e.days.reduce<D | undefined>(
    (w, d) => (w && dayRatio(w) <= dayRatio(d) ? w : d),
    undefined,
  )

/** Long enough that the day-by-day comparison tells the story. */
export const isMultiDay = (e: { start: number; end: number }) =>
  e.end - e.start > 20 * HOUR

/** Episodes the page counts as "the last 12 months". */
export const isRecent = (e: { start: number }, through: number) =>
  through - e.start < 365 * DAY

/**
 * The intro's two stories: the deepest multi-day fall without a catch-up,
 * and the single-day stop with the biggest catch-up burst (by ratio).
 */
export function pickStory<
  E extends {
    id: string
    start: number
    end: number
    days: DayRow[]
    catchUp: HourCount | null
  },
>(episodes: E[]): { flat: string; hidden: string } | null {
  const ratio = (e: E) => Math.min(...e.days.map(dayRatio))
  const burst = (e: E) => (e.catchUp?.actual ?? 0) / (e.catchUp?.expected ?? 1)
  const flat =
    episodes
      .filter((e) => !e.catchUp && isMultiDay(e))
      .sort((a, b) => ratio(a) - ratio(b))[0] ?? episodes[0]
  const hidden =
    episodes
      .filter((e) => e.catchUp && e.days.length === 1)
      .sort((a, b) => burst(b) - burst(a))[0] ?? episodes[0]
  return flat && hidden ? { flat: flat.id, hidden: hidden.id } : null
}

/** Days whose bounce rate is above BOUNCE_SPIKE_RATIO × the trailing median. */
export function bounceSpikes(
  daily: { day: string; swipes: number; bounces: number }[],
): string[] {
  const rates = daily.map((d) => (d.swipes ? d.bounces / d.swipes : 0))
  return daily
    .filter((d, i) => {
      if (i < BOUNCE_SPIKE_WARMUP_DAYS || d.bounces < BOUNCE_SPIKE_MIN)
        return false
      const base = median(
        rates.slice(Math.max(0, i - BOUNCE_SPIKE_LOOKBACK_DAYS), i),
      )
      return (rates[i] as number) > BOUNCE_SPIKE_RATIO * base
    })
    .map((d) => d.day)
}
