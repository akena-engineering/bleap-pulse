// Turns the private indexer cache into anonymous snapshots in public/data/.
// This is the privacy boundary: output holds counts per hour and per minute,
// flow totals over FLOW_DAYS days, histograms and episodes only. Every file passes
// assertNoIdentifiers with an empty allow-list before it is written.
// usage: pnpm aggregate
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { isEur, isStable, tokenOf } from "../src/chain/bleap"
import type { Transfer } from "../src/chain/decode"
import { type HourSeries, hourFloor, median } from "../src/core/band"
import { type Classified, classify, type FlowKind } from "../src/core/classify"
import { addDays, DAY, dayOf, dayStart, HOUR } from "../src/core/day"
import { bounceSpikes, pickStory, toEpisodes } from "../src/core/episodes"
import { rateOn, usdCents } from "../src/core/fx"
import { findSilences, rateDrops } from "../src/core/pulse"
import { THRESHOLDS } from "../src/core/thresholds"
import {
  assertNoIdentifiers,
  type Clocks,
  ClocksSchema,
  type Episodes,
  EpisodesSchema,
  FLOW_DAYS,
  FLOW_KINDS,
  type Flows,
  FlowsSchema,
  type Hours,
  HoursSchema,
  type Meta,
  MetaSchema,
  type Window,
  WindowsSchema,
} from "../src/data/snapshot"
import { fmtHM, fmtLongDay } from "../src/ui/format"
import {
  CACHE_DIR,
  coverage,
  IndexStateSchema,
  readDay,
  SENDERS_PATH,
  SendersSchema,
} from "./cache"
import { loadRates } from "./ecb"

const OUT = "public/data"

// ---- load the private cache ------------------------------------------------

const files = readdirSync(CACHE_DIR).filter((f) =>
  /^\d{4}-\d{2}-\d{2}\.json$/.test(f),
)
const transfers: Transfer[] = []
for (const f of files.sort())
  for (const t of readDay(`${CACHE_DIR}/${f}`)) transfers.push(t)

// The state files of parallel runs must join into one contiguous range.
const indexedThrough = coverage(
  readdirSync(CACHE_DIR)
    .filter((f) => f.startsWith("state."))
    .flatMap(
      (f) =>
        IndexStateSchema.parse(
          JSON.parse(readFileSync(`${CACHE_DIR}/${f}`, "utf8")),
        ).ranges,
    ),
)
const until = indexedThrough.ts

if (!existsSync(SENDERS_PATH)) throw new Error("run pnpm senders first")
const kinds = SendersSchema.parse(
  JSON.parse(readFileSync(SENDERS_PATH, "utf8")),
)
const rates = await loadRates()
// A wallet without a kind would silently count as non-card.
const unknown = transfers.filter((t) => !(t.wallet in kinds)).length
if (unknown)
  throw new Error(
    `${unknown} transfers from unclassified wallets: run pnpm senders`,
  )

// ---- the pulse: stablecoin debits into the address --------------------------

const debits = transfers
  .filter((t) => t.dir === "in" && isStable(t.token))
  .sort((a, b) => a.ts - b.ts)
const debitTs = debits.map((t) => t.ts)
const firstDebit = debitTs[0] ?? 0

// Hours start at the first full UTC day; the last (partial) hour is included.
const hoursStart = dayStart(addDays(dayOf(firstDebit), 1))
const nHours = (hourFloor(until) - hoursStart) / HOUR + 1
const hours: Hours = {
  start: hoursStart,
  eur: new Array(nHours).fill(0),
  usd: new Array(nHours).fill(0),
}
for (const t of debits) {
  const i = (hourFloor(t.ts) - hoursStart) / HOUR
  if (i < 0) continue
  const side = isEur(t.token) ? hours.eur : hours.usd
  side[i] = (side[i] ?? 0) + 1
}
const series: HourSeries = {
  start: hoursStart,
  counts: hours.eur.map((e, i) => e + (hours.usd[i] ?? 0)),
}
const complete: HourSeries = { ...series, counts: series.counts.slice(0, -1) }

const silences = findSilences(
  debitTs.filter((t) => t >= hoursStart),
  series,
  until,
)
const dayDebits = new Map<string, number>()
for (const t of debitTs) bump(dayDebits, dayOf(t))

const episodes: Episodes = toEpisodes(
  silences,
  rateDrops(complete),
  series,
  until,
)
  .map((e) => {
    const days: Episodes[number]["days"] = []
    for (let d = dayOf(e.start); d <= dayOf(e.end - 1); d = addDays(d, 1))
      days.push({
        day: d,
        debits: dayDebits.get(d) ?? 0,
        weekBefore: dayDebits.get(addDays(d, -7)) ?? 0,
      })
    const silentSec = Math.max(
      0,
      ...silences
        .filter((s) => s.start >= e.start && s.start < e.end)
        .map((s) => (s.end ?? until) - s.start),
    )
    return {
      // date plus start time: two episodes can share a day
      id: `${dayOf(e.start)}T${fmtHM(e.start).replace(":", "")}`,
      ...e,
      expected: round1(e.expected),
      silentSec,
      days,
    }
  })
  .reverse() // newest first

// ---- minute windows (counts only) ------------------------------------------

function minuteWindow(
  id: string,
  label: string,
  kind: Window["kind"],
  from: number,
  to: number,
): Window {
  const start = from - (from % 60)
  const n = Math.ceil((Math.min(to, until + 1) - start) / 60)
  const eur = new Array(n).fill(0)
  const usd = new Array(n).fill(0)
  const stop = start + n * 60
  for (let k = lowerBound(debitTs, start); k < debits.length; k++) {
    const t = debits[k] as Transfer
    if (t.ts >= stop) break
    const side = isEur(t.token) ? eur : usd
    const i = Math.floor((t.ts - start) / 60)
    side[i] += 1
  }
  return { id, label, kind, start, eur, usd }
}

const episodeDays = new Set(episodes.flatMap((e) => e.days.map((d) => d.day)))
let refDay = addDays(dayOf(until), -1)
while (
  new Date(dayStart(refDay) * 1000).getUTCDay() !== 2 ||
  episodeDays.has(refDay)
)
  refDay = addDays(refDay, -1)

const fmtDay = (d: string) => fmtLongDay(dayStart(d))

const windows: Window[] = [
  minuteWindow("recent", "Last 48 h", "recent", until - 2 * DAY, until + 1),
  minuteWindow(
    "reference",
    `${fmtDay(refDay)} (reference weekday)`,
    "reference",
    dayStart(refDay),
    dayStart(refDay) + DAY,
  ),
  ...episodes.map((e) =>
    minuteWindow(
      e.id,
      fmtDay(e.id),
      "episode",
      hourFloor(e.start) - 6 * HOUR,
      hourFloor(e.end) + 7 * HOUR,
    ),
  ),
]

// ---- flows over the last FLOW_DAYS full days ----------------------------------

const classified = classify(transfers, kinds)
const lastFull =
  dayOf(until + 1) === dayOf(until) ? addDays(dayOf(until), -1) : dayOf(until)
const flowFrom = addDays(lastFull, 1 - FLOW_DAYS)
const inWindow = (t: { ts: number }) =>
  t.ts >= dayStart(flowFrom) && t.ts < dayStart(lastFull) + DAY

const cents = (t: Transfer) => {
  const tok = tokenOf(t.token)
  if (!tok || tok.ccy === "ETH") return 0 // WETH is counted, not priced
  return usdCents(tok.ccy, BigInt(t.value), tok.decimals, dayOf(t.ts), rates)
}

const rowsByKind = new Map<FlowKind, { count: number; usdCents: number }>(
  FLOW_KINDS.map((k) => [k, { count: 0, usdCents: 0 }]),
)
const spendPerDay = new Map<string, number>()
const spendWallets30 = new Set<string>()
const ticketsEur: number[] = []
for (const t of classified) {
  if (!inWindow(t)) continue
  const row = rowsByKind.get(t.kind)
  if (!row) continue
  row.count++
  row.usdCents += cents(t)
  if (t.kind !== "card-spend") continue
  bump(spendPerDay, dayOf(t.ts))
  spendWallets30.add(t.wallet)
  if (isEur(t.token))
    ticketsEur.push(Math.round(Number(BigInt(t.value) / 10n ** 14n) / 100))
}
const rowsOut = FLOW_KINDS.map((kind) => ({
  kind,
  ...(rowsByKind.get(kind) ?? { count: 0, usdCents: 0 }),
}))
const grossIn = rowsOut
  .filter(
    (r) =>
      r.kind === "card-spend" ||
      r.kind === "conversion" ||
      r.kind === "non-card-in",
  )
  .reduce((a, r) => a + r.usdCents, 0)
const spend = rowsByKind.get("card-spend")?.usdCents ?? 0

const monthOf = (ts: number) => dayOf(ts).slice(0, 7)
const monthly = new Map<string, Flows["monthly"][number] & { w: Set<string> }>()
for (const t of classified) {
  if (t.kind !== "card-spend") continue
  const m = monthOf(t.ts)
  const row = monthly.get(m) ?? {
    month: m,
    cardSpend: 0,
    cardWallets: 0,
    eure: 0,
    eura: 0,
    usd: 0,
    w: new Set(),
  }
  row.cardSpend++
  row.w.add(t.wallet)
  row[mixKey(t.token)]++
  monthly.set(m, row)
}

const TICKET_BINS = [500, 1000, 2000, 5000, 10_000, 50_000]
const flows: Flows = {
  window: { from: flowFrom, to: lastFull },
  rows: rowsOut,
  grossInUsdCents: grossIn,
  cardSpendShare: round4(spend / grossIn),
  swipesPerDayMedian: median([...spendPerDay.values()]),
  cardWallets: spendWallets30.size,
  monthly: [...monthly.values()]
    .sort((a, b) => (a.month < b.month ? -1 : 1))
    .map(({ w, ...r }) => ({ ...r, cardWallets: w.size })),
  ticketEurCents: histogram(ticketsEur, TICKET_BINS),
}

// ---- bounce and refund clocks -------------------------------------------------

const refunds = classified.filter(
  (t): t is Classified & { lagSec: number } =>
    t.kind === "refund" && t.lagSec !== undefined,
)
const bounces = refunds.filter((t) => t.bounce)
const swipesByMonth = new Map<string, number>()
const swipesByDay = new Map<string, number>()
for (const t of classified)
  if (t.kind === "card-spend") {
    const day = dayOf(t.ts)
    bump(swipesByMonth, day.slice(0, 7))
    bump(swipesByDay, day)
  }
const bouncesByMonth = new Map<string, number>()
const bouncesByDay = new Map<string, number>()
for (const b of bounces) {
  const day = dayOf(b.ts - b.lagSec) // attributed to the debit's day
  bump(bouncesByMonth, day.slice(0, 7))
  bump(bouncesByDay, day)
}
const daily = [...swipesByDay.keys()]
  .sort()
  .filter((d) => d <= lastFull)
  .map((day) => ({
    day,
    swipes: swipesByDay.get(day) ?? 0,
    bounces: bouncesByDay.get(day) ?? 0,
  }))

const refundLags = refunds.filter(inWindow).map((r) => r.lagSec)
const refundHist = histogram(refundLags, [
  HOUR,
  6 * HOUR,
  DAY,
  7 * DAY,
  30 * DAY,
  90 * DAY,
])
const clocks: Clocks = {
  bounceMonthly: [...swipesByMonth.keys()].sort().map((month) => ({
    month,
    swipes: swipesByMonth.get(month) ?? 0,
    bounces: bouncesByMonth.get(month) ?? 0,
  })),
  bounceLagSec: histogram(
    bounces.map((b) => b.lagSec),
    [30, 60, 120, 300, 900, 1800],
  ),
  bounceSpikeDays: bounceSpikes(daily),
  refundLag30d: {
    ...refundHist,
    p90: quantile(refundLags, 0.9),
    over30d: refundLags.filter((l) => l > 30 * DAY).length,
  },
}

const story = pickStory(episodes)
if (!story) throw new Error("no episodes for the intro")
const meta: Meta = {
  indexedThrough,
  firstDebit,
  coverage:
    "Arbitrum · ≈ 99 % of Bleap card debits. Ethereum, Polygon, Base: not indexed.",
  fxSource: `ECB euro reference rate (USD per EUR), last ${rateOn(lastFull, rates)} on or before ${lastFull}`,
  thresholds: THRESHOLDS,
  story,
}

// ---- write, behind the privacy guard -------------------------------------------

const out: [string, unknown, { parse: (x: unknown) => unknown }][] = [
  ["meta", meta, MetaSchema],
  ["hours", hours, HoursSchema],
  ["windows", windows, WindowsSchema],
  ["flows", flows, FlowsSchema],
  ["clocks", clocks, ClocksSchema],
  ["episodes", episodes, EpisodesSchema],
]
let total = 0
for (const [name, data, schema] of out) {
  const json = JSON.stringify(schema.parse(data))
  assertNoIdentifiers(json, new Set())
  writeFileSync(`${OUT}/${name}.json`, json)
  total += json.length
  console.error(`${OUT}/${name}.json: ${(json.length / 1024).toFixed(0)} kB`)
}
console.error(`total ${(total / 1024).toFixed(0)} kB`)

// Counts-only summary for findings.md.
const fmt = (ts: number) => `${dayOf(ts)}T${fmtHM(ts)}`
console.error(
  JSON.stringify({
    through: fmt(until),
    flows: Object.fromEntries(
      rowsOut.map((r) => [r.kind, [r.count, Math.round(r.usdCents / 100)]]),
    ),
    grossIn: Math.round(grossIn / 100),
    share: flows.cardSpendShare,
    swipesPerDay: flows.swipesPerDayMedian,
    wallets: flows.cardWallets,
    ticketMedian: flows.ticketEurCents.median,
    refunds: [
      refundLags.length,
      clocks.refundLag30d.median,
      clocks.refundLag30d.p90,
      clocks.refundLag30d.over30d,
    ],
    bounceLag: clocks.bounceLagSec.median,
    bounceSpikeDays: clocks.bounceSpikeDays,
  }),
)
for (const m of clocks.bounceMonthly.slice(-12))
  console.error(
    `${m.month} bounce ${((100 * m.bounces) / m.swipes).toFixed(2)} %`,
  )
for (const e of episodes)
  console.error(
    `${e.id} ${fmt(e.start)} → ${fmt(e.end)}${e.ongoing ? " (ongoing)" : ""} fired ${fmt(e.firedAt)} ${e.rules.join("+")} debits ${e.debits} vs ${e.expected} silent ${Math.round(e.silentSec / 60)} min catch-up ${e.catchUp ? `${e.catchUp.actual} vs ${e.catchUp.expected}` : "no"}`,
  )

// ---- helpers ----------------------------------------------------------------------

function bump(m: Map<string, number>, key: string) {
  m.set(key, (m.get(key) ?? 0) + 1)
}

/** First index in sorted `xs` with a value ≥ x. */
function lowerBound(xs: number[], x: number) {
  let lo = 0
  let hi = xs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((xs[mid] as number) < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

function histogram(xs: number[], bins: number[]) {
  const counts = new Array(bins.length + 1).fill(0)
  for (const x of xs) {
    const i = bins.findIndex((ub) => x <= ub)
    counts[i < 0 ? bins.length : i]++
  }
  return { bins, counts, median: xs.length ? median(xs) : 0 }
}

function quantile(xs: number[], q: number) {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0
}

/** The monthly token-mix column a card debit counts in. */
function mixKey(token: string): "eure" | "eura" | "usd" {
  const sym = tokenOf(token)?.sym
  return sym === "EURe" ? "eure" : sym === "EURA" ? "eura" : "usd"
}

function round1(x: number) {
  return Math.round(x * 10) / 10
}
function round4(x: number) {
  return Math.round(x * 10_000) / 10_000
}
