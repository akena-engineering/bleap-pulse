import { describe, expect, it } from "vitest"
import { PAD } from "./bleap"
import { decodeTransfer, type RawLog } from "./decode"
import fixtures from "./fixtures/logs.json"

// Fixtures are real Tenderly logs with wallets and tx hashes replaced by
// dummies; "<settlement>" stands for the settlement topic.
const log = (name: keyof typeof fixtures, patch: Partial<RawLog> = {}) => {
  const f = fixtures[name]
  return {
    ...f,
    topics: f.topics.map((t) => (t === "<settlement>" ? PAD : t)),
    ...patch,
  } as RawLog
}
const dummy = (n: string) => `0x${"0".repeat(38)}${n}`

describe("decodeTransfer", () => {
  it("decodes an inbound EURe debit", () => {
    const t = decodeTransfer(log("eure"))
    expect(t).toEqual({
      id: `0x${"aa".repeat(31)}01:2`,
      dir: "in",
      ts: Number(fixtures.eure.blockTimestamp),
      block: Number(fixtures.eure.blockNumber),
      token: "0x0c06ccf38114ddfc35e07427b9424adcca9f44f8",
      wallet: dummy("01"),
      value: BigInt(fixtures.eure.data).toString(),
    })
  })

  it("decodes an outbound USDC transfer with the recipient as wallet", () => {
    const t = decodeTransfer(log("usdc"))
    expect(t?.dir).toBe("out")
    expect(t?.wallet).toBe(dummy("02"))
    expect(t?.value).toBe(BigInt(fixtures.usdc.data).toString())
  })

  it("decodes WETH and drops unknown tokens", () => {
    const weth = log("weth", { data: `0x${"0".repeat(63)}5` })
    expect(decodeTransfer(weth)?.value).toBe("5")
    expect(decodeTransfer(log("eure", { address: dummy("99") }))).toBeNull()
  })

  it("drops 4-topic, zero-value and self transfers", () => {
    const e = log("eure")
    expect(
      decodeTransfer({ ...e, topics: [...e.topics, `0x${"0".repeat(64)}`] }),
    ).toBeNull()
    expect(decodeTransfer(log("weth"))).toBeNull() // zero value
    expect(
      decodeTransfer({ ...e, topics: [e.topics[0] ?? "", PAD, PAD] }),
    ).toBeNull()
  })
})
