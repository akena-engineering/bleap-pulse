// Read-only JSON-RPC over free public Arbitrum endpoints: rotation, backoff
// and adaptive getLogs ranges. Used by the scripts only (never the browser).
import { numberToHex } from "viem"
import type { RawLog } from "../src/chain/decode"
import { GATEWAY, post, RpcError, request, unwrap } from "../src/chain/rpc"

type Endpoint = {
  url: string
  maxRange: number // largest topic-only getLogs span the endpoint accepts
  batch: boolean // accepts JSON-RPC batches without 429
}

// Measured 2026-11-25. Tenderly takes 1M-block topic-only getLogs and its
// logs carry blockTimestamp; arb1 takes 30k without an address filter and
// returns no timestamps (index.ts fetches those blocks).
const ENDPOINTS: Endpoint[] = [
  { url: GATEWAY, maxRange: 1_000_000, batch: false },
  { url: "https://arb1.arbitrum.io/rpc", maxRange: 30_000, batch: true },
]

class RangeError_ extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const TRIES = 8
const TIMEOUT_MS = 90_000
const RANGE_HINTS = ["range", "spans", "too many", "exceed", "limit"]

/** unwrap, with getLogs range errors told apart so the span can shrink. */
function unwrapRange(r: unknown): unknown {
  try {
    return unwrap(r)
  } catch (e) {
    // -32005 is a rate limit on most providers; only range errors shrink.
    if (
      e instanceof RpcError &&
      e.code !== -32005 &&
      RANGE_HINTS.some((h) => e.message.includes(h))
    )
      throw new RangeError_(e.message)
    throw e
  }
}

const send = async (url: string, method: string, params: unknown[]) =>
  unwrapRange(await post(url, request(method, params), TIMEOUT_MS))

/** Retries with exponential backoff, rotating endpoints between attempts. */
async function withRetry<T>(
  fn: (ep: Endpoint) => Promise<T>,
  eps: Endpoint[] = ENDPOINTS,
): Promise<T> {
  let last: unknown
  for (let i = 0; i < TRIES; i++) {
    const ep = eps[i % eps.length] as Endpoint
    try {
      return await fn(ep)
    } catch (e) {
      if (e instanceof RangeError_) throw e
      last = e
      console.error(
        `retry ${i} ${new URL(ep.url).host}: ${String(e).slice(0, 140)}`,
      )
      await sleep(Math.min(30_000, 1000 * 2 ** i))
    }
  }
  throw new Error(`arbitrum: rpc failed: ${String(last)}`)
}

export async function call(method: string, params: unknown[]) {
  return withRetry((ep) => send(ep.url, method, params))
}

export async function headBlock(): Promise<number> {
  return Number(await call("eth_blockNumber", []))
}

/**
 * Logs matching `topics` (no address filter) over [from, to]. Starts at the
 * primary endpoint's max range and halves on range errors; never skips a
 * block.
 */
export async function getLogs(
  from: number,
  to: number,
  topics: (string | null)[],
): Promise<RawLog[]> {
  const out: RawLog[] = []
  let span = (ENDPOINTS[0] as Endpoint).maxRange
  let b = from
  while (b <= to) {
    const e = Math.min(b + span - 1, to)
    try {
      const part = await withRetry(async (ep) => {
        if (e - b + 1 > ep.maxRange) throw new RangeError_("span over limit")
        return (await send(ep.url, "eth_getLogs", [
          { fromBlock: numberToHex(b), toBlock: numberToHex(e), topics },
        ])) as RawLog[]
      })
      // loops, not push(...part): spreading 100k logs overflows the stack
      for (const log of part) out.push(log)
      b = e + 1
    } catch (err) {
      if (!(err instanceof RangeError_) || span <= 1) throw err
      span = Math.max(1, Math.floor(span / 2))
      console.error(`shrink span ${span}: ${err.message.slice(0, 100)}`)
    }
  }
  return out
}

/** Exact timestamps for blocks, JSON-RPC-batched where the endpoint allows. */
export async function blockTimestamps(
  blocks: number[],
  onProgress?: (done: number) => void,
): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  const BATCH = 20
  // Tenderly answers parallel single calls with 429 on Arbitrum;
  // batch-capable endpoints go first for bulk timestamp fetches.
  const batchFirst = [...ENDPOINTS].sort(
    (a, b) => Number(b.batch) - Number(a.batch),
  )
  for (let i = 0; i < blocks.length; i += BATCH) {
    const slice = blocks.slice(i, i + BATCH)
    const ts = await withRetry(async (ep) => {
      if (!ep.batch)
        return Promise.all(
          slice.map(async (b) => {
            const r = (await send(ep.url, "eth_getBlockByNumber", [
              numberToHex(b),
              false,
            ])) as { timestamp: string }
            return Number(r.timestamp)
          }),
        )
      const r = (await post(
        ep.url,
        slice.map((b, id) => ({
          ...request("eth_getBlockByNumber", [numberToHex(b), false]),
          id,
        })),
        TIMEOUT_MS,
      )) as { id: number }[]
      if (!Array.isArray(r))
        throw new Error(`batch: ${JSON.stringify(r).slice(0, 100)}`)
      return [...r]
        .sort((a, b) => a.id - b.id)
        .map((x) => Number((unwrapRange(x) as { timestamp: string }).timestamp))
    }, batchFirst)
    slice.forEach((b, k) => {
      out.set(b, ts[k] as number)
    })
    onProgress?.(Math.min(i + BATCH, blocks.length))
  }
  return out
}

/** First block with timestamp >= ts (binary search). */
export async function blockAt(ts: number, head: number): Promise<number> {
  const tsOf = async (b: number) =>
    (await blockTimestamps([b])).get(b) as number
  let lo = 1
  let hi = head
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if ((await tsOf(mid)) < ts) lo = mid + 1
    else hi = mid
  }
  return lo
}
