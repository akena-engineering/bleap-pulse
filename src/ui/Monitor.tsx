// The hero: the ECG trace with the monitor readout and the window picker.
import { useMemo } from "react"
import { band, hourFloor } from "../core/band"
import { dayStart, HOUR } from "../core/day"
import { isMultiDay, worstDay } from "../core/episodes"
import { type EpisodeRow, FLOW_DAYS } from "../data/snapshot"
import Ecg from "./Ecg"
import {
  fmtCount,
  fmtDuration,
  fmtEurCents,
  fmtHM,
  fmtLongDay,
  fmtWeekday,
  fmtWeekdayName,
} from "./format"
import {
  ecgPoints,
  liveTrace,
  type Model,
  type RuleState,
  readout,
  type TracePoint,
} from "./model"
import { LIVE_SPAN, type LiveTail } from "./useLiveTail"

const STATE: Record<RuleState, [string, string]> = {
  "in-band": ["In band", "ok"],
  "above-band": ["Above band", "ok"],
  "below-band": ["Below band", "warn"],
  flatline: ["Flatline", "warn"],
  clear: ["No flatline", "ok"],
  "no-data": ["No data", "none"],
}

function Pill({ s }: { s: RuleState }) {
  const [label, cls] = STATE[s]
  return <span className={`pill ${cls}`}>{label}</span>
}

type Props = {
  model: Model
  live: LiveTail
  selected: string
  onSelect: (id: string) => void
}

export default function Monitor({ model, live, selected, onSelect }: Props) {
  const win = model.windows.find((w) => w.id === selected)
  // An unknown ?window id falls back to the live trace, never a blank monitor.
  const isLive = selected === "live" || !win
  const liveOn = live.status === "on"
  const end = liveOn ? live.coveredTo : model.meta.indexedThrough.ts
  const episode = model.episodes.find((e) => e.id === selected) ?? null

  // Two memos, so a live poll never recomputes or redraws a chosen window.
  const winPoints: TracePoint[] = useMemo(
    () =>
      win
        ? ecgPoints(win, model.series).map((p) => ({ ...p, known: true }))
        : [],
    [win, model.series],
  )
  const livePoints = useMemo(
    () => (isLive ? liveTrace(model, live, end, LIVE_SPAN) : null),
    [isLive, model, live, end],
  )
  const points = livePoints ?? winPoints

  const reference = model.windows.find((w) => w.kind === "reference")

  return (
    <section className="monitor" id="monitor" aria-label="Card debit pulse">
      <div className="trace-pane">
        <div className="trace-head">
          <div className="trace-title">
            {isLive
              ? "Card debits on-chain, last 6 hours"
              : episode
                ? `${fmtLongDay(episode.start)}: card debits on-chain ${episode.debits === 0 ? "stopped" : "fell"}`
                : (win?.label ?? "")}
          </div>
          <div className="trace-meta">
            {isLive
              ? liveOn
                ? `Live from the public Arbitrum gateway · ${fmtHM(end)} UTC`
                : `Snapshot through ${fmtHM(end)} UTC · live tail off`
              : "Observed on-chain · each beat is one minute"}
          </div>
        </div>
        <Ecg
          points={points}
          series={model.series}
          episode={episode}
          live={isLive && liveOn}
        />
        <div className="legend">
          <span>
            <i className="sw-eur" />
            EUR debits (EURe, EURA)
          </span>
          <span>
            <i className="sw-usd" />
            USD debits (USDC, USDT)
          </span>
          <span>
            <i className="sw-band" />
            Expected band: same hour, last 4 weeks
          </span>
          <span>
            <i className="sw-amber" />
            Below band / flatline
          </span>
        </div>
      </div>
      <aside className="readout">
        {isLive ? (
          <LiveReadout model={model} points={points} now={end} />
        ) : episode ? (
          <EpisodeReadout e={episode} />
        ) : (
          <DayReadout model={model} points={points} />
        )}
      </aside>
      <div className="picker" role="toolbar" aria-label="Choose a window">
        <button
          type="button"
          aria-pressed={isLive}
          onClick={() => onSelect("live")}
        >
          {liveOn ? "Live" : "Latest"} · last 6 h
        </button>
        {reference && (
          <button
            type="button"
            aria-pressed={selected === reference.id}
            onClick={() => onSelect(reference.id)}
          >
            Normal day · {fmtWeekday(reference.start)}
          </button>
        )}
        {model.episodes.map((e) => (
          <button
            type="button"
            className="ep"
            key={e.id}
            aria-pressed={selected === e.id}
            onClick={() => onSelect(e.id)}
          >
            {fmtLongDay(e.start).replace(/^\w+ /, "")}
          </button>
        ))}
      </div>
    </section>
  )
}

function LiveReadout({
  model,
  points,
  now,
}: {
  model: Model
  points: TracePoint[]
  now: number
}) {
  const r = readout(points, model.series, now)
  return (
    <>
      <div>
        <div className="readout-label">Debits per minute, last 15 min</div>
        <div className="readout-big">
          {r.perMin === null ? "—" : r.perMin.toFixed(1)}
          <small>/ min</small>
        </div>
      </div>
      <div>
        <div className="readout-row">
          <span>Expected band</span>
          <b>
            {r.band
              ? `${r.band.lo.toFixed(1)}–${r.band.hi.toFixed(1)} / min`
              : "—"}
          </b>
        </div>
        <div className="readout-row">
          <span>Last 60 min</span>
          <b>
            {r.last60
              ? `${fmtCount(r.last60.actual)} vs ≈ ${fmtCount(r.last60.median)}`
              : "—"}
          </b>
        </div>
        <div className="readout-row">
          <span>Since the last debit</span>
          <b>{fmtDuration(r.silentSec)}</b>
        </div>
        <div className="readout-label readout-note">
          Band: {fmtHM(hourFloor(now))} UTC on the last 4 {fmtWeekdayName(now)}s
        </div>
      </div>
      <div className="states">
        <div className="state">
          <span>Flatline rule</span>
          <Pill s={r.flatline} />
        </div>
        <div className="state">
          <span>Rate, last 60 min</span>
          <Pill s={r.rate} />
        </div>
      </div>
    </>
  )
}

function EpisodeReadout({ e }: { e: EpisodeRow }) {
  const worst = worstDay(e)
  const multiDay = isMultiDay(e)
  return (
    <>
      <div>
        <div className="readout-label">Longest stretch with no debit</div>
        <div className="readout-big long">{fmtDuration(e.silentSec)}</div>
      </div>
      <div>
        <div className="readout-row">
          <span>Episode</span>
          <b>
            {fmtHM(e.start)} → {multiDay ? `${fmtWeekday(e.end)} ` : ""}
            {e.ongoing ? "ongoing" : fmtHM(e.end)}
          </b>
        </div>
        <div className="readout-row">
          <span>Flatline rule fires</span>
          <b>{fmtHM(e.firedAt)} UTC</b>
        </div>
        {multiDay && worst ? (
          <div className="readout-row">
            <span>{fmtWeekday(dayStart(worst.day))}</span>
            <b>
              {fmtCount(worst.debits)} vs {fmtCount(worst.weekBefore)}
            </b>
          </div>
        ) : (
          <div className="readout-row">
            <span>Debits vs expected</span>
            <b>
              {fmtCount(e.debits)} vs ≈ {fmtCount(e.expected)}
            </b>
          </div>
        )}
        <div className="readout-row">
          <span>Catch-up burst</span>
          <b>
            {e.catchUp
              ? `${fmtCount(e.catchUp.actual)} at ${fmtHM(e.catchUp.hour)}`
              : "none"}
          </b>
        </div>
      </div>
      <div className="states">
        <div className="state">
          <span>Flatline rule</span>
          <Pill s={e.rules.includes("flatline") ? "flatline" : "clear"} />
        </div>
        <div className="state">
          <span>Rate drop rule</span>
          <Pill s={e.rules.includes("rate-drop") ? "below-band" : "in-band"} />
        </div>
      </div>
    </>
  )
}

function DayReadout({ model, points }: { model: Model; points: TracePoint[] }) {
  const { total, eur } = points.reduce(
    (a, p) => ({ total: a.total + p.eur + p.usd, eur: a.eur + p.eur }),
    { total: 0, eur: 0 },
  )
  const peak = Math.max(0, ...points.map((p) => p.eur + p.usd))
  const noon = (points[0]?.t ?? 0) + 13 * HOUR
  const b = band(model.series, noon)
  return (
    <>
      <div>
        <div className="readout-label">Debits that day</div>
        <div className="readout-big">{fmtCount(total)}</div>
      </div>
      <div>
        <div className="readout-row">
          <span>Busiest minute</span>
          <b>{peak} debits</b>
        </div>
        <div className="readout-row">
          <span>In euros</span>
          <b>{Math.round((100 * eur) / Math.max(1, total))} %</b>
        </div>
        <div className="readout-row">
          <span>13:00 band</span>
          <b>{b ? `${fmtCount(b.lo)}–${fmtCount(b.hi)} / h` : "—"}</b>
        </div>
        <div className="readout-row">
          <span>{`Median ticket (${FLOW_DAYS} d)`}</span>
          <b>{fmtEurCents(model.flows.ticketEurCents.median)}</b>
        </div>
      </div>
      <div className="states">
        <div className="state">
          <span>Flatline rule</span>
          <Pill s="clear" />
        </div>
        <div className="state">
          <span>Rate drop rule</span>
          <Pill s="in-band" />
        </div>
      </div>
    </>
  )
}
