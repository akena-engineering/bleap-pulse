import type { Hex } from "viem"
import { describe, expect, it } from "vitest"
import type { Transfer } from "../chain/decode"
import { type Classified, classify } from "./classify"

const EURE: Hex = "0x0c06ccf38114ddfc35e07427b9424adcca9f44f8"
const USDC: Hex = "0xaf88d065e77c8cc2239327c5edb3a432268e5831"
const WETH: Hex = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"
const W1: Hex = `0x${"0".repeat(39)}1`
const W2: Hex = `0x${"0".repeat(39)}2`
const EOA: Hex = `0x${"0".repeat(39)}e`
const SINK: Hex = `0x${"0".repeat(39)}f`
const kinds = { [W1]: "card", [W2]: "card", [EOA]: "eoa" } as const

const T0 = 1_780_000_000
const eur = (n: number) => (BigInt(Math.round(n * 100)) * 10n ** 16n).toString()
const usd = (n: number) => (BigInt(Math.round(n * 100)) * 10n ** 4n).toString()
let seq = 0
const tx = (
  dir: "in" | "out",
  ts: number,
  token: Hex,
  value: string,
  wallet: Hex = W1,
): Transfer => ({
  id: `0x${(seq++).toString(16)}:0`,
  dir,
  ts,
  block: ts,
  token,
  wallet,
  value,
})
const kindsOf = (c: Classified[]) => c.map((x) => x.kind)

describe("classify", () => {
  it("pairs a conversion and never counts it as spend or refund", () => {
    const c = classify(
      [tx("in", T0, EURE, eur(10)), tx("out", T0 + 30, USDC, usd(11.06))],
      kinds,
    )
    expect(kindsOf(c)).toEqual(["conversion", "conversion-leg"])
  })

  it("marks an exact return within 60 min as a bounce", () => {
    const c = classify(
      [tx("in", T0, EURE, eur(10)), tx("out", T0 + 113, EURE, eur(10))],
      kinds,
    )
    expect(c[1]).toMatchObject({ kind: "refund", lagSec: 113, bounce: true })
  })

  it("marks a return after 6 h as a refund, not a bounce", () => {
    const c = classify(
      [tx("in", T0, EURE, eur(10)), tx("out", T0 + 6 * 3600, EURE, eur(10))],
      kinds,
    )
    expect(c[1]).toMatchObject({ kind: "refund", bounce: false })
  })

  it("matches the latest unmatched swipe, once each", () => {
    const c = classify(
      [
        tx("in", T0, EURE, eur(10)),
        tx("in", T0 + 60, EURE, eur(10)),
        tx("out", T0 + 90, EURE, eur(10)),
        tx("out", T0 + 200, EURE, eur(10)),
        tx("out", T0 + 300, EURE, eur(10)),
      ],
      kinds,
    )
    expect(c.slice(2).map((x) => [x.kind, x.lagSec])).toEqual([
      ["refund", 30],
      ["refund", 200],
      ["credit", undefined],
    ])
  })

  it("matches a refund to a swipe 40 days earlier", () => {
    const c = classify(
      [
        tx("in", T0, EURE, eur(42.5)),
        tx("out", T0 + 40 * 86_400, EURE, eur(42.5)),
      ],
      kinds,
    )
    expect(c[1]).toMatchObject({ kind: "refund", lagSec: 40 * 86_400 })
  })

  it("classifies credits, sweeps, non-card inflow and trades", () => {
    const c = classify(
      [
        tx("out", T0, USDC, usd(20_000), W2),
        tx("out", T0 + 1, USDC, usd(500), SINK),
        tx("in", T0 + 2, USDC, usd(9_000), EOA),
        tx("in", T0 + 3, WETH, "1000", W1),
      ],
      kinds,
    )
    expect(kindsOf(c)).toEqual(["credit", "sweep", "non-card-in", "trade"])
  })

  it("keeps the input order and accepts unsorted input", () => {
    const a = tx("out", T0 + 113, EURE, eur(10))
    const b = tx("in", T0, EURE, eur(10))
    const c = classify([a, b], kinds)
    expect(c.map((x) => x.id)).toEqual([a.id, b.id])
    expect(kindsOf(c)).toEqual(["refund", "card-spend"])
  })
})
