// ECB EUR→USD reference rates and USD cents for raw token amounts.
import { z } from "zod"
import { addDays } from "./day"

/** USD per EUR by "YYYY-MM-DD" (ECB publishes on TARGET working days). */
export type Rates = Map<string, number>

const Row = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rate: z.number().positive(),
})

/**
 * Parses the ECB data API's csvdata (EXR/D.USD.EUR.SP00.A).
 * ponytail: plain comma split; TIME_PERIOD and OBS_VALUE come before the
 * quoted title columns, so only the columns we read must be unquoted.
 */
export function parseEcbCsv(csv: string): Rates {
  const [header, ...lines] = csv.trim().split("\n")
  const cols = (header ?? "").split(",")
  const iDay = cols.indexOf("TIME_PERIOD")
  const iRate = cols.indexOf("OBS_VALUE")
  if (iDay < 0 || iRate < 0) throw new Error("ECB csv: missing columns")
  const rates: Rates = new Map()
  for (const line of lines) {
    const f = line.split(",")
    const { day, rate } = Row.parse({
      day: f[iDay],
      rate: Number(f[iRate]),
    })
    rates.set(day, rate)
  }
  return rates
}

// Longest ECB gap is Easter (Good Friday to Easter Monday: 4 days).
const MAX_GAP_DAYS = 10

/** Rate of `day`, or of the last earlier day with one; throws if none. */
export function rateOn(day: string, rates: Rates): number {
  for (let i = 0, d = day; i <= MAX_GAP_DAYS; i++, d = addDays(d, -1)) {
    const r = rates.get(d)
    if (r !== undefined) return r
  }
  throw new Error(`no ECB rate on or before ${day}`)
}

/** Integer USD cents of a raw EUR/USD token amount on `day`. */
export function usdCents(
  ccy: "EUR" | "USD",
  raw: bigint,
  decimals: number,
  day: string,
  rates: Rates,
): number {
  const units = Number(raw) / 10 ** decimals
  const fx = ccy === "EUR" ? rateOn(day, rates) : 1
  return Math.round(units * fx * 100)
}
