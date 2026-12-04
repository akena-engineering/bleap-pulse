// Bounce and refund clocks: monthly bounce rate, bounce lag, refund lag.
import { DAY, dayStart } from "../core/day"
import type { Clocks as ClocksData, Meta } from "../data/snapshot"
import {
  fmtCount,
  fmtDay,
  fmtDuration,
  fmtMonth,
  fmtPct,
  fmtSpan,
} from "./format"
import { COLORS } from "./palette"
import { TipBody, Tooltip, useTooltip } from "./Tooltip"

const W = 460
const H = 230
const P = { l: 44, r: 16, t: 26, b: 30 }

type Thresholds = Meta["thresholds"]

function BounceRate({
  clocks,
  maxMin,
}: {
  clocks: ClocksData
  maxMin: number
}) {
  const tip = useTooltip()
  // The last 13 months: this month and the same month a year ago.
  const ms = clocks.bounceMonthly.slice(-13)
  const rates = ms.map((m) => m.bounces / m.swipes)
  const max = Math.ceil(Math.max(...rates) * 100 + 0.5) / 100
  const x = (i: number) =>
    P.l + (i / Math.max(1, ms.length - 1)) * (W - P.l - P.r)
  const y = (r: number) => H - P.b - (r / max) * (H - P.t - P.b)
  const peak = rates.indexOf(Math.max(...rates))
  const last = ms.length - 1
  const pm = ms[peak]
  const lm = ms[last]
  return (
    <div className="panel">
      <h3>
        Bounced debits<span className="inferred">inferred</span>
      </h3>
      <p className="panel-sub">
        {`Share of card debits whose exact amount came back within ${maxMin} minutes, by month, last 13 months`}
      </p>
      <div className="big-stat">
        {pm && fmtPct(rates[peak] ?? 0, 2)} →{" "}
        {lm && fmtPct(rates[last] ?? 0, 2)}
        <small>
          {pm && fmtMonth(pm.month)} → {lm && fmtMonth(lm.month)}
          {" (so far)"}
        </small>
      </div>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Monthly bounce rate"
        onMouseLeave={tip.hide}
      >
        {[0, 0.01, 0.02, 0.03]
          .filter((v) => v <= max)
          .map((v) => (
            <g key={v}>
              <line
                className="gridline"
                x1={P.l}
                x2={W - P.r}
                y1={y(v)}
                y2={y(v)}
              />
              <text x={P.l - 8} y={y(v) + 4} textAnchor="end">
                {v * 100} %
              </text>
            </g>
          ))}
        <polyline
          points={rates.map((r, i) => `${x(i)},${y(r)}`).join(" ")}
          fill="none"
          stroke={COLORS.amber}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {ms.map((m, i) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: hover tooltip only
          <g
            key={m.month}
            onMouseMove={(e) =>
              tip.show(
                e,
                <TipBody
                  title={fmtMonth(m.month)}
                  rows={[
                    ["Card debits", fmtCount(m.swipes)],
                    ["Bounced (inferred)", fmtCount(m.bounces)],
                    ["Rate", fmtPct(m.bounces / m.swipes, 2)],
                  ]}
                />,
              )
            }
          >
            <rect
              x={x(i) - 8}
              y={P.t}
              width={16}
              height={H - P.t - P.b}
              fill="transparent"
            />
            <circle
              cx={x(i)}
              cy={y(rates[i] ?? 0)}
              r={i === peak || i === last ? 4 : 2.2}
              fill={COLORS.amber}
            />
            {(i % 3 === 0 || i === last) && (
              <text x={x(i)} y={H - 10} textAnchor="middle">
                {fmtMonth(m.month).replace(/ (\d\d)(\d\d)$/, " ’$2")}
              </text>
            )}
          </g>
        ))}
        {pm && (
          <text
            className="lbl-amber"
            x={x(peak)}
            y={y(rates[peak] ?? 0) - 10}
            textAnchor="middle"
          >
            {fmtPct(rates[peak] ?? 0, 2)}
          </text>
        )}
      </svg>
      <Tooltip bind={tip.bind} />
    </div>
  )
}

/** One label per bin: "≤" each upper bound, then the open-ended last bin. */
const binLabels = (bins: number[], last: string) => [
  ...bins.map((b) => `≤${fmtSpan(b)}`),
  last,
]

function Histogram({
  counts,
  labels,
  highlightFrom,
  color,
}: {
  counts: number[]
  labels: string[]
  highlightFrom?: number
  color: string
}) {
  const max = Math.max(1, ...counts)
  const bw = (W - P.l - P.r) / counts.length
  const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b)
  return (
    <svg
      className="chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Lag histogram"
    >
      {counts.map((c, i) => {
        const hot = highlightFrom !== undefined && i >= highlightFrom
        return (
          <g key={labels[i]}>
            <rect
              x={P.l + i * bw + bw * 0.12}
              width={bw * 0.76}
              y={y(c)}
              height={H - P.b - y(c)}
              rx={3}
              fill={hot ? COLORS.amber : color}
            />
            <text
              x={P.l + (i + 0.5) * bw}
              y={y(c) - 6}
              textAnchor="middle"
              className={hot ? "lbl-amber" : "lbl"}
            >
              {fmtCount(c)}
            </text>
            <text x={P.l + (i + 0.5) * bw} y={H - 10} textAnchor="middle">
              {labels[i]}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export default function Clocks({
  clocks,
  window,
  thresholds: t,
}: {
  clocks: ClocksData
  window: { from: string; to: string }
  thresholds: Thresholds
}) {
  const r = clocks.refundLag30d
  const spikes = clocks.bounceSpikeDays
  // Bounces end at the bounce rule's limit; refunds run open-ended.
  const maxMin = (t.BOUNCE_MAX_SEC ?? 0) / 60
  return (
    <div className="three">
      <BounceRate clocks={clocks} maxMin={maxMin} />
      <div className="panel">
        <h3>
          How fast a debit bounces<span className="inferred">inferred</span>
        </h3>
        <p className="panel-sub">
          Time from debit to the exact amount coming back, all history
        </p>
        <div className="big-stat">
          {fmtDuration(clocks.bounceLagSec.median)}
          <small>median</small>
        </div>
        <Histogram
          counts={clocks.bounceLagSec.counts}
          labels={binLabels(clocks.bounceLagSec.bins, `≤${maxMin} min`)}
          color={COLORS.steel}
        />
        <p className="source">
          {`Bounce-spike rule (a day above ${t.BOUNCE_SPIKE_RATIO}× its trailing ${t.BOUNCE_SPIKE_LOOKBACK_DAYS}-day median, ≥ ${t.BOUNCE_SPIKE_MIN} bounces):`}{" "}
          {spikes.length
            ? `${spikes.length} days flagged in all history (${spikes.map((d) => fmtDay(dayStart(d))).join(", ")})`
            : "no day flagged"}
          .
        </p>
      </div>
      <div className="panel">
        <h3>
          How long refunds take<span className="inferred">inferred</span>
        </h3>
        <p className="panel-sub">
          Exact-amount refunds paid {fmtDay(dayStart(window.from))} –{" "}
          {fmtDay(dayStart(window.to))}, by time since the original debit
        </p>
        <div className="big-stat">
          {fmtCount(r.over30d)}
          <small>took over 30 days · median {fmtDuration(r.median)}</small>
        </div>
        <Histogram
          counts={r.counts}
          labels={binLabels(r.bins, `>${fmtSpan(r.bins.at(-1) ?? 0)}`)}
          highlightFrom={r.bins.findIndex((b) => b > 30 * DAY)}
          color={COLORS.violet}
        />
      </div>
    </div>
  )
}
