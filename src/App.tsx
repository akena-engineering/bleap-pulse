import { useCallback, useEffect, useState } from "react"
import { isRecent } from "./core/episodes"
import { FLOW_DAYS } from "./data/snapshot"
import Clocks from "./ui/Clocks"
import EpisodeStrip from "./ui/EpisodeStrip"
import FlowSplit from "./ui/FlowSplit"
import FreshnessBar from "./ui/FreshnessBar"
import { fmtCount, fmtStamp } from "./ui/format"
import Growth from "./ui/Growth"
import Intro from "./ui/Intro"
import Methodology from "./ui/Methodology"
import Monitor from "./ui/Monitor"
import { loadModel, type Model } from "./ui/model"
import useLiveTail from "./ui/useLiveTail"

const params = new URLSearchParams(window.location.search)

/** The parts that follow the live tail; its polls re-render only these. */
function LiveMonitor(p: {
  model: Model
  selected: string
  onSelect: (id: string) => void
}) {
  // ?nolive keeps the page on the snapshot.
  const live = useLiveTail(!params.has("nolive"))
  return (
    <>
      <FreshnessBar model={p.model} live={live} />
      <Monitor
        model={p.model}
        live={live}
        selected={p.selected}
        onSelect={p.onSelect}
      />
    </>
  )
}

export default function App() {
  const [model, setModel] = useState<Model | null>(null)
  const [error, setError] = useState<string | null>(null)
  // ?window=<episode id|reference> opens a window directly (for recording).
  const [selected, setSelected] = useState(params.get("window") ?? "live")
  // Video intro, opened with ?intro; the page renders underneath.
  const [intro, setIntro] = useState(() => params.has("intro"))
  const endIntro = useCallback(() => setIntro(false), [])

  useEffect(() => {
    loadModel()
      .then(setModel)
      .catch((e: unknown) => setError(String(e)))
  }, [])

  const pick = useCallback((id: string) => {
    setSelected(id)
    document
      .getElementById("monitor")
      ?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [])

  if (error)
    return (
      <div className="page status error">
        <i className="live-dot" />
        Could not load the snapshots: {error}
      </div>
    )
  if (!model)
    return (
      <div className="page status">
        <i className="live-dot on" />
        Loading on-chain snapshots…
      </div>
    )

  const flatlines = model.episodes.filter((e) =>
    e.rules.includes("flatline"),
  ).length
  const recentYear = model.episodes.filter((e) =>
    isRecent(e, model.meta.indexedThrough.ts),
  )

  return (
    <div className="page">
      {intro && <Intro model={model} onDone={endIntro} />}
      <LiveMonitor model={model} selected={selected} onSelect={setSelected} />

      <section className="section" id="episodes">
        <div className="section-head">
          <div>
            <h2>When card debits on-chain fell</h2>
            <p className="section-lede">
              {recentYear.length} episodes in the last 12 months where the
              flatline or rate-drop rule would have fired ({flatlines} in all
              history with a flatline). Each printout is the trace around it;
              click one to replay it above.
            </p>
          </div>
          <span className="source">
            Observed on-chain, indexed through{" "}
            {fmtStamp(model.meta.indexedThrough.ts)}
          </span>
        </div>
        <EpisodeStrip
          episodes={model.episodes}
          windows={model.windows}
          selected={selected}
          onSelect={pick}
          through={model.meta.indexedThrough.ts}
        />
      </section>

      <section className="section" id="money">
        <div className="section-head">
          <div>
            <h2>Where the money goes</h2>
            <p className="section-lede">
              The settlement address is also Bleap's hot wallet: it receives
              card debits and in-app currency conversions, and sends refunds,
              conversion legs, credits and sweeps. Only part of what flows in is
              card spend.
            </p>
          </div>
          <span className="source">
            {fmtCount(model.flows.swipesPerDayMedian)} card debits on a median
            day · {fmtCount(model.flows.cardWallets)}
            {` card wallets in ${FLOW_DAYS} days`}
          </span>
        </div>
        <div className="two">
          <FlowSplit flows={model.flows} />
          <Growth
            flows={model.flows}
            through={fmtStamp(model.meta.indexedThrough.ts)}
          />
        </div>
      </section>

      <section className="section" id="clocks">
        <div className="section-head">
          <div>
            <h2>Bounce and refund clocks</h2>
            <p className="section-lede">
              A reversed payment can show on-chain only as money coming back.
              These clocks time it: within minutes (a bounce) or days later (a
              refund).
            </p>
          </div>
        </div>
        <Clocks
          clocks={model.clocks}
          window={model.flows.window}
          thresholds={model.meta.thresholds}
        />
      </section>

      <Methodology model={model} />
      <footer className="footer">
        Independent prototype by <a href="https://akena.co">Akena</a> · Public
        onchain data · Not affiliated with Bleap.
      </footer>
    </div>
  )
}
