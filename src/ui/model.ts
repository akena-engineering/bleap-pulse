// Loads the anonymous snapshots and shapes them for the charts.
import { type Band, band, type HourSeries } from "../core/band"
import { HOUR } from "../core/day"
import { flatline } from "../core/pulse"
import {
  type Clocks,
  ClocksSchema,
  type Episodes,
  EpisodesSchema,
  type Flows,
  FlowsSchema,
  type Hours,
  HoursSchema,
  type Meta,
  MetaSchema,
  type Window,
  WindowsSchema,
} from "../data/snapshot"
import type { LiveTail } from "./useLiveTail"

export type Model = {
  meta: Meta
  hours: Hours
  series: HourSeries
  windows: Window[]
  flows: Flows
  clocks: Clocks
  episodes: Episodes
}

async function get<T>(name: string, schema: { parse: (x: unknown) => T }) {
  const res = await fetch(`/data/${name}.json`)
  if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`)
  return schema.parse(await res.json())
}

export async function loadModel(): Promise<Model> {
  const [meta, hours, windows, flows, clocks, episodes] = await Promise.all([
    get("meta", MetaSchema),
    get("hours", HoursSchema),
    get("windows", WindowsSchema),
    get("flows", FlowsSchema),
    get("clocks", ClocksSchema),
    get("episodes", EpisodesSchema),
  ])
  return {
    meta,
    hours,
    series: toSeries(hours),
    windows,
    flows,
    clocks,
    episodes,
  }
}

export const toSeries = (h: Hours): HourSeries => ({
  start: h.start,
  counts: h.eur.map((e, i) => e + (h.usd[i] ?? 0)),
})

export type EcgPoint = {
  t: number // minute start, unix seconds
  eur: number
  usd: number
  band: Band | null // per minute
}

/** The hour-of-week band of the hour holding `t`, scaled to a minute. */
export function minuteBand(series: HourSeries, t: number): Band | null {
  const b = band(series, t)
  return b && { median: b.median / 60, lo: b.lo / 60, hi: b.hi / 60 }
}

/** One point per minute, with the hour-of-week band scaled to a minute. */
export function ecgPoints(w: Window, series: HourSeries): EcgPoint[] {
  return w.eur.map((eur, i) => {
    const t = w.start + i * 60
    return { t, eur, usd: w.usd[i] ?? 0, band: minuteBand(series, t) }
  })
}

export type TracePoint = EcgPoint & { known: boolean }

/**
 * The live trace: `span` seconds ending at `end`, minute by minute. Minutes
 * come from the live tail where it has coverage, else from the snapshot's
 * recent window; anything else is unknown (drawn as a gap, never as zero).
 */
export function liveTrace(
  model: Model,
  live: Pick<LiveTail, "minutes" | "coveredFrom" | "coveredTo">,
  end: number,
  span: number,
): TracePoint[] {
  const recent = model.windows.find((w) => w.kind === "recent")
  const through = model.meta.indexedThrough.ts
  const first = end - span - ((end - span) % 60)
  const pts: TracePoint[] = []
  for (let t = first; t <= end; t += 60) {
    let eur = 0
    let usd = 0
    let known = false
    if (live.coveredTo && t >= live.coveredFrom && t <= live.coveredTo) {
      const m = live.minutes.get(t)
      eur = m?.eur ?? 0
      usd = m?.usd ?? 0
      known = true
    } else if (recent && t >= recent.start && t <= through) {
      const i = (t - recent.start) / 60
      eur = recent.eur[i] ?? 0
      usd = recent.usd[i] ?? 0
      known = true
    }
    pts.push({ t, eur, usd, known, band: minuteBand(model.series, t) })
  }
  return pts
}

export type RuleState =
  | "in-band"
  | "below-band"
  | "above-band"
  | "flatline"
  | "clear"
  | "no-data"

type Readout = {
  perMin: number | null // last 15 known minutes
  band: Band | null // per minute, this hour
  last60: { actual: number; lo: number; hi: number; median: number } | null
  rate: RuleState
  flatline: RuleState
  silentSec: number // since the last debit
}

/** The monitor readout from the last known minutes of a trace. */
export function readout(
  points: TracePoint[],
  series: HourSeries,
  now: number,
): Readout {
  const known = points.filter((p) => p.known)
  const last15 = known.slice(-15)
  const last60 = known.slice(-60)
  const hb = band(series, now - (now % HOUR))
  const sum = (ps: TracePoint[], f: (p: TracePoint) => number) =>
    ps.reduce((a, p) => a + f(p), 0)
  const w = last60.every((p) => p.band)
    ? {
        actual: sum(last60, (p) => p.eur + p.usd),
        lo: sum(last60, (p) => p.band?.lo ?? 0),
        hi: sum(last60, (p) => p.band?.hi ?? 0),
        median: sum(last60, (p) => p.band?.median ?? 0),
      }
    : null
  const lastDebit = known.findLast((p) => p.eur + p.usd > 0)
  const silentSec = lastDebit ? Math.max(0, now - (lastDebit.t + 60)) : 0
  return {
    perMin: last15.length
      ? sum(last15, (p) => p.eur + p.usd) / last15.length
      : null,
    band: hb && { median: hb.median / 60, lo: hb.lo / 60, hi: hb.hi / 60 },
    last60: w,
    rate:
      !w || last60.length < 60
        ? "no-data"
        : w.actual < w.lo
          ? "below-band"
          : w.actual > w.hi
            ? "above-band"
            : "in-band",
    flatline: !hb
      ? "no-data"
      : flatline(series, now - silentSec, now).fires
        ? "flatline"
        : "clear",
    silentSec,
  }
}
