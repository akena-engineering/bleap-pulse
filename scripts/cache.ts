// zod schemas and helpers for the local, gitignored indexer cache
// (cache/arbitrum/<day>.json, cache/senders.json). It holds wallet addresses
// and tx ids, so it never leaves this machine.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { z } from "zod"
import type { Transfer } from "../src/chain/decode"

const hex = z.string().regex(/^0x[0-9a-f]*$/)

export const TransferSchema = z.object({
  id: z.string(), // `${tx}:${logIndex}`
  dir: z.enum(["in", "out"]),
  ts: z.number().int(),
  block: z.number().int(),
  token: hex,
  wallet: hex,
  value: z.string().regex(/^\d+$/),
})

export const CacheDaySchema = z.object({
  transfers: z.array(TransferSchema),
})
export type CacheDay = { transfers: Transfer[] }

export const IndexStateSchema = z.object({
  ranges: z.array(
    z.object({ from: z.number(), to: z.number(), toTs: z.number() }),
  ),
})

export const SenderKind = z.enum(["card", "eoa", "contract"])
export type SenderKind = z.infer<typeof SenderKind>
export const SendersSchema = z.record(hex, SenderKind)

export const CACHE_DIR = "cache/arbitrum"
export const SENDERS_PATH = "cache/senders.json"

/** Merges `add` into `existing` by id (re-runs are idempotent), sorted. */
export function mergeTransfers(
  existing: Transfer[],
  add: Transfer[],
): Transfer[] {
  const byId = new Map(existing.map((t) => [t.id, t]))
  for (const t of add) byId.set(t.id, t)
  return [...byId.values()].sort(
    (a, b) => a.ts - b.ts || a.block - b.block || (a.id < b.id ? -1 : 1),
  )
}

export function readDay(path: string): Transfer[] {
  if (!existsSync(path)) return []
  return CacheDaySchema.parse(JSON.parse(readFileSync(path, "utf8")))
    .transfers as Transfer[]
}

/** Write-then-rename so a crash never leaves a half-written file. */
export function writeAtomic(path: string, data: string) {
  writeFileSync(`${path}.tmp`, data)
  renameSync(`${path}.tmp`, path)
}

type Range = { from: number; to: number; toTs: number }

/** Joins the state files of parallel runs; overlap is fine, a gap throws. */
export function coverage(ranges: Range[]): { block: number; ts: number } {
  const sorted = [...ranges].sort((a, b) => a.from - b.from)
  const first = sorted[0]
  if (!first) throw new Error("no index state; run pnpm index first")
  let end = first
  for (const r of sorted.slice(1)) {
    if (r.from > end.to + 1)
      throw new Error(`index gap: blocks ${end.to + 1}..${r.from - 1}`)
    if (r.to > end.to) end = r
  }
  return { block: end.to, ts: end.toTs }
}
