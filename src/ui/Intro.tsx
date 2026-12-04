// Video intro, opened with ?intro. Nine scenes; each plays its animation and
// waits for a click (or Space, Enter, →) before the next, so the editor can
// cut the voice to it. Esc or "Skip intro" opens the page. While a scene
// waits, something keeps moving (a beating trace head or a pulsing marker).
// Canvas 2D for the visuals, HTML for the captions. Every number comes from
// the snapshots.
import { useCallback, useEffect, useRef, useState } from "react"
import { DAY, dayStart, HOUR } from "../core/day"
import { worstDay } from "../core/episodes"
import { FLATLINE_EXPECTED } from "../core/thresholds"
import { type EpisodeRow, FLOW_DAYS } from "../data/snapshot"
import {
  fmtCount,
  fmtDuration,
  fmtEurCents,
  fmtHM,
  fmtPct,
  fmtUsd,
  fmtWeekday,
} from "./format"
import { type EcgPoint, ecgPoints, type Model, minuteBand } from "./model"
import { alpha, COLORS } from "./palette"

const SCENES = [
  "title",
  "who",
  "beat",
  "band",
  "flatline",
  "hidden",
  "flows",
  "clocks",
  "outro",
] as const
type Scene = (typeof SCENES)[number]
const FADE_MS = 900
const SANS = "'Geist', system-ui, sans-serif"
const MONO = "'Geist Mono', ui-monospace, monospace"

/** Seeded PRNG (mulberry32), so the video is the same every run. */
function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ease = (k: number) => 1 - (1 - k) ** 3
const clamp01 = (k: number) => Math.min(1, Math.max(0, k))
const prog = (t: number, from: number, dur: number) => clamp01((t - from) / dur)
/** 0..1..0 every `period` ms: the idle heartbeat while a scene waits. */
const pulse = (now: number, period = 1100) =>
  0.5 + 0.5 * Math.sin((now / period) * Math.PI * 2)

type Area = { x: number; y: number; w: number; h: number }

/** The ECG's y range: the highest beat or band edge, plus headroom. */
const yMaxOf = (pts: EcgPoint[]) =>
  Math.max(4, ...pts.map((p) => Math.max(p.eur + p.usd, p.band?.hi ?? 0))) * 1.1

type Story = {
  reference: EcgPoint[] // 07:00–19:00 of the reference weekday
  refYMax: number
  refCum: number[] // debits in the first i reference minutes
  refLabel: string
  refDay: number // debits that whole day
  flat: EpisodeRow
  flatPts: EcgPoint[]
  flatYMax: number
  flatDay: { day: string; debits: number; weekBefore: number }
  hidden: EpisodeRow
  hiddenHours: { h: number; n: number; expected: number }[]
  hiddenTotal: number
  spend: number
  lanes: { label: string; cents: number; color: string; inferred: boolean }[]
  bounce: { month: string; rate: number }[]
}

function story(model: Model): Story {
  const ref = model.windows.find((w) => w.kind === "reference")
  if (!ref) throw new Error("no reference window")
  const refAll = ecgPoints(ref, model.series)
  const reference = refAll.slice(7 * 60, 19 * 60)
  // The two stories the aggregator picked (see pickStory).
  const byId = (id: string) => model.episodes.find((e) => e.id === id)
  const flat = byId(model.meta.story.flat)
  const hidden = byId(model.meta.story.hidden)
  if (!flat || !hidden) throw new Error("no episodes")
  const flatWin = model.windows.find((w) => w.id === flat.id)
  if (!flatWin) throw new Error("no episode window")
  const fp = ecgPoints(flatWin, model.series)
  // From two hours before the flatline fires to six hours after.
  const i0 = Math.max(
    0,
    Math.floor((flat.firedAt - 2 * HOUR - (fp[0]?.t ?? 0)) / 60),
  )
  const flatPts = fp.slice(i0, i0 + 8 * 60)
  const flatDay = worstDay(flat)
  if (!flatDay) throw new Error("episode without days")
  const d0 = hidden.start - (hidden.start % DAY)
  const hiddenHours = Array.from({ length: 24 }, (_, h) => {
    const i = (d0 + h * HOUR - model.hours.start) / HOUR
    const n = (model.hours.eur[i] ?? 0) + (model.hours.usd[i] ?? 0)
    // expected from the band, for the faint ghost bars
    const e = minuteBand(model.series, d0 + h * HOUR)?.median
    return { h, n, expected: (e ?? 0) * 60 }
  })
  const row = (k: string) =>
    model.flows.rows.find((r) => r.kind === k)?.usdCents ?? 0
  const refCum = [0]
  for (const p of reference)
    refCum.push((refCum.at(-1) as number) + p.eur + p.usd)
  return {
    reference,
    refYMax: yMaxOf(reference),
    refCum,
    refLabel: fmtWeekday(ref.start),
    refDay:
      ref.eur.reduce((a, b) => a + b, 0) + ref.usd.reduce((a, b) => a + b, 0),
    flat,
    flatPts,
    flatYMax: yMaxOf(flatPts),
    flatDay,
    hidden,
    hiddenHours,
    hiddenTotal: hiddenHours.reduce((a, h) => a + h.n, 0),
    spend: row("card-spend"),
    lanes: [
      {
        label: "Card spend",
        cents: row("card-spend"),
        color: COLORS.trace,
        inferred: false,
      },
      {
        label: "EUR↔USD conversions",
        cents: row("conversion"),
        color: COLORS.steel,
        inferred: true,
      },
      {
        label: "Non-card inflow",
        cents: row("non-card-in"),
        color: COLORS.slate,
        inferred: true,
      },
    ],
    bounce: model.clocks.bounceMonthly.slice(-13).map((m) => ({
      month: m.month,
      rate: m.bounces / Math.max(1, m.swipes),
    })),
  }
}

/**
 * The ECG over `area`: corridor up to `bandK` (0..1), beats up to minute
 * `upto` (fractional), amber corridor from minute `amberFrom`.
 */
function trace(
  ctx: CanvasRenderingContext2D,
  pts: EcgPoint[],
  area: Area,
  yMax: number,
  o: {
    upto: number
    bandK?: number
    amberFrom?: number
    glow?: number
    now: number
  },
) {
  const n = pts.length
  const dx = area.w / n
  const base = area.y + area.h
  const yOf = (v: number) => base - (v / yMax) * area.h
  const bandN = Math.floor((o.bandK ?? 0) * n)
  for (let i = 0; i < bandN; i++) {
    const b = pts[i]?.band
    if (!b) continue
    const amber = o.amberFrom !== undefined && i >= o.amberFrom && i < o.upto
    ctx.fillStyle = amber ? alpha(COLORS.amber, 0.28) : alpha(COLORS.ink, 0.12)
    ctx.fillRect(area.x + i * dx, yOf(b.hi), dx + 0.6, yOf(b.lo) - yOf(b.hi))
  }
  const last = Math.min(n, Math.floor(o.upto))
  const beats = (
    pick: (p: EcgPoint) => number,
    color: string,
    width: number,
  ) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    for (let i = 0; i < last; i++) {
      const p = pts[i] as EcgPoint
      const v = pick(p)
      if (v <= 0) continue
      const xa = area.x + i * dx
      ctx.moveTo(xa, base)
      ctx.lineTo(xa + dx / 2, yOf(v))
      ctx.lineTo(xa + dx, base)
    }
    ctx.stroke()
  }
  ctx.lineJoin = "round"
  beats((p) => p.eur + p.usd, alpha(COLORS.eur, 0.25 + 0.2 * (o.glow ?? 0)), 5)
  beats((p) => p.eur + p.usd, COLORS.eur, 1.6)
  beats((p) => p.usd, COLORS.usd, 1.6)
  // The corridor's edges, drawn over the beats so the band stays readable.
  for (const edge of ["lo", "hi"] as const) {
    ctx.beginPath()
    for (let i = 0; i < bandN; i++) {
      const b = pts[i]?.band
      if (!b) continue
      const amber = o.amberFrom !== undefined && i >= o.amberFrom && i < o.upto
      ctx.strokeStyle = amber ? COLORS.amber : alpha(COLORS.trace, 0.75)
      const yy = yOf(b[edge])
      if (i === 0) ctx.moveTo(area.x, yy)
      else ctx.lineTo(area.x + i * dx, yy)
      ctx.lineTo(area.x + (i + 1) * dx, yy)
    }
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  const hx = area.x + Math.min(n, o.upto) * dx
  const flat = o.amberFrom !== undefined && o.upto > o.amberFrom
  ctx.strokeStyle = flat ? COLORS.amber : COLORS.trace
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(area.x, base)
  ctx.lineTo(hx, base)
  ctx.stroke()
  // The beating head.
  const k = pulse(o.now, 700)
  ctx.fillStyle = flat ? COLORS.amber : COLORS.trace
  ctx.shadowColor = flat ? COLORS.amber : COLORS.trace
  ctx.shadowBlur = 10 + 14 * k
  ctx.beginPath()
  ctx.arc(hx, base, 4 + 2 * k, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0
  return { yOf, dx, base }
}

function hourLabels(
  ctx: CanvasRenderingContext2D,
  pts: EcgPoint[],
  area: Area,
  every = 2,
) {
  ctx.font = `13px ${MONO}`
  ctx.fillStyle = COLORS.muted
  ctx.textAlign = "center"
  const dx = area.w / pts.length
  pts.forEach((p, i) => {
    if (p.t % (every * HOUR) === 0)
      ctx.fillText(fmtHM(p.t), area.x + i * dx, area.y + area.h + 28)
  })
}

function paper(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = COLORS.glass
  ctx.fillRect(0, 0, w, h)
  const glow = ctx.createRadialGradient(
    w / 2,
    h * 1.15,
    0,
    w / 2,
    h * 1.15,
    h * 0.9,
  )
  glow.addColorStop(0, alpha(COLORS.glow, 0.32))
  glow.addColorStop(1, alpha(COLORS.glow, 0))
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
  ctx.lineWidth = 1
  for (let x = 0; x < w; x += 24) {
    ctx.strokeStyle =
      x % 120 === 0 ? alpha(COLORS.paper, 0.08) : alpha(COLORS.paper, 0.035)
    ctx.beginPath()
    ctx.moveTo(x + 0.5, 0)
    ctx.lineTo(x + 0.5, h)
    ctx.stroke()
  }
  for (let y = 0; y < h; y += 24) {
    ctx.strokeStyle =
      y % 120 === 0 ? alpha(COLORS.paper, 0.08) : alpha(COLORS.paper, 0.035)
    ctx.beginPath()
    ctx.moveTo(0, y + 0.5)
    ctx.lineTo(w, y + 0.5)
    ctx.stroke()
  }
}

function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  alpha: number,
  size = 16,
) {
  ctx.globalAlpha = alpha
  ctx.font = `500 ${size}px ${SANS}`
  const tw = ctx.measureText(text).width + size * 1.6
  ctx.fillStyle = "rgba(20,14,4,0.92)"
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x - tw / 2, y - size * 1.1, tw, size * 2, size)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = color
  ctx.textAlign = "center"
  ctx.fillText(text, x, y + size * 0.35)
  ctx.globalAlpha = 1
}

function inferredTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  alpha: number,
) {
  ctx.globalAlpha = alpha
  ctx.font = `14px ${SANS}`
  const tw = ctx.measureText("inferred").width + 14
  ctx.strokeStyle = COLORS.amber
  ctx.setLineDash([3, 3])
  ctx.strokeRect(x, y - 15, tw, 21)
  ctx.setLineDash([])
  ctx.fillStyle = COLORS.amber
  ctx.textAlign = "left"
  ctx.fillText("inferred", x + 7, y)
  ctx.globalAlpha = 1
}

export default function Intro({
  model,
  onDone,
}: {
  model: Model
  onDone: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const scene = SCENES[step] ?? "outro"
  const sceneRef = useRef<{ scene: Scene; at: number }>({
    scene: "title",
    at: 0,
  })
  const [s] = useState(() => story(model))

  useEffect(() => {
    sceneRef.current = { scene, at: performance.now() }
  }, [scene])

  const { flows } = model
  const refunds = model.clocks.refundLag30d
  const last = step === SCENES.length - 1
  const next = useCallback(
    () => setStep((x) => Math.min(x + 1, SCENES.length - 1)),
    [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone()
      else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onDone, next])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onDone()
      return
    }
    let w = 0
    let h = 0
    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener("resize", resize)

    // Idle beats for the "who" scene: seeded, so every take is the same.
    const rand = rng(20261125)
    const idle = Array.from({ length: 400 }, () =>
      rand() < 0.55 ? 1 + Math.floor(rand() * 4) : 0,
    )

    let frame = 0
    const draw = (now: number) => {
      const { scene, at } = sceneRef.current
      const t = now - at
      paper(ctx, w, h)
      const padX = Math.max(64, w * 0.08)
      const area: Area = { x: padX, y: h * 0.36, w: w - 2 * padX, h: h * 0.4 }

      if (scene === "title") {
        // The trace draws itself across the title in 2.4 s, then beats.
        const k = ease(prog(t, 0, 2400))
        ctx.font = `500 ${Math.round(h * 0.14)}px ${SANS}`
        ctx.letterSpacing = `${-Math.round(h * 0.005)}px`
        ctx.textAlign = "center"
        ctx.fillStyle = COLORS.trace
        ctx.globalAlpha = clamp01(t / 600)
        ctx.fillText("Bleap Pulse", w / 2, h * 0.47)
        ctx.letterSpacing = "0px"
        ctx.globalAlpha = 1
        const y = h * 0.6
        const beatX = w * 0.5
        ctx.strokeStyle = COLORS.trace
        ctx.lineWidth = 2.5
        ctx.shadowColor = COLORS.trace
        ctx.shadowBlur = 12
        ctx.beginPath()
        const end = padX + k * (w - 2 * padX)
        ctx.moveTo(padX, y)
        const seg = (x: number, yy: number) => {
          if (x <= end) ctx.lineTo(x, yy)
        }
        seg(beatX - 60, y)
        seg(beatX - 40, y - 40)
        seg(beatX - 20, y + 30)
        seg(beatX, y - 140)
        seg(beatX + 22, y + 50)
        seg(beatX + 40, y)
        ctx.lineTo(Math.max(end, padX), y)
        ctx.stroke()
        const p = pulse(now, 800)
        ctx.fillStyle = COLORS.trace
        ctx.beginPath()
        ctx.arc(end, y, 5 + 3 * p, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      }

      if (scene === "who") {
        // A card taps; the tap becomes the first beat; the trace moves.
        const tap = ease(prog(t, 200, 500))
        const cx = w * 0.22
        const cy = h * 0.56
        ctx.save()
        ctx.translate(cx, cy - 40 * (1 - tap))
        ctx.rotate(-0.12 * (1 - tap))
        const face = ctx.createLinearGradient(-110, -70, 110, 70)
        face.addColorStop(0, COLORS.cardFrom)
        face.addColorStop(1, COLORS.cardTo)
        ctx.fillStyle = face
        ctx.beginPath()
        ctx.roundRect(-110, -70, 220, 140, 16)
        ctx.fill()
        ctx.fillStyle = alpha(COLORS.white, 0.9)
        ctx.font = `600 22px ${SANS}`
        ctx.textAlign = "left"
        ctx.fillText("Bleap", -88, -30)
        ctx.fillStyle = alpha(COLORS.cardInk, 0.25)
        ctx.fillRect(-88, 18, 60, 30)
        ctx.restore()
        // contactless rings
        const ring = prog(t, 650, 900)
        if (ring > 0 && ring < 1) {
          ctx.strokeStyle = alpha(COLORS.trace, 1 - ring)
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(cx + 130, cy, 20 + 60 * ring, -0.8, 0.8)
          ctx.stroke()
        }
        // The trace scrolls from the card to the right edge.
        const y = cy + 6
        const x0 = cx + 140
        const speed = 0.12 // px per ms
        const shift = Math.max(0, t - 700) * speed
        ctx.strokeStyle = COLORS.trace
        ctx.lineWidth = 2
        ctx.shadowColor = COLORS.trace
        ctx.shadowBlur = 8
        ctx.beginPath()
        ctx.moveTo(x0, y)
        const step = 22
        const head = Math.min(w - padX, x0 + shift)
        for (let x = x0, i = 0; x < head; x += step, i++) {
          const v =
            i === 0
              ? 5
              : (idle[(i + Math.floor(shift / step)) % idle.length] ?? 0)
          ctx.lineTo(x + step * 0.3, y)
          ctx.lineTo(Math.min(head, x + step / 2), y - v * 18)
          ctx.lineTo(Math.min(head, x + step * 0.7), y)
        }
        ctx.lineTo(head, y)
        ctx.stroke()
        ctx.shadowBlur = 0
      }

      if (scene === "beat" || scene === "band") {
        const pts = s.reference
        const yMax = s.refYMax
        const upto =
          scene === "beat" ? ease(prog(t, 0, 8400)) * pts.length : pts.length
        const bandK = scene === "band" ? ease(prog(t, 200, 1800)) : 0
        trace(ctx, pts, area, yMax, {
          upto,
          bandK,
          glow: scene === "band" ? pulse(now) : 0,
          now,
        })
        hourLabels(ctx, pts, area)
        // Counter and chip.
        const done = Math.floor(upto)
        const count = s.refCum[done] ?? 0
        ctx.textAlign = "right"
        ctx.fillStyle = COLORS.trace
        ctx.font = `${Math.round(h * 0.075)}px ${MONO}`
        ctx.fillText(fmtCount(count), w - padX, h * 0.25)
        ctx.font = `16px ${SANS}`
        ctx.fillStyle = COLORS.muted
        ctx.fillText(
          `card debits, ${s.refLabel} 07:00–${fmtHM(pts[Math.max(0, done - 1)]?.t ?? 0)} UTC`,
          w - padX,
          h * 0.25 + 30,
        )
        const chip = scene === "band" ? 1 : ease(prog(t, 5200, 600))
        if (chip > 0)
          pill(
            ctx,
            `median ticket ${fmtEurCents(flows.ticketEurCents.median)}`,
            w - padX - 150,
            h * 0.25 + 78,
            COLORS.eur,
            chip,
            17,
          )
        if (scene === "band") {
          const lab = prog(t, 1600, 600)
          const dx = area.w / pts.length
          const xOf = (hh: number) => area.x + (hh - 7) * 60 * dx
          ctx.globalAlpha = lab
          ctx.strokeStyle = COLORS.trace
          ctx.lineWidth = 1
          ctx.font = `500 16px ${SANS}`
          ctx.fillStyle = COLORS.trace
          ctx.textAlign = "center"
          const yl = area.y - 18
          ctx.beginPath()
          ctx.moveTo(xOf(11), yl + 8)
          ctx.lineTo(xOf(11), yl)
          ctx.lineTo(xOf(17), yl)
          ctx.lineTo(xOf(17), yl + 8)
          ctx.stroke()
          ctx.fillText(
            "lunch-to-evening plateau, 11:00–17:00",
            (xOf(11) + xOf(17)) / 2,
            yl - 10,
          )
          ctx.textAlign = "left"
          ctx.fillText(
            "morning ramp from the 03:00 trough",
            xOf(7) + 4,
            yl - 10,
          )
          ctx.globalAlpha = 1
        }
      }

      if (scene === "flatline") {
        const pts = s.flatPts
        const yMax = s.flatYMax
        const silenceIdx = Math.max(
          0,
          Math.round((s.flat.start - (pts[0]?.t ?? 0)) / 60),
        )
        const firedIdx = Math.round((s.flat.firedAt - (pts[0]?.t ?? 0)) / 60)
        const upto = ease(prog(t, 0, 6000)) * pts.length
        const bars = ease(prog(t, 6800, 1400))
        const traceArea: Area = {
          ...area,
          y: h * 0.3,
          h: h * 0.3 * (1 - 0.35 * bars),
        }
        ctx.globalAlpha = 1 - 0.55 * bars
        const { dx } = trace(ctx, pts, traceArea, yMax, {
          upto,
          bandK: 1,
          amberFrom: silenceIdx,
          now,
        })
        hourLabels(ctx, pts, traceArea)
        ctx.globalAlpha = 1
        if (upto > firedIdx) {
          const k = ease(prog(upto, firedIdx, 25))
          const fx = traceArea.x + firedIdx * dx
          ctx.strokeStyle = COLORS.amber
          ctx.setLineDash([4, 5])
          ctx.beginPath()
          ctx.moveTo(fx, traceArea.y)
          ctx.lineTo(fx, traceArea.y + traceArea.h)
          ctx.stroke()
          ctx.setLineDash([])
          pill(
            ctx,
            `flatline ${fmtHM(s.flat.firedAt)} · ≈ ${FLATLINE_EXPECTED} expected, 0 seen`,
            Math.min(fx + 40, w - padX - 200),
            traceArea.y - 22,
            COLORS.amber,
            k * (bars > 0 ? 1 : 0.85 + 0.15 * pulse(now)),
            17,
          )
        }
        if (bars > 0) {
          // The worst day next to the same weekday a week before.
          const bx = w * 0.36
          const bw = w * 0.1
          const by = h * 0.92
          const bh = h * 0.28
          const max = s.flatDay.weekBefore
          const ghost = bh * bars
          ctx.strokeStyle = alpha(COLORS.ink, 0.5)
          ctx.setLineDash([5, 5])
          ctx.strokeRect(bx, by - ghost, bw, ghost)
          ctx.setLineDash([])
          const grow = ease(prog(t, 7600, 1200))
          const real = (bh * s.flatDay.debits * grow) / max
          ctx.fillStyle = COLORS.amber
          ctx.fillRect(bx + bw * 1.6, by - real, bw, real)
          ctx.font = `${Math.round(h * 0.05)}px ${MONO}`
          ctx.textAlign = "center"
          ctx.fillStyle = COLORS.muted
          ctx.globalAlpha = bars
          ctx.fillText(
            fmtCount(s.flatDay.weekBefore),
            bx + bw / 2,
            by - ghost - 14,
          )
          ctx.fillStyle = COLORS.amber
          ctx.fillText(
            fmtCount(s.flatDay.debits * grow),
            bx + bw * 2.1,
            by - real - 14,
          )
          ctx.font = `16px ${SANS}`
          ctx.fillStyle = COLORS.muted
          ctx.fillText(
            fmtWeekday(dayStart(s.flatDay.day) - 7 * DAY),
            bx + bw / 2,
            by + 24,
          )
          ctx.fillStyle = COLORS.amber
          ctx.fillText(
            fmtWeekday(dayStart(s.flatDay.day)),
            bx + bw * 2.1,
            by + 24,
          )
          ctx.globalAlpha = 1
        }
      }

      if (scene === "hidden") {
        // One daily bar that looks normal unfolds into 24 hourly bars.
        const unfold = ease(prog(t, 1400, 1600))
        const grow = ease(prog(t, 2600, 2200))
        const base = h * 0.82
        const maxH = h * 0.42
        const maxN = Math.max(...s.hiddenHours.map((x) => x.n))
        const dayBarW = w * 0.06
        const colW = area.w / 24
        // the daily bar, shrinking into the hourly row
        ctx.globalAlpha = 1 - unfold
        const dh = h * 0.42 * ease(prog(t, 0, 900))
        ctx.fillStyle = COLORS.eur
        ctx.fillRect(w / 2 - dayBarW / 2, base - dh, dayBarW, dh)
        ctx.font = `${Math.round(h * 0.05)}px ${MONO}`
        ctx.textAlign = "center"
        ctx.fillStyle = COLORS.trace
        ctx.fillText(fmtCount(s.hiddenTotal), w / 2, base - dh - 18)
        ctx.font = `16px ${SANS}`
        ctx.fillStyle = COLORS.muted
        ctx.fillText(
          `${fmtWeekday(s.hidden.start)}: a normal-looking day`,
          w / 2,
          base + 30,
        )
        ctx.globalAlpha = unfold
        s.hiddenHours.forEach((x, i) => {
          const cx = area.x + colW * (i + 0.5)
          const bwid = colW * 0.66
          const hh = (x.n / maxN) * maxH * grow
          const eh = (x.expected / maxN) * maxH * grow
          const empty = x.n === 0 && x.expected > FLATLINE_EXPECTED
          ctx.strokeStyle = empty ? COLORS.amber : alpha(COLORS.ink, 0.3)
          ctx.setLineDash([4, 4])
          ctx.strokeRect(cx - bwid / 2, base - eh, bwid, eh)
          ctx.setLineDash([])
          ctx.fillStyle =
            x.n > 3 * x.expected && x.expected > 0 ? COLORS.trace : COLORS.eur
          ctx.fillRect(cx - bwid / 2, base - hh, bwid, hh)
          ctx.fillStyle = COLORS.muted
          ctx.font = `13px ${MONO}`
          if (i % 2 === 0)
            ctx.fillText(`${String(i).padStart(2, "0")}:00`, cx, base + 26)
          if (empty && grow > 0.5) {
            ctx.fillStyle = COLORS.amber
            ctx.fillText("0", cx, base - eh - 10)
          }
        })
        const peak = s.hiddenHours.reduce((a, b) => (b.n > a.n ? b : a))
        const lab = prog(t, 4200, 500)
        if (lab > 0) {
          const cx = area.x + colW * (peak.h + 0.5)
          pill(
            ctx,
            `${fmtCount(peak.n)} in one hour (≈ ${fmtCount(peak.expected)} usual)`,
            Math.min(cx, w - padX - 170),
            base - maxH - 34,
            COLORS.trace,
            lab * (0.85 + 0.15 * pulse(now)),
            17,
          )
        }
        ctx.globalAlpha = 1
      }

      if (scene === "flows") {
        // The inflow splits into lanes; the counter rolls down to card spend.
        const split = ease(prog(t, 900, 1600))
        const roll = ease(prog(t, 2000, 2200))
        const total = s.lanes.reduce((a, l) => a + l.cents, 0)
        const x0 = padX
        const fullW = w - 2 * padX
        const y0 = h * 0.42
        const laneH = h * 0.075
        let acc = 0
        s.lanes.forEach((l, i) => {
          const lw = (fullW * l.cents) / total
          const x = x0 + (fullW * acc) / total
          acc += l.cents
          const y = y0 + split * i * (laneH + h * 0.06)
          const xx = x + (x0 - x) * split
          ctx.fillStyle = l.color
          ctx.beginPath()
          ctx.roundRect(xx, y, lw, laneH, 6)
          ctx.fill()
          ctx.globalAlpha = split
          ctx.font = `17px ${SANS}`
          ctx.textAlign = "left"
          ctx.fillStyle = COLORS.trace
          ctx.fillText(
            `${l.label} · ${fmtUsd(l.cents)}`,
            xx + lw + 18,
            y + laneH / 2 + 6,
          )
          if (l.inferred)
            inferredTag(
              ctx,
              xx +
                lw +
                26 +
                ctx.measureText(`${l.label} · ${fmtUsd(l.cents)}`).width,
              y + laneH / 2 + 6,
              split,
            )
          ctx.globalAlpha = 1
        })
        const v =
          flows.grossInUsdCents + (s.spend - flows.grossInUsdCents) * roll
        ctx.textAlign = "left"
        ctx.font = `${Math.round(h * 0.09)}px ${MONO}`
        ctx.fillStyle = COLORS.trace
        ctx.fillText(fmtUsd(v), padX, h * 0.3)
        ctx.font = `17px ${SANS}`
        ctx.fillStyle = COLORS.muted
        ctx.fillText(
          roll < 1 ? `flowing in, ${FLOW_DAYS} days` : "of it is card spend",
          padX,
          h * 0.3 + 34,
        )
        const share = ease(prog(t, 4000, 500))
        if (share > 0)
          pill(
            ctx,
            `card spend ≈ ${fmtPct(flows.cardSpendShare)} of gross inflow`,
            w - padX - 210,
            h * 0.27,
            COLORS.trace,
            share * (0.85 + 0.15 * pulse(now)),
            20,
          )
      }

      if (scene === "clocks") {
        // Left: bounce rate by month, drawn left to right. Right: a refund
        // clock whose hand sweeps past 30 days.
        const L: Area = { x: padX, y: h * 0.38, w: w * 0.42, h: h * 0.36 }
        const draw1 = ease(prog(t, 0, 2600))
        const rates = s.bounce.map((b) => b.rate)
        const max = Math.max(...rates) * 1.25
        const n = rates.length
        const xAt = (i: number) => L.x + (i / (n - 1)) * L.w
        const yOf = (r: number) => L.y + L.h - (r / max) * L.h
        ctx.strokeStyle = COLORS.amber
        ctx.lineWidth = 3
        ctx.beginPath()
        const upto = draw1 * (n - 1)
        for (let i = 0; i <= Math.floor(upto); i++) {
          if (i === 0) ctx.moveTo(xAt(0), yOf(rates[0] ?? 0))
          else ctx.lineTo(xAt(i), yOf(rates[i] ?? 0))
        }
        const fi = Math.floor(upto)
        if (fi < n - 1) {
          const f = upto - fi
          const r =
            (rates[fi] ?? 0) + ((rates[fi + 1] ?? 0) - (rates[fi] ?? 0)) * f
          ctx.lineTo(xAt(fi) + f * (xAt(fi + 1) - xAt(fi)), yOf(r))
        }
        ctx.stroke()
        const peak = rates.indexOf(Math.max(...rates))
        ctx.font = `${Math.round(h * 0.035)}px ${MONO}`
        ctx.textAlign = "center"
        ctx.fillStyle = COLORS.amber
        if (upto >= peak)
          ctx.fillText(
            fmtPct(rates[peak] ?? 0, 2),
            xAt(peak),
            yOf(rates[peak] ?? 0) - 18,
          )
        if (draw1 >= 1) {
          const k = pulse(now)
          ctx.beginPath()
          ctx.arc(xAt(n - 1), yOf(rates[n - 1] ?? 0), 5 + 2 * k, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillText(
            fmtPct(rates[n - 1] ?? 0, 2),
            xAt(n - 1),
            yOf(rates[n - 1] ?? 0) - 18,
          )
        }
        ctx.font = `17px ${SANS}`
        ctx.fillStyle = COLORS.trace
        ctx.textAlign = "left"
        ctx.fillText("Bounced debits, by month", L.x, L.y - 40)
        inferredTag(ctx, L.x + 230, L.y - 40, prog(t, 600, 500))

        // Refund clock: one turn = 90 days.
        const cx = w * 0.66
        const cy = h * 0.56
        const R = h * 0.2
        ctx.strokeStyle = alpha(COLORS.ink, 0.25)
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(cx, cy, R, 0, Math.PI * 2)
        ctx.stroke()
        const ang = (d: number) => -Math.PI / 2 + (d / 90) * Math.PI * 2
        ctx.strokeStyle = alpha(COLORS.amber, 0.35)
        ctx.lineWidth = 14
        ctx.beginPath()
        ctx.arc(cx, cy, R, ang(30), ang(90))
        ctx.stroke()
        ctx.font = `14px ${MONO}`
        ctx.fillStyle = COLORS.muted
        ctx.textAlign = "center"
        for (const d of [0, 30, 60]) {
          ctx.fillText(
            d === 0 ? "debit" : `${d} d`,
            cx + Math.cos(ang(d)) * (R + 28),
            cy + Math.sin(ang(d)) * (R + 28) + 5,
          )
        }
        const sweep = ease(prog(t, 2800, 2200)) * 42
        ctx.strokeStyle = COLORS.trace
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(
          cx + Math.cos(ang(sweep)) * R * 0.9,
          cy + Math.sin(ang(sweep)) * R * 0.9,
        )
        ctx.stroke()
        const big = prog(t, 4600, 500)
        ctx.globalAlpha = big
        ctx.font = `${Math.round(h * 0.06)}px ${MONO}`
        ctx.fillStyle = COLORS.amber
        ctx.fillText(fmtCount(refunds.over30d), cx + R + 150, cy - 10)
        ctx.font = `16px ${SANS}`
        ctx.fillStyle = COLORS.trace
        ctx.fillText("refunds took over 30 days", cx + R + 150, cy + 22)
        ctx.fillStyle = COLORS.muted
        ctx.fillText(
          `last ${FLOW_DAYS} days · median ${fmtDuration(refunds.median)}`,
          cx + R + 150,
          cy + 46,
        )
        ctx.globalAlpha = 1
        ctx.font = `17px ${SANS}`
        ctx.fillStyle = COLORS.trace
        ctx.textAlign = "left"
        ctx.fillText("Refund clock", cx - R - 60, L.y - 40)
        inferredTag(ctx, cx - R + 52, L.y - 40, prog(t, 600, 500))
      }

      if (scene === "outro") {
        const fade = clamp01(t / FADE_MS)
        if (wrap.current) wrap.current.style.opacity = String(1 - fade)
        if (fade >= 1) {
          onDone()
          return
        }
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", resize)
    }
  }, [s, flows, refunds, onDone])

  const rates = s.bounce.map((b) => b.rate)
  const bouncePeak = fmtPct(Math.max(...rates), 2)
  const bounceLast = fmtPct(rates.at(-1) ?? 0, 2)
  const captions: Record<Scene, { kicker: string; text: string } | null> = {
    title: null,
    who: {
      kicker: "Made by Akena for Bleap",
      text: "A heartbeat monitor for your card, from the outside.",
    },
    beat: {
      kicker: `${s.refLabel}, 07:00–19:00 UTC`,
      text: `Every card payment is a smart-wallet debit on Arbitrum: about ${fmtCount(Math.round(flows.swipesPerDayMedian / 100) * 100)} a day.`,
    },
    band: {
      kicker: "Expected band",
      text: "Each minute is compared with the same hour over the past four weeks.",
    },
    flatline: {
      kicker: `${fmtWeekday(s.flat.start)}, from ${fmtHM(s.flat.start)} UTC`,
      text: `Card debits on-chain fell: ${fmtCount(s.flatDay.debits)} on ${fmtWeekday(dayStart(s.flatDay.day))} instead of about ${fmtCount(Math.round(s.flatDay.weekBefore / 100) * 100)}.`,
    },
    hidden: {
      kicker: fmtWeekday(s.hidden.start),
      text: s.hidden.catchUp
        ? `They stopped for ${fmtDuration(s.hidden.silentSec)}, then arrived all at once. A daily chart never shows it.`
        : `They stopped for ${fmtDuration(s.hidden.silentSec)}. A daily chart never shows it.`,
    },
    flows: {
      kicker: `Where the money goes, last ${FLOW_DAYS} days`,
      text: "Not everything flowing in is card spend.",
    },
    clocks: {
      kicker: "Bounce and refund clocks",
      text: `${bouncePeak === bounceLast ? `Bounced debits are at ${bounceLast} of card debits.` : `Bounced debits fell from ${bouncePeak} to ${bounceLast} of card debits.`}${refunds.over30d ? " Some refunds still take over a month." : ""}`,
    },
    outro: null,
  }
  const c = captions[scene]

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Space, Enter and → advance from the keyboard
    // biome-ignore lint/a11y/noStaticElementInteractions: a click anywhere advances the intro
    <div className="intro" ref={wrap} onClick={next}>
      <canvas ref={ref} />
      {c && (
        <div className="intro-caption" key={scene}>
          <div className="kicker">{c.kicker}</div>
          <div className="text">{c.text}</div>
        </div>
      )}
      {!last && (
        <div className="intro-hint" aria-live="polite">
          <span className="dots" aria-hidden="true">
            {SCENES.map((x, i) => (
              <i key={x} className={i <= step ? "on" : undefined} />
            ))}
          </span>
          Click to continue
        </div>
      )}
      <button
        type="button"
        className="intro-skip"
        onClick={(e) => {
          e.stopPropagation()
          onDone()
        }}
      >
        Skip intro
      </button>
    </div>
  )
}
