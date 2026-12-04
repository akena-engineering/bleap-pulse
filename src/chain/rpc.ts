// One JSON-RPC request and its unwrapping, shared by the live tail (browser)
// and the indexer scripts. Retries and backoff stay with each caller.
import { z } from "zod"

/** Keyless Tenderly gateway for Arbitrum (CORS *). */
export const GATEWAY = "https://arbitrum.gateway.tenderly.co"

const RpcResponse = z.union([
  z.object({
    error: z.object({ code: z.number(), message: z.string().optional() }),
  }),
  z.object({ result: z.unknown() }),
])

export class RpcError extends Error {
  constructor(
    readonly code: number,
    detail: string,
  ) {
    super(`rpc ${code} ${detail}`)
  }
}

/** POSTs a JSON-RPC body (one call or a batch); throws on a non-2xx status. */
export async function post(
  url: string,
  body: unknown,
  timeoutMs: number,
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

/** The result of one response; RpcError on an error, Error on no result. */
export function unwrap(response: unknown): unknown {
  const r = RpcResponse.parse(response)
  if ("error" in r) throw new RpcError(r.error.code, r.error.message ?? "")
  if (r.result === undefined || r.result === null)
    throw new Error("empty result")
  return r.result
}

export const request = (method: string, params: unknown[]) => ({
  jsonrpc: "2.0",
  id: 1,
  method,
  params,
})
