import { describe, expect, it } from "vitest"
import {
  assertNoIdentifiers,
  FlowsSchema,
  HoursSchema,
  WindowSchema,
} from "./snapshot"

const NONE = new Set<string>()

describe("assertNoIdentifiers (empty allow-list)", () => {
  it("throws on any 20-byte address", () => {
    const json = JSON.stringify({ x: `0x${"ab".repeat(20)}` })
    expect(() => assertNoIdentifiers(json, NONE)).toThrow(/address/)
  })

  it("throws on any 32-byte hash", () => {
    const json = JSON.stringify({ tx: `0x${"cd".repeat(32)}` })
    expect(() => assertNoIdentifiers(json, NONE)).toThrow(/hash/)
  })

  it("passes a real-shaped Hours snapshot", () => {
    const hours = HoursSchema.parse({
      start: 1_729_814_400,
      eur: [12, 0, 7],
      usd: [3, 1, 0],
    })
    expect(() => assertNoIdentifiers(JSON.stringify(hours), NONE)).not.toThrow()
  })
})

describe("snapshot schemas", () => {
  const w = {
    id: "ref",
    label: "Tue 17 Nov 2026",
    kind: "reference",
    start: 1_795_392_000,
    eur: [1, 2],
    usd: [0, 1],
  }

  it("lets per-minute windows carry counts only", () => {
    expect(WindowSchema.parse(w)).toEqual(w)
    expect(() => WindowSchema.parse({ ...w, amount: [10] })).toThrow()
    expect(() => WindowSchema.parse({ ...w, wallet: "x" })).toThrow()
    expect(() => WindowSchema.parse({ ...w, eur: [1.5] })).toThrow()
  })

  it("accepts only FlowKind rows", () => {
    const rows = (kind: string) => ({
      window: { from: "2026-10-26", to: "2026-11-24" },
      rows: [{ kind, count: 1, usdCents: 100 }],
      grossInUsdCents: 100,
      cardSpendShare: 1,
      swipesPerDayMedian: 1,
      cardWallets: 1,
      monthly: [],
      ticketEurCents: { bins: [500], counts: [1], median: 100 },
    })
    expect(() => FlowsSchema.parse(rows("card-spend"))).not.toThrow()
    expect(() => FlowsSchema.parse(rows("payout"))).toThrow()
  })
})
