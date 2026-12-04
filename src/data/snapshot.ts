// Anonymous aggregate snapshots in public/data/: the privacy boundary.
// Counts per hour and per minute, flow totals over ≥ 1 day, histograms and
// episodes. No address of any kind and no tx hash (assertNoIdentifiers runs
// with an empty allow-list); per-minute and per-hour series carry counts only.
import { z } from "zod"

const ts = z.number().int()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const month = z.string().regex(/^\d{4}-\d{2}$/)
const count = z.number().int().nonnegative()
const counts = z.array(count)

/** Flows, tickets and refund lags cover this many full UTC days. */
export const FLOW_DAYS = 30

export const FLOW_KINDS = [
  "card-spend",
  "conversion",
  "non-card-in",
  "trade",
  "conversion-leg",
  "refund",
  "credit",
  "sweep",
] as const

export const MetaSchema = z.strictObject({
  indexedThrough: z.strictObject({ block: z.number().int(), ts }),
  firstDebit: ts,
  coverage: z.string(),
  fxSource: z.string(),
  thresholds: z.record(z.string(), z.number()),
  /** Episode ids the video intro tells: a flatline and a hidden stop. */
  story: z.strictObject({ flat: z.string(), hidden: z.string() }),
})
export type Meta = z.infer<typeof MetaSchema>

/** Stablecoin debits per UTC hour from `start`, by currency. */
export const HoursSchema = z.strictObject({
  start: ts,
  eur: counts,
  usd: counts,
})
export type Hours = z.infer<typeof HoursSchema>

/** Stablecoin debits per UTC minute from `start`, by currency. */
export const WindowSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["episode", "reference", "recent"]),
  start: ts,
  eur: counts,
  usd: counts,
})
export const WindowsSchema = z.array(WindowSchema)
export type Window = z.infer<typeof WindowSchema>

const Histogram = z.strictObject({
  bins: z.array(z.number()), // upper bounds; the last bin is open-ended
  counts,
  median: z.number(),
})

export const FlowsSchema = z.strictObject({
  window: z.strictObject({ from: day, to: day }),
  rows: z.array(
    z.strictObject({
      kind: z.enum(FLOW_KINDS),
      count,
      usdCents: z.number().int(),
    }),
  ),
  grossInUsdCents: z.number().int(),
  cardSpendShare: z.number(),
  swipesPerDayMedian: z.number(),
  cardWallets: count,
  monthly: z.array(
    z.strictObject({
      month,
      cardSpend: count,
      cardWallets: count,
      eure: count,
      eura: count,
      usd: count,
    }),
  ),
  ticketEurCents: Histogram,
})
export type Flows = z.infer<typeof FlowsSchema>

export const ClocksSchema = z.strictObject({
  bounceMonthly: z.array(
    z.strictObject({ month, swipes: count, bounces: count }),
  ),
  bounceLagSec: Histogram,
  bounceSpikeDays: z.array(day),
  refundLag30d: Histogram.extend({ p90: z.number(), over30d: count }),
})
export type Clocks = z.infer<typeof ClocksSchema>

const HourCount = z.strictObject({
  hour: ts,
  actual: z.number(),
  expected: z.number(),
})

export const EpisodesSchema = z.array(
  z.strictObject({
    id: z.string(),
    start: ts,
    end: ts,
    ongoing: z.boolean(),
    firedAt: ts,
    rules: z.array(z.enum(["flatline", "rate-drop"])),
    debits: count,
    expected: z.number(),
    silentSec: z.number().int(), // longest zero-debit stretch
    catchUp: HourCount.nullable(),
    days: z.array(z.strictObject({ day, debits: count, weekBefore: count })),
  }),
)
export type Episodes = z.infer<typeof EpisodesSchema>
export type EpisodeRow = Episodes[number]

/**
 * Throws if `json` contains any 32-byte hex value (tx hash) or a 20-byte
 * address outside `allowedAddresses`. Bleap Pulse passes an empty set: no
 * address of any kind ships. Runs in the tests and in scripts/aggregate.ts.
 */
export function assertNoIdentifiers(
  json: string,
  allowedAddresses: ReadonlySet<string>,
): void {
  const hashes = json.match(/0x[0-9a-fA-F]{64}/g)
  if (hashes) throw new Error(`snapshot contains a 32-byte hash: ${hashes[0]}`)
  for (const m of json.matchAll(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g)) {
    if (!allowedAddresses.has(m[0].toLowerCase()))
      throw new Error(`snapshot contains an address: ${m[0]}`)
  }
}
