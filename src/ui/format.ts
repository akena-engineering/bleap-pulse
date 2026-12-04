// Display formatting. Every time is UTC; money is integer cents.
import { DAY, HOUR } from "../core/day"

const count = new Intl.NumberFormat("en-US")

export const fmtCount = (n: number) => count.format(Math.round(n))

/** "113 s", "19 min", "3 h", "3 h 29 min" */
export function fmtDuration(sec: number): string {
  if (sec < 120) return `${Math.round(sec)} s`
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** A round span in its largest whole unit: "30 s", "1 min", "6 h", "7 d". */
export function fmtSpan(sec: number): string {
  if (sec % DAY === 0) return `${sec / DAY} d`
  if (sec % HOUR === 0) return `${sec / HOUR} h`
  if (sec % 60 === 0) return `${sec / 60} min`
  return `${sec} s`
}

export const fmtEurCents = (c: number) => `€${(c / 100).toFixed(2)}`

/** A 0–1 share as "64 %". */
export const fmtPct = (share: number, digits = 0) =>
  `${(share * 100).toFixed(digits)} %`

export function fmtUsd(cents: number): string {
  const usd = cents / 100
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`
  if (usd >= 1e4) return `$${Math.round(usd / 1e3)}k`
  return `$${usd.toFixed(2)}`
}

const iso = (ts: number) => new Date(ts * 1000).toISOString()
export const fmtHM = (ts: number) => iso(ts).slice(11, 16)

/** "24 Oct" */
export const fmtDay = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })

/** "Sat 24 Oct 2026" */
export const fmtLongDay = (ts: number) =>
  new Date(ts * 1000)
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    })
    .replace(",", "")

/** "Sat 24 Oct" */
export const fmtWeekday = (ts: number) => fmtLongDay(ts).replace(/ \d{4}$/, "")

/** "Saturday" */
export const fmtWeekdayName = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  })

/** "25 Nov 10:17 UTC" */
export const fmtStamp = (ts: number) => `${fmtDay(ts)} ${fmtHM(ts)} UTC`

/** "Nov 2026" from "2026-11" */
export const fmtMonth = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
