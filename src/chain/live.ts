// Live tail: recent debits into the settlement address, straight from the
// keyless Tenderly gateway (CORS *), reduced in memory to per-minute counts.
// No topic, address or hash leaves this module.
import { hexToNumber, numberToHex } from "viem"
import { z } from "zod"
import { isEur, isStable, PAD, TRANSFER } from "./bleap"
import { decodeTransfer, HexSchema, RawLogSchema } from "./decode"
import { GATEWAY, post, request, unwrap } from "./rpc"

/** ≈ 80 min of Arbitrum blocks; one getLogs never asks for more. */
export const MAX_TAIL_BLOCKS = 20_000

export type LiveMinute = { minute: number; eur: number; usd: number }
type TailResult = {
  minutes: LiveMinute[]
  fromBlock?: number // first block actually covered (the span is capped)
  error?: string
}

const rpc = async (method: string, params: unknown[], fetchFn: typeof fetch) =>
  unwrap(await post(GATEWAY, request(method, params), 20_000, fetchFn))

export async function headBlock(fetchFn: typeof fetch = fetch) {
  return hexToNumber(HexSchema.parse(await rpc("eth_blockNumber", [], fetchFn)))
}

/** Per-minute stablecoin debits in [fromBlock, toBlock]; never throws. */
export async function tail(
  fromBlock: number,
  toBlock: number,
  fetchFn: typeof fetch = fetch,
): Promise<TailResult> {
  try {
    const from = Math.max(fromBlock, toBlock - MAX_TAIL_BLOCKS + 1)
    const logs = z.array(RawLogSchema).parse(
      await rpc(
        "eth_getLogs",
        [
          {
            fromBlock: numberToHex(from),
            toBlock: numberToHex(toBlock),
            topics: [TRANSFER, null, PAD],
          },
        ],
        fetchFn,
      ),
    )
    const byMinute = new Map<number, LiveMinute>()
    for (const log of logs) {
      const t = decodeTransfer(log)
      if (t?.dir !== "in" || !isStable(t.token) || !t.ts) continue
      const minute = t.ts - (t.ts % 60)
      const row = byMinute.get(minute) ?? { minute, eur: 0, usd: 0 }
      if (isEur(t.token)) row.eur++
      else row.usd++
      byMinute.set(minute, row)
    }
    const minutes = [...byMinute.values()].sort((a, b) => a.minute - b.minute)
    return { minutes, fromBlock: from }
  } catch (e) {
    return { minutes: [], error: e instanceof Error ? e.message : String(e) }
  }
}
