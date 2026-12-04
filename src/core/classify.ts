// Classifies every settlement transfer into a flow kind (all inferred from
// amounts, currencies, timing and the counterparty's code; nothing is
// labelled on-chain). Runs over the full history so a refund can match a
// swipe from months earlier.
import type { Hex } from "viem"
import { TOKENS } from "../chain/bleap"
import type { Transfer } from "../chain/decode"
import { BOUNCE_MAX_SEC, CONVERSION_WINDOW_SEC } from "./thresholds"

export type FlowKind =
  | "card-spend"
  | "conversion"
  | "non-card-in"
  | "trade"
  | "conversion-leg"
  | "refund"
  | "credit"
  | "sweep"

export type WalletKind = "card" | "eoa" | "contract"

export type Classified = Transfer & {
  kind: FlowKind
  lagSec?: number // refund only
  bounce?: boolean // refund with lagSec ≤ BOUNCE_MAX_SEC
}

type Row = Transfer & Partial<Pick<Classified, "kind" | "lagSec" | "bounce">>

const ccyOf = (t: Transfer) => TOKENS[t.token]?.ccy
/** Conversions look back at most this many entries of the same wallet. */
const CONVERSION_LOOKBACK = 5

/**
 * Rules, per wallet in (ts, id) order:
 * 1. in from a non-card wallet → non-card-in; in of WETH → trade;
 *    out to a non-card wallet → sweep.
 * 2. out with an unclassified in of another currency ≤ 5 entries and
 *    ≤ CONVERSION_WINDOW_SEC before → conversion / conversion-leg.
 * 3. other in → card-spend.
 * 4. other out with the same token and raw value as an earlier unmatched
 *    card-spend → refund of the latest such swipe; else credit.
 * Returns rows in input order.
 */
export function classify(
  transfers: Transfer[],
  kinds: Readonly<Record<string, WalletKind>>,
): Classified[] {
  const rows: Row[] = transfers.map((t) => ({ ...t }))
  const byWallet = new Map<Hex, Row[]>()
  for (const r of rows) {
    const list = byWallet.get(r.wallet) ?? []
    list.push(r)
    byWallet.set(r.wallet, list)
  }

  for (const [wallet, es] of byWallet) {
    es.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const card = kinds[wallet] === "card"
    for (const r of es) {
      if (r.dir === "in" && ccyOf(r) === "ETH") r.kind = "trade"
      else if (!card) r.kind = r.dir === "in" ? "non-card-in" : "sweep"
    }
    if (!card) continue

    es.forEach((r, i) => {
      if (r.dir !== "out" || r.kind) return
      for (let j = i - 1; j >= Math.max(0, i - CONVERSION_LOOKBACK); j--) {
        const p = es[j] as Row
        if (r.ts - p.ts > CONVERSION_WINDOW_SEC) break
        if (p.dir === "in" && !p.kind && ccyOf(p) !== ccyOf(r)) {
          p.kind = "conversion"
          r.kind = "conversion-leg"
          break
        }
      }
    })

    const open = new Map<string, number[]>() // token:value → swipe ts stack
    for (const r of es) {
      if (r.kind) continue
      const key = `${r.token}:${r.value}`
      if (r.dir === "in") {
        r.kind = "card-spend"
        const stack = open.get(key) ?? []
        stack.push(r.ts)
        open.set(key, stack)
        continue
      }
      const swipeTs = open.get(key)?.pop()
      if (swipeTs === undefined) {
        r.kind = "credit"
        continue
      }
      r.kind = "refund"
      r.lagSec = r.ts - swipeTs
      r.bounce = r.lagSec <= BOUNCE_MAX_SEC
    }
  }
  return rows as Classified[]
}
