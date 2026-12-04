import { describe, expect, it } from "vitest"
import { PAD, TRANSFER } from "./bleap"
import { tail } from "./live"

const EURE = "0x0c06ccf38114ddfc35e07427b9424adcca9f44f8"
const USDC = "0xaf88d065e77c8cc2239327c5edb3a432268e5831"
const WETH = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"
const M = 1_795_600_000 - (1_795_600_000 % 60)
const wallet = `0x${"0".repeat(24)}${"12".repeat(20)}`
const log = (token: string, ts: number, i: number) => ({
  address: token,
  topics: [TRANSFER, wallet, PAD],
  data: `0x${"0".repeat(60)}1000`,
  blockNumber: "0x10",
  blockTimestamp: `0x${ts.toString(16)}`,
  transactionHash: `0x${"ab".repeat(32)}`,
  logIndex: `0x${i.toString(16)}`,
})
const respond =
  (body: unknown, status = 200): typeof fetch =>
  async () =>
    new Response(JSON.stringify(body), { status })

describe("tail", () => {
  it("reduces logs to per-minute EUR/USD counts", async () => {
    const r = await tail(
      1,
      2,
      respond({
        jsonrpc: "2.0",
        id: 1,
        result: [
          log(EURE, M + 5, 0),
          log(USDC, M + 50, 1),
          log(EURE, M + 70, 2),
          log(WETH, M + 71, 3), // not a stablecoin: not in the pulse
        ],
      }),
    )
    expect(r).toEqual({
      minutes: [
        { minute: M, eur: 1, usd: 1 },
        { minute: M + 60, eur: 1, usd: 0 },
      ],
      fromBlock: 1,
    })
    expect(JSON.stringify(r)).not.toMatch(/0x/)
  })

  it("reports the first block it covered when the span is capped", async () => {
    const r = await tail(
      1,
      50_000,
      respond({ jsonrpc: "2.0", id: 1, result: [] }),
    )
    expect(r.fromBlock).toBe(30_001)
  })

  it("returns an error state instead of throwing on 429", async () => {
    const r = await tail(1, 2, respond({}, 429))
    expect(r).toEqual({ minutes: [], error: "HTTP 429" })
  })

  it("returns an error state on an RPC error", async () => {
    const r = await tail(
      1,
      2,
      respond({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "x" } }),
    )
    expect(r.minutes).toEqual([])
    expect(r.error).toMatch(/rpc/)
  })
})
