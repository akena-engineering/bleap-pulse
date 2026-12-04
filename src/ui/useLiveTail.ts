// Polls the public gateway every 30 s while the tab is visible and keeps the
// last LIVE_SPAN of per-minute debit counts in memory. Any error turns the
// tail off silently; the page then shows the snapshot only ("Live tail off").
import { useEffect, useState } from "react"
import {
  headBlock,
  type LiveMinute,
  MAX_TAIL_BLOCKS,
  tail,
} from "../chain/live"
import { HOUR } from "../core/day"

export type LiveTail = {
  status: "connecting" | "on" | "off"
  minutes: Map<number, LiveMinute>
  /** Minutes in [coveredFrom, coveredTo) are known; outside them, unknown. */
  coveredFrom: number
  coveredTo: number
}

/** The live trace's span; older minutes are dropped. */
export const LIVE_SPAN = 6 * HOUR
const POLL_MS = 30_000
// Arbitrum makes ≈ 4 blocks a second; the first poll is assumed to reach
// back this far (an under-estimate, so no unseen minute reads as silent).
const SEC_PER_BLOCK_MIN = 0.22

const OFF: LiveTail = {
  status: "off",
  minutes: new Map(),
  coveredFrom: 0,
  coveredTo: 0,
}

export default function useLiveTail(enabled: boolean): LiveTail {
  const [state, setState] = useState<LiveTail>({ ...OFF, status: "connecting" })

  useEffect(() => {
    if (!enabled) {
      setState(OFF)
      return
    }
    let stopped = false
    let busy = false
    let next = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const minutes = new Map<number, LiveMinute>()
    let coveredFrom = 0

    const poll = async () => {
      if (stopped || busy) return
      busy = true
      try {
        const head = await headBlock()
        const from = next || head - MAX_TAIL_BLOCKS + 1
        const r = await tail(from, head)
        if (stopped) return
        if (r.error) throw new Error(r.error)
        const now = Math.floor(Date.now() / 1000)
        // A long pause (a sleeping laptop, a hidden tab) skipped blocks: start
        // over, so the unfetched minutes stay unknown instead of silent.
        if (next && (r.fromBlock ?? from) > from) {
          minutes.clear()
          coveredFrom = 0
        }
        if (!coveredFrom) {
          const reach = (head - (r.fromBlock ?? from)) * SEC_PER_BLOCK_MIN
          coveredFrom = now - reach + 60 - ((now - reach) % 60)
        }
        for (const m of r.minutes) {
          // Polls cover disjoint blocks, so a minute split across two adds up.
          const prev = minutes.get(m.minute)
          minutes.set(
            m.minute,
            prev
              ? {
                  minute: m.minute,
                  eur: prev.eur + m.eur,
                  usd: prev.usd + m.usd,
                }
              : m,
          )
        }
        // Keep only what the live trace can show.
        const cutoff = now - LIVE_SPAN - ((now - LIVE_SPAN) % 60)
        for (const minute of minutes.keys())
          if (minute < cutoff) minutes.delete(minute)
        coveredFrom = Math.max(coveredFrom, cutoff)
        next = head + 1
        setState({
          status: "on",
          minutes: new Map(minutes),
          coveredFrom,
          coveredTo: now,
        })
        if (!document.hidden) timer = setTimeout(poll, POLL_MS)
      } catch {
        if (!stopped) setState(OFF)
        stopped = true
      } finally {
        busy = false
      }
    }
    // Hidden: stop polling. Visible again: poll at once.
    const onVisibility = () => {
      clearTimeout(timer)
      if (!document.hidden) poll()
    }
    document.addEventListener("visibilitychange", onVisibility)
    poll()
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [enabled])

  return state
}
