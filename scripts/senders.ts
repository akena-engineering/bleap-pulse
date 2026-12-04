// Classifies every counterparty in the cache (inbound senders and outbound
// recipients) by its runtime code:
// "card" = a Kernel v3 ERC-1967 proxy (61 bytes holding the implementation
// slot), "eoa" = no code, "contract" = anything else.
// Writes cache/senders.json; resumable (only unseen senders are queried).
// usage: pnpm senders
import { existsSync, readdirSync, readFileSync } from "node:fs"
import {
  CACHE_DIR,
  readDay,
  SENDERS_PATH,
  type SenderKind,
  SendersSchema,
  writeAtomic,
} from "./cache"
import { call } from "./rpc"

const ERC1967_SLOT = "360894a13ba1a3210667c828492db98dca3e2076"

function kindOf(code: string): SenderKind {
  if (code === "0x") return "eoa"
  return code.length === 124 && code.includes(ERC1967_SLOT)
    ? "card"
    : "contract"
}

const kinds: Record<string, SenderKind> = existsSync(SENDERS_PATH)
  ? SendersSchema.parse(JSON.parse(readFileSync(SENDERS_PATH, "utf8")))
  : {}

const senders = new Set<string>() // every counterparty
for (const f of readdirSync(CACHE_DIR).filter((f) =>
  /^\d{4}-.*\.json$/.test(f),
))
  for (const t of readDay(`${CACHE_DIR}/${f}`)) senders.add(t.wallet)
const todo = [...senders].filter((a) => !(a in kinds))
console.error(`${senders.size} senders, ${todo.length} to classify`)

const PARALLEL = 10
for (let i = 0; i < todo.length; i += PARALLEL) {
  await Promise.all(
    todo.slice(i, i + PARALLEL).map(async (a) => {
      kinds[a] = kindOf(String(await call("eth_getCode", [a, "latest"])))
    }),
  )
  if (i % 1000 === 0 || i + PARALLEL >= todo.length) {
    writeAtomic(SENDERS_PATH, JSON.stringify(kinds))
    console.error(`${Math.min(i + PARALLEL, todo.length)}/${todo.length}`)
  }
}
const n = { card: 0, eoa: 0, contract: 0 }
for (const k of Object.values(kinds)) n[k]++
console.error(JSON.stringify(n))
