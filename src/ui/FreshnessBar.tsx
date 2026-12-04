import { fmtCount, fmtStamp } from "./format"
import type { Model } from "./model"
import { COLORS } from "./palette"
import type { LiveTail } from "./useLiveTail"

function BrandMark() {
  return (
    <svg width={38} height={38} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill={COLORS.white} />
      <path
        d="M4 18h6l2.5-7 4 13 3-9 1.5 3H28"
        fill="none"
        stroke={COLORS.glass}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function FreshnessBar({
  model,
  live,
}: {
  model: Model
  live: LiveTail
}) {
  const { meta } = model
  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark />
        <span className="brand-name">Bleap Pulse</span>
        <span className="brand-sub">
          Card debits on-chain, minute by minute
        </span>
      </div>
      <div className="freshness">
        <span title={`Block ${fmtCount(meta.indexedThrough.block)}`}>
          Indexed through <b>{fmtStamp(meta.indexedThrough.ts)}</b>
        </span>
        <span title={meta.coverage}>Arbitrum · ≈ 99 % of card debits</span>
        <span>
          <i className={`live-dot ${live.status === "on" ? "on" : ""}`} />
          {live.status === "on"
            ? "Live tail on"
            : live.status === "connecting"
              ? "Connecting live tail"
              : "Live tail off"}
        </span>
      </div>
    </header>
  )
}
