import { describe, expect, it } from "vitest"
import type { Transfer } from "../src/chain/decode"
import { coverage, mergeTransfers } from "./cache"

const t = (id: string, ts: number): Transfer => ({
  id,
  dir: "in",
  ts,
  block: ts,
  token: "0x01",
  wallet: "0x02",
  value: "1",
})

describe("mergeTransfers", () => {
  it("is idempotent by tx:logIndex and keeps order", () => {
    const a = [t("a:0", 10), t("b:1", 20)]
    const once = mergeTransfers([], a)
    const twice = mergeTransfers(once, [t("b:1", 20), t("c:0", 5)])
    expect(twice.map((x) => x.id)).toEqual(["c:0", "a:0", "b:1"])
    expect(mergeTransfers(twice, twice)).toEqual(twice)
  })
})

describe("coverage", () => {
  it("accepts overlapping ranges and takes the furthest end", () => {
    expect(
      coverage([
        { from: 1, to: 100, toTs: 10 },
        { from: 50, to: 80, toTs: 8 },
        { from: 101, to: 200, toTs: 20 },
      ]),
    ).toEqual({ block: 200, ts: 20 })
  })

  it("throws on a gap", () => {
    expect(() =>
      coverage([
        { from: 1, to: 100, toTs: 10 },
        { from: 102, to: 200, toTs: 20 },
      ]),
    ).toThrow(/gap/)
  })
})
