// Where the money goes: FLOW_DAYS days of inflow and outflow by flow kind.
import type { FlowKind } from "../core/classify"
import { dayStart } from "../core/day"
import { FLOW_DAYS, type Flows } from "../data/snapshot"
import { fmtCount, fmtDay, fmtPct, fmtUsd } from "./format"
import { COLORS } from "./palette"

type Seg = { kind: FlowKind; label: string; color: string; inferred: boolean }

const IN: Seg[] = [
  {
    kind: "card-spend",
    label: "Card spend",
    color: COLORS.trace,
    inferred: false,
  },
  {
    kind: "conversion",
    label: "EUR↔USD conversions",
    color: COLORS.steel,
    inferred: true,
  },
  {
    kind: "non-card-in",
    label: "Non-card inflow",
    color: COLORS.slate,
    inferred: true,
  },
]
const OUT: Seg[] = [
  {
    kind: "conversion-leg",
    label: "Conversion legs",
    color: COLORS.steel,
    inferred: true,
  },
  {
    kind: "credit",
    label: "Other credits to card wallets",
    color: COLORS.violet,
    inferred: true,
  },
  {
    kind: "refund",
    label: "Exact-amount refunds",
    color: COLORS.amber,
    inferred: true,
  },
  {
    kind: "sweep",
    label: "Sweeps to non-card addresses",
    color: COLORS.slate,
    inferred: true,
  },
]

function Bar({
  title,
  segs,
  flows,
}: {
  title: string
  segs: Seg[]
  flows: Flows
}) {
  const rows = segs.map((s) => ({
    ...s,
    row: flows.rows.find((r) => r.kind === s.kind) ?? { count: 0, usdCents: 0 },
  }))
  const total = rows.reduce((a, r) => a + r.row.usdCents, 0)
  return (
    <div className="flow-bar">
      <div className="flow-bar-label">
        <span>{title}</span>
        <b>{fmtUsd(total)}</b>
      </div>
      <div className="flow-segs">
        {rows.map((r) => (
          <div
            key={r.kind}
            style={{
              flexGrow: r.row.usdCents,
              flexBasis: 0,
              background: r.color,
            }}
            title={`${r.label}: ${fmtUsd(r.row.usdCents)}`}
          />
        ))}
      </div>
      <div className="flow-legend">
        {rows.map((r) => (
          <FlowRow key={r.kind} r={r} share={r.row.usdCents / total} />
        ))}
      </div>
    </div>
  )
}

function FlowRow({
  r,
  share,
}: {
  r: Seg & { row: { count: number; usdCents: number } }
  share: number
}) {
  return (
    <>
      <i style={{ background: r.color }} />
      <span>
        {r.label}
        {r.inferred && <span className="inferred">inferred</span>}
      </span>
      <span className="c">{fmtCount(r.row.count)} transfers</span>
      <span className="v">
        {fmtUsd(r.row.usdCents)} · {fmtPct(share)}
      </span>
    </>
  )
}

export default function FlowSplit({ flows }: { flows: Flows }) {
  const spend = flows.rows.find((r) => r.kind === "card-spend")?.usdCents ?? 0
  const trades = flows.rows.find((r) => r.kind === "trade")?.count ?? 0
  return (
    <div className="panel">
      <h3>Inflow and outflow of the settlement address</h3>
      <p className="panel-sub">
        {fmtDay(dayStart(flows.window.from))}
        {" – "}
        {fmtDay(dayStart(flows.window.to))}{" "}
        {`(${FLOW_DAYS} full days, UTC) · amounts in USD at the ECB reference rate of each day`}
      </p>
      <p className="headline">
        Card spend is{" "}
        <span className="num">{fmtPct(flows.cardSpendShare)}</span> of gross
        inflow: {fmtUsd(spend)} of {fmtUsd(flows.grossInUsdCents)}.
      </p>
      <Bar title="In" segs={IN} flows={flows} />
      <Bar title="Out" segs={OUT} flows={flows} />
      <p className="source">
        Card spend: debits from card wallets (Kernel smart accounts) that are
        not paired with a conversion. Conversions: a different currency goes
        back to the same wallet within 10 minutes. Refunds: the exact amount and
        token of an earlier debit goes back to that wallet.
        {trades
          ? ` Not shown: ${fmtCount(trades)} WETH transfers (trading, not card).`
          : " WETH transfers seen here are all zero-value and are ignored."}
      </p>
    </div>
  )
}
