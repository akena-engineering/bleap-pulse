// One ECG printout per episode, newest first. Click to load it in the hero.
import { DAY, dayStart } from "../core/day"
import { isMultiDay, isRecent, worstDay } from "../core/episodes"
import type { EpisodeRow, Window } from "../data/snapshot"
import {
  fmtCount,
  fmtDay,
  fmtDuration,
  fmtHM,
  fmtLongDay,
  fmtWeekday,
} from "./format"
import { COLORS } from "./palette"

type Props = {
  episodes: EpisodeRow[]
  windows: Window[]
  selected: string
  onSelect: (id: string) => void
  through: number
}

/** Per-10-minute totals as an SVG polyline, with the episode span shaded. */
function Spark({ w, e }: { w: Window; e: EpisodeRow }) {
  const W = 300
  const H = 56
  const step = 10
  const vals: number[] = []
  for (let i = 0; i < w.eur.length; i += step) {
    let s = 0
    for (let k = i; k < Math.min(i + step, w.eur.length); k++)
      s += (w.eur[k] ?? 0) + (w.usd[k] ?? 0)
    vals.push(s)
  }
  const max = Math.max(1, ...vals)
  const x = (i: number) => (i / Math.max(1, vals.length - 1)) * W
  const pts = vals.map(
    (v, i) => `${x(i).toFixed(1)},${(H - 3 - (v / max) * (H - 8)).toFixed(1)}`,
  )
  const span = w.eur.length * 60
  const ea = ((e.start - w.start) / span) * W
  const eb = ((e.end - w.start) / span) * W
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect
        x={ea}
        y={0}
        width={Math.max(2, eb - ea)}
        height={H}
        fill={COLORS.amberWash}
      />
      <polyline
        points={pts.join(" ")}
        fill="none"
        stroke={COLORS.trace}
        strokeWidth={1.3}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export default function EpisodeStrip(p: Props) {
  return (
    <div className="strip">
      {p.episodes.map((e) => {
        const w = p.windows.find((x) => x.id === e.id)
        const worst = worstDay(e)
        const multiDay = isMultiDay(e)
        const older = !isRecent(e, p.through)
        return (
          <button
            type="button"
            key={e.id}
            className="printout"
            aria-pressed={p.selected === e.id}
            onClick={() => p.onSelect(e.id)}
          >
            <div className="printout-date">
              {fmtLongDay(e.start)}
              {older && <span className="badge-older">over a year ago</span>}
            </div>
            <div className="printout-when">
              {fmtHM(e.start)} → {multiDay ? `${fmtWeekday(e.end)} ` : ""}
              {e.ongoing ? "ongoing" : `${fmtHM(e.end)} UTC`} ·{" "}
              {fmtDuration(e.end - e.start)}
            </div>
            {w && <Spark w={w} e={e} />}
            <dl>
              <dt>Longest silence</dt>
              <dd className="warn">{fmtDuration(e.silentSec)}</dd>
              {multiDay && worst ? (
                <>
                  <dt>
                    {fmtWeekday(dayStart(worst.day))} vs{" "}
                    {fmtDay(dayStart(worst.day) - 7 * DAY)}
                  </dt>
                  <dd>
                    {fmtCount(worst.debits)} vs {fmtCount(worst.weekBefore)}
                  </dd>
                </>
              ) : (
                <>
                  <dt>Debits vs expected</dt>
                  <dd>
                    {fmtCount(e.debits)} vs ≈ {fmtCount(e.expected)}
                  </dd>
                </>
              )}
              <dt>Catch-up hour</dt>
              <dd>
                {e.catchUp
                  ? `${fmtCount(e.catchUp.actual)} vs ≈ ${fmtCount(e.catchUp.expected)}`
                  : "none"}
              </dd>
              <dt>Flatline rule fires</dt>
              <dd>{fmtHM(e.firedAt)} UTC</dd>
            </dl>
          </button>
        )
      })}
    </div>
  )
}
