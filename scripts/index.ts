// Indexes every ERC-20 Transfer into and out of Bleap's settlement address on
// Arbitrum into cache/arbitrum/<day>.json.
// usage: pnpm index --from 2024-10-24 [--to 2025-06-30]
// --to is inclusive (whole UTC day); default is the chain head. Ranges are
// day-aligned, so parallel runs on disjoint ranges never share a day file;
// each run records its progress in its own state.<from>.json.
// The cache holds wallet addresses and tx ids, so cache/ is gitignored.
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { PAD, TRANSFER } from "../src/chain/bleap"
import { decodeTransfer, type Transfer } from "../src/chain/decode"
import { DAY, dayOf, dayStart } from "../src/core/day"
import {
  CACHE_DIR,
  IndexStateSchema,
  mergeTransfers,
  readDay,
  writeAtomic,
} from "./cache"
import { blockAt, blockTimestamps, getLogs, headBlock } from "./rpc"

const { values } = parseArgs({
  options: { from: { type: "string" }, to: { type: "string" } },
})
if (!values.from) throw new Error("usage: --from YYYY-MM-DD [--to YYYY-MM-DD]")
mkdirSync(CACHE_DIR, { recursive: true })

const head = await headBlock()
const [fromBlock, toBlock] = await Promise.all([
  blockAt(dayStart(values.from), head),
  values.to
    ? blockAt(dayStart(values.to) + DAY, head).then((b) => b - 1)
    : head,
])
console.error(`arbitrum: blocks ${fromBlock}..${toBlock}`)
const statePath = `${CACHE_DIR}/state.${values.from}.json`

// 1M-block chunks keep memory flat and record progress in the state file;
// after a crash, re-run the range (merges are idempotent by tx:logIndex).
const CHUNK = 1_000_000
const t0 = Date.now()
for (let b = fromBlock; b <= toBlock; b += CHUNK) {
  const e = Math.min(b + CHUNK - 1, toBlock)
  const t1 = Date.now()
  const [inbound, outbound] = await Promise.all([
    getLogs(b, e, [TRANSFER, null, PAD]),
    getLogs(b, e, [TRANSFER, PAD]),
  ])
  const ms = Date.now() - t1
  const logs = [...inbound, ...outbound]

  // Tenderly logs carry blockTimestamp; the arb1 fallback does not.
  const missing = [
    ...new Set(
      logs
        .filter((l) => !Number(l.blockTimestamp ?? 0))
        .map((l) => Number(l.blockNumber)),
    ),
  ]
  const ts = await blockTimestamps(missing)

  const byDay = new Map<string, Transfer[]>()
  for (const log of logs) {
    const t = decodeTransfer(log, ts.get(Number(log.blockNumber)) ?? 0)
    if (!t) continue
    const d = dayOf(t.ts)
    const list = byDay.get(d) ?? []
    list.push(t)
    byDay.set(d, list)
  }
  for (const [d, add] of byDay) {
    const p = `${CACHE_DIR}/${d}.json`
    writeAtomic(
      p,
      JSON.stringify({ transfers: mergeTransfers(readDay(p), add) }),
    )
  }
  recordRange(b, e, (await blockTimestamps([e])).get(e) as number)
  console.error(
    `arbitrum: ${b}..${e} ${logs.length} logs, ${missing.length} ts fetched, ${ms} ms getLogs`,
  )
}
console.error(`done in ${Math.round((Date.now() - t0) / 1000)} s`)

function recordRange(from: number, to: number, toTs: number) {
  const state = existsSync(statePath)
    ? IndexStateSchema.parse(JSON.parse(readFileSync(statePath, "utf8")))
    : { ranges: [] }
  state.ranges.push({ from, to, toTs })
  // merge overlapping/adjacent ranges
  state.ranges.sort((a, b) => a.from - b.from)
  const merged: typeof state.ranges = []
  for (const r of state.ranges) {
    const last = merged.at(-1)
    if (last && r.from <= last.to + 1) {
      if (r.to > last.to) Object.assign(last, { to: r.to, toTs: r.toTs })
    } else merged.push({ ...r })
  }
  writeAtomic(statePath, JSON.stringify({ ranges: merged }, null, 2))
}
