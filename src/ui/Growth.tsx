// Monthly card debits by token (EURA → EURe crossover) and card wallets.
import type { Flows } from "../data/snapshot"
import { fmtCount, fmtMonth } from "./format"
import { COLORS } from "./palette"
import { TipBody, Tooltip, useTooltip } from "./Tooltip"

const W = 640
const H = 380
const P = { l: 52, r: 52, t: 16, b: 30 }

export default function Growth({
  flows,
  through,
}: {
  flows: Flows
  through: string
}) {
  const tip = useTooltip()
  const ms = flows.monthly
  const max = Math.max(1, ...ms.map((m) => m.cardSpend))
  const maxW = Math.max(1, ...ms.map((m) => m.cardWallets))
  const bw = (W - P.l - P.r) / ms.length
  const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b)
  const yw = (v: number) => H - P.b - (v / maxW) * (H - P.t - P.b)
  const first =
    ms.find((m) => m.eure > m.eura && m.eura > 0) ?? ms.find((m) => m.eure > 0)
  const last = ms.at(-1)
  const lastFull = ms.at(-2) // the last month is still running
  const yearBefore = ms.at(-14)
  const step = max > 50_000 ? 20_000 : 10_000
  return (
    <div className="panel">
      <h3>Card debits per month, by token</h3>
      <p className="panel-sub">
        {lastFull && yearBefore
          ? `${fmtCount(lastFull.cardSpend)} in ${fmtMonth(lastFull.month)}, ${(lastFull.cardSpend / Math.max(1, yearBefore.cardSpend)).toFixed(1)}× ${fmtMonth(yearBefore.month)}`
          : ""}
        {last ? ` · ${fmtMonth(last.month)} through ${through}` : ""}
      </p>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Monthly card debits by token, and card wallets"
        onMouseLeave={tip.hide}
      >
        {Array.from(
          { length: Math.floor(max / step) + 1 },
          (_, i) => i * step,
        ).map((v) => (
          <g key={v}>
            <line
              className="gridline"
              x1={P.l}
              x2={W - P.r}
              y1={y(v)}
              y2={y(v)}
            />
            <text x={P.l - 8} y={y(v) + 4} textAnchor="end">
              {v ? `${v / 1000}k` : 0}
            </text>
          </g>
        ))}
        {ms.map((m, i) => {
          const x = P.l + i * bw + bw * 0.15
          const w = bw * 0.7
          const parts: [number, string][] = [
            [m.usd, COLORS.usd],
            [m.eura, COLORS.eura],
            [m.eure, COLORS.eur],
          ]
          let acc = 0
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: hover tooltip only
            <g
              key={m.month}
              onMouseMove={(e) =>
                tip.show(
                  e,
                  <TipBody
                    title={fmtMonth(m.month)}
                    rows={[
                      ["Card debits", fmtCount(m.cardSpend)],
                      ["EURe", fmtCount(m.eure)],
                      ["EURA", fmtCount(m.eura)],
                      ["USDC / USDT", fmtCount(m.usd)],
                      ["Card wallets", fmtCount(m.cardWallets)],
                    ]}
                  />,
                )
              }
            >
              <rect
                x={P.l + i * bw}
                y={P.t}
                width={bw}
                height={H - P.t - P.b}
                fill="transparent"
              />
              {parts.map(([v, c]) => {
                const r = (
                  <rect
                    key={c}
                    x={x}
                    width={w}
                    y={y(acc + v)}
                    height={y(acc) - y(acc + v)}
                    fill={c}
                  />
                )
                acc += v
                return r
              })}
              {(i % 3 === 0 || i === ms.length - 1) && (
                <text x={x + w / 2} y={H - 10} textAnchor="middle">
                  {fmtMonth(m.month).replace(/ (\d\d)(\d\d)$/, " ’$2")}
                </text>
              )}
            </g>
          )
        })}
        <polyline
          points={ms
            .map((m, i) => `${P.l + (i + 0.5) * bw},${yw(m.cardWallets)}`)
            .join(" ")}
          fill="none"
          stroke={COLORS.trace}
          strokeWidth={1.5}
          strokeDasharray="1 3"
          strokeLinecap="round"
        />
        <text
          x={W - P.r + 8}
          y={yw(last?.cardWallets ?? 0) + 4}
          className="lbl"
        >
          {fmtCount(last?.cardWallets ?? 0)}
        </text>
        {first && (
          <text
            className="lbl"
            x={P.l + (ms.indexOf(first) + 0.5) * bw - 6}
            y={y(first.cardSpend) - 4}
            textAnchor="end"
          >
            EURe overtakes EURA
          </text>
        )}
      </svg>
      <div className="legend legend-flush">
        <span>
          <i className="sw-eur" />
          EURe
        </span>
        <span>
          <i className="sw-eura" />
          EURA
        </span>
        <span>
          <i className="sw-usd" />
          USDC / USDT
        </span>
        <span>⋯ card wallets paying that month (right scale)</span>
      </div>
      <Tooltip bind={tip.bind} />
    </div>
  )
}
