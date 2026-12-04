// The hero trace: one beat per minute (height = debits, stacked EUR/USD)
// inside the hour-of-week band corridor, on ECG paper. Canvas 2D.
import { useEffect, useRef, useState } from "react"
import type { HourSeries } from "../core/band"
import { DAY, HOUR } from "../core/day"
import { flatline } from "../core/pulse"
import type { EpisodeRow } from "../data/snapshot"
import { fmtCount, fmtHM, fmtLongDay, fmtWeekday } from "./format"
import type { TracePoint } from "./model"
import { alpha, COLORS } from "./palette"
import { TipBody, Tooltip, useTooltip } from "./Tooltip"

const PAD = { l: 56, r: 22, t: 30, b: 34 }

type Props = {
  points: TracePoint[]
  series: HourSeries
  episode?: EpisodeRow | null
  live?: boolean
}

type Col = {
  t0: number
  t1: number
  eur: number // average per minute over the column
  usd: number
  lo: number | null
  hi: number | null
  median: number | null
  known: boolean
}

/** Minutes → pixel columns (one minute each, or averaged when dense). */
function columns(points: TracePoint[], width: number): Col[] {
  const per = Math.max(1, Math.ceil(points.length / Math.max(1, width / 3)))
  const out: Col[] = []
  for (let i = 0; i < points.length; i += per) {
    const ps = points.slice(i, i + per)
    const known = ps.filter((p) => p.known)
    const n = Math.max(1, known.length)
    const banded = ps.filter((p) => p.band)
    const avg = (f: (p: TracePoint) => number, xs: TracePoint[]) =>
      xs.length ? xs.reduce((a, p) => a + f(p), 0) / xs.length : null
    out.push({
      t0: ps[0]?.t ?? 0,
      t1: (ps.at(-1)?.t ?? 0) + 60,
      eur: known.reduce((a, p) => a + p.eur, 0) / n,
      usd: known.reduce((a, p) => a + p.usd, 0) / n,
      lo: avg((p) => p.band?.lo ?? 0, banded),
      hi: avg((p) => p.band?.hi ?? 0, banded),
      median: avg((p) => p.band?.median ?? 0, banded),
      known: known.length > 0,
    })
  }
  return out
}

/** The silence still open at the end of the trace, if the rule fires on it. */
function firingSilence(
  points: TracePoint[],
  series: HourSeries,
): { start: number } | null {
  let start: number | null = null
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i] as TracePoint
    if (!p.known || p.eur + p.usd > 0) break
    start = p.t
  }
  return start !== null &&
    flatline(series, start, (points.at(-1)?.t ?? 0) + 60).fires
    ? { start }
    : null
}

export default function Ecg({ points, series, episode, live }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [head, setHead] = useState<{ x: number; y: number } | null>(null)
  const tip = useTooltip()
  const geo = useRef<{ x0: number; x1: number; t0: number; t1: number } | null>(
    null,
  )

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      if (e) setSize({ w: e.contentRect.width, h: e.contentRect.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx || !size.w || points.length === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = size.w * dpr
    canvas.height = size.h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)

    const x0 = PAD.l
    const x1 = size.w - PAD.r
    const y0 = size.h - PAD.b
    const yTop = PAD.t
    const t0 = points[0]?.t ?? 0
    const t1 = (points.at(-1)?.t ?? 0) + 60
    geo.current = { x0, x1, t0, t1 }
    const xOf = (t: number) => x0 + ((t - t0) / (t1 - t0)) * (x1 - x0)
    const cols = columns(points, x1 - x0)
    const peak = Math.max(
      4,
      ...cols.map((c) => Math.max(c.eur + c.usd, c.hi ?? 0)),
    )
    const yMax = Math.ceil((peak * 1.12) / 2) * 2
    const yOf = (v: number) => y0 - (v / yMax) * (y0 - yTop)

    // ECG paper: minor and major grid.
    const span = t1 - t0
    const major =
      span > 30 * HOUR ? 6 * HOUR : span > 10 * HOUR ? HOUR : HOUR / 2
    const minor = major / 6
    ctx.lineWidth = 1
    for (let t = t0 - (t0 % minor) + minor; t < t1; t += minor) {
      ctx.strokeStyle = t % major === 0 ? COLORS.gridMajor : COLORS.grid
      ctx.beginPath()
      ctx.moveTo(Math.round(xOf(t)) + 0.5, yTop)
      ctx.lineTo(Math.round(xOf(t)) + 0.5, y0)
      ctx.stroke()
    }
    const yStep = yMax > 16 ? 4 : yMax > 8 ? 2 : 1
    ctx.font = "11px 'Geist Mono', monospace"
    ctx.textAlign = "right"
    for (let v = 0; v <= yMax; v += yStep / 2) {
      const isMajor = v % yStep === 0
      ctx.strokeStyle = isMajor ? COLORS.gridMajor : COLORS.grid
      ctx.beginPath()
      ctx.moveTo(x0, Math.round(yOf(v)) + 0.5)
      ctx.lineTo(x1, Math.round(yOf(v)) + 0.5)
      ctx.stroke()
      if (isMajor) {
        ctx.fillStyle = COLORS.muted
        ctx.fillText(String(v), x0 - 10, yOf(v) + 4)
      }
    }
    ctx.save()
    ctx.translate(14, (yTop + y0) / 2)
    ctx.rotate(-Math.PI / 2)
    ctx.textAlign = "center"
    ctx.fillText("debits per minute", 0, 0)
    ctx.restore()

    // Time axis.
    ctx.textAlign = "center"
    ctx.fillStyle = COLORS.muted
    const labelEvery =
      span > 30 * HOUR ? 12 * HOUR : span > 10 * HOUR ? 2 * HOUR : HOUR
    // Skip a label that would overlap the previous one (narrow screens).
    let lastRight = -Infinity
    for (let t = t0 - (t0 % labelEvery) + labelEvery; t < t1; t += labelEvery) {
      const x = xOf(t)
      if (x < x0 + 20 || x > x1 - 20) continue
      const label =
        t % DAY === 0 || labelEvery >= 12 * HOUR
          ? `${fmtWeekday(t)} ${fmtHM(t)}`
          : fmtHM(t)
      const half = ctx.measureText(label).width / 2
      if (x - half < lastRight + 12) continue
      ctx.fillText(label, x, y0 + 22)
      lastRight = x + half
    }

    // Episode shading and the moment the flatline rule fires.
    if (episode) {
      const ea = Math.max(x0, xOf(episode.start))
      const eb = Math.min(x1, xOf(episode.end))
      ctx.fillStyle = alpha(COLORS.amber, 0.07)
      ctx.fillRect(ea, yTop, eb - ea, y0 - yTop)
    }

    // Band corridor: amber over an episode, or over a silence that fires the
    // flatline rule at the trace's end.
    const silent = firingSilence(points, series)
    for (const c of cols) {
      if (c.lo === null || c.hi === null) continue
      const below =
        c.known &&
        (episode
          ? c.t1 > episode.start && c.t0 < episode.end
          : c.t0 >= (silent?.start ?? Infinity))
      ctx.fillStyle = below ? alpha(COLORS.amber, 0.22) : alpha(COLORS.ink, 0.1)
      const xa = xOf(c.t0)
      const xb = xOf(c.t1)
      ctx.fillRect(xa, yOf(c.hi), xb - xa + 0.5, yOf(c.lo) - yOf(c.hi))
    }
    // Median line, dashed.
    ctx.setLineDash([4, 5])
    ctx.strokeStyle = alpha(COLORS.ink, 0.35)
    ctx.beginPath()
    let started = false
    for (const c of cols) {
      if (c.median === null) {
        started = false
        continue
      }
      const y = yOf(c.median)
      if (!started) ctx.moveTo(xOf(c.t0), y)
      else ctx.lineTo(xOf(c.t0), y)
      ctx.lineTo(xOf(c.t1), y)
      started = true
    }
    ctx.stroke()
    ctx.setLineDash([])

    // The ECG trace: a glowing baseline; each minute beats up to its total
    // (EUR blue) with the USD share as an inner green beat.
    const beats = (pick: (c: Col) => number, withBaseline: boolean) => {
      ctx.beginPath()
      let on = false
      for (const c of cols) {
        if (!c.known) {
          on = false
          continue
        }
        const xa = xOf(c.t0)
        const xb = xOf(c.t1)
        const v = pick(c)
        if (!on || !withBaseline) ctx.moveTo(xa, y0 - 1)
        if (v > 0) {
          ctx.lineTo(xa + (xb - xa) * 0.25, y0 - 1)
          ctx.lineTo((xa + xb) / 2, yOf(v))
          ctx.lineTo(xa + (xb - xa) * 0.75, y0 - 1)
        }
        if (withBaseline) ctx.lineTo(xb, y0 - 1)
        on = true
      }
      ctx.stroke()
    }
    ctx.lineJoin = "round"
    ctx.lineWidth = 4
    ctx.strokeStyle = alpha(COLORS.eur, 0.22)
    beats((c) => c.eur + c.usd, true)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = COLORS.eur
    beats((c) => c.eur + c.usd, false)
    ctx.strokeStyle = COLORS.usd
    beats((c) => c.usd, false)
    ctx.strokeStyle = COLORS.trace
    ctx.lineWidth = 1.6
    ctx.beginPath()
    for (const c of cols) {
      if (!c.known) continue
      ctx.moveTo(xOf(c.t0), y0 - 1)
      ctx.lineTo(xOf(c.t1), y0 - 1)
    }
    ctx.stroke()

    // Unknown stretches: a dotted baseline and a label.
    ctx.setLineDash([2, 6])
    ctx.strokeStyle = COLORS.muted
    for (let i = 0; i < cols.length; ) {
      const c = cols[i] as Col
      if (c.known) {
        i++
        continue
      }
      let j = i
      while (j < cols.length && !(cols[j] as Col).known) j++
      const xa = xOf(c.t0)
      const xb = xOf((cols[j - 1] as Col).t1)
      ctx.beginPath()
      ctx.moveTo(xa, y0 - 1)
      ctx.lineTo(xb, y0 - 1)
      ctx.stroke()
      if (xb - xa > 90) {
        ctx.fillStyle = COLORS.muted
        ctx.textAlign = "center"
        ctx.fillText("not indexed yet", (xa + xb) / 2, y0 - 12)
      }
      i = j
    }
    ctx.setLineDash([])

    if (episode) {
      const fx = xOf(episode.firedAt)
      if (fx > x0 && fx < x1) {
        ctx.strokeStyle = COLORS.amber
        ctx.setLineDash([3, 4])
        ctx.beginPath()
        ctx.moveTo(fx, yTop + 6)
        ctx.lineTo(fx, y0)
        ctx.stroke()
        ctx.setLineDash([])
        const text = `flatline rule fires ${fmtHM(episode.firedAt)}`
        ctx.font = "500 12.5px 'Geist', sans-serif"
        const tw = ctx.measureText(text).width + 22
        const px = Math.min(Math.max(fx - tw / 2, x0), x1 - tw)
        ctx.fillStyle = COLORS.amberInk
        ctx.strokeStyle = COLORS.amber
        ctx.beginPath()
        ctx.roundRect(px, yTop - 22, tw, 24, 12)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = COLORS.amber
        ctx.textAlign = "center"
        ctx.fillText(text, px + tw / 2, yTop - 5)
      }
      const cu = episode.catchUp
      if (cu) {
        const cx = xOf(cu.hour + HOUR / 2)
        ctx.fillStyle = COLORS.trace
        ctx.textAlign = "center"
        ctx.font = "500 12.5px 'Geist', sans-serif"
        ctx.fillText(
          `catch-up: ${fmtCount(cu.actual)} in the ${fmtHM(cu.hour)} hour`,
          Math.min(Math.max(cx, x0 + 110), x1 - 110),
          yTop + 14,
        )
      }
    }

    const lastKnown = cols.findLast((c) => c.known)
    setHead(
      live && lastKnown
        ? { x: xOf(lastKnown.t1), y: yOf(lastKnown.eur + lastKnown.usd) }
        : null,
    )
  }, [points, series, size, episode, live])

  const onMove = (e: React.MouseEvent) => {
    const g = geo.current
    const rect = box.current?.getBoundingClientRect()
    if (!g || !rect) return
    const x = e.clientX - rect.left
    if (x < g.x0 || x > g.x1) return tip.hide()
    const t = g.t0 + ((x - g.x0) / (g.x1 - g.x0)) * (g.t1 - g.t0)
    const p = points[Math.floor((t - g.t0) / 60)]
    if (!p) return tip.hide()
    tip.show(
      e,
      <TipBody
        title={`${fmtLongDay(p.t)} ${fmtHM(p.t)} UTC`}
        rows={
          p.known
            ? [
                ["EUR debits", p.eur],
                ["USD debits", p.usd],
                [
                  "Band (per min)",
                  p.band
                    ? `${p.band.lo.toFixed(1)}–${p.band.hi.toFixed(1)}`
                    : "building",
                ],
              ]
            : [["Debits", "not indexed yet"]]
        }
      />,
    )
  }

  return (
    <div
      className="ecg"
      ref={box}
      onMouseMove={onMove}
      onMouseLeave={tip.hide}
      role="img"
      aria-label="Card debits per minute against the expected band"
    >
      <canvas ref={ref} />
      {head && (
        <div className="ecg-head" style={{ left: head.x, top: head.y }} />
      )}
      <Tooltip bind={tip.bind} />
    </div>
  )
}
