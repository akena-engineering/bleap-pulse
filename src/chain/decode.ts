// ERC-20 Transfer logs into or out of the settlement address → Transfer rows.
import { type Hex, hexToNumber, isHex } from "viem"
import { z } from "zod"
import { PAD, TRANSFER, tokenOf } from "./bleap"

export const HexSchema = z.custom<Hex>((v) => isHex(v), "expected 0x hex")

export const RawLogSchema = z.object({
  address: z.string(),
  topics: z.array(z.string()),
  data: z.string(),
  blockNumber: HexSchema,
  transactionHash: z.string().optional(),
  logIndex: HexSchema.optional(),
  blockTimestamp: HexSchema.optional(),
})
export type RawLog = z.infer<typeof RawLogSchema>

export type Transfer = {
  id: string // `${tx}:${logIndex}`, local cache only
  dir: "in" | "out"
  ts: number
  block: number
  token: Hex
  wallet: Hex // the counterparty
  value: string // raw integer
}

const addr = (topic: string) => `0x${topic.slice(26).toLowerCase()}` as Hex

/**
 * Null for unknown tokens, zero values, self-transfers and 4-topic
 * (ERC-721) logs. `ts` falls back to `tsFallback` when the endpoint does not
 * return blockTimestamp.
 */
export function decodeTransfer(log: RawLog, tsFallback = 0): Transfer | null {
  const [t0, from, to] = log.topics
  if (log.topics.length !== 3 || t0 !== TRANSFER || !from || !to) return null
  if (!tokenOf(log.address)) return null
  const pad = PAD.toLowerCase()
  const isIn = to.toLowerCase() === pad
  const isOut = from.toLowerCase() === pad
  if (isIn === isOut) return null // self-transfer or unrelated
  const value = BigInt(log.data === "0x" ? 0 : log.data)
  if (value === 0n) return null
  return {
    id: `${log.transactionHash ?? ""}:${log.logIndex ? hexToNumber(log.logIndex) : 0}`,
    dir: isIn ? "in" : "out",
    ts: (log.blockTimestamp && hexToNumber(log.blockTimestamp)) || tsFallback,
    block: hexToNumber(log.blockNumber),
    token: log.address.toLowerCase() as Hex,
    wallet: addr(isIn ? from : to),
    value: value.toString(),
  }
}
