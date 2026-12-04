import { HOUR } from "../core/day"
import { FLOW_DAYS } from "../data/snapshot"
import { fmtCount, fmtStamp } from "./format"
import type { Model } from "./model"

export default function Methodology({ model }: { model: Model }) {
  const { meta } = model
  const t = meta.thresholds
  return (
    <details className="method" id="method">
      <summary>Methodology</summary>
      <div className="method-grid">
        <div>
          <h3>How a card payment looks on-chain</h3>
          <p>
            Each Bleap card payment is an ERC-4337 user operation: a bundler
            calls EntryPoint v0.7, and the cardholder's Kernel v3.1 smart
            account transfers EURe, EURA, USDC or USDT to one settlement address
            on Arbitrum: the <code>bleap-card</code> recipient listed in
            DefiLlama's crypto-card adapter. One user operation is one debit.
          </p>
          <h3>Card wallet test</h3>
          <p>
            A counterparty is a card wallet when its runtime code is the 61-byte
            ERC-1967 proxy that Kernel accounts deploy. Wallets with no code,
            and other contracts, are non-card.
          </p>
          <h3>Flow classification (all inferred)</h3>
          <ul>
            <li>
              Conversion: a debit followed within{" "}
              {(t.CONVERSION_WINDOW_SEC ?? 0) / 60} min by a transfer of the
              other currency back to the same wallet. Neither leg counts as card
              spend.
            </li>
            <li>Card spend: any other stablecoin debit from a card wallet.</li>
            <li>
              Refund: the exact token and amount of an earlier debit sent back
              to that wallet, matched to the latest unmatched debit, over all
              history. Bounce: a refund within {(t.BOUNCE_MAX_SEC ?? 0) / 60}{" "}
              min.
            </li>
            <li>
              Other credits: any other transfer to a card wallet. Sweeps:
              transfers to non-card addresses.
            </li>
          </ul>
          <h3>What the chain cannot show</h3>
          <p>
            Card authorisations, declines, Mastercard clearing and merchant
            payouts happen off-chain. Whether a quiet stretch means declined
            cards or deferred debits cannot be told from the chain. A catch-up
            burst afterwards suggests deferred debits.
          </p>
        </div>
        <div>
          <h3>The pulse and its band</h3>
          <p>
            The pulse counts every stablecoin debit into the settlement address
            per minute (the live tail cannot tell conversions apart in real
            time). The band for an hour is the median, minimum and maximum of
            the same UTC hour-of-week over the previous {t.BAND_WEEKS} weeks;
            missing hours count as zero.
          </p>
          <h3>Rules (demo objectives, not Bleap's targets)</h3>
          <ul>
            <li>
              Flatline: no debit for at least{" "}
              {(t.FLATLINE_MIN_SILENCE_SEC ?? 0) / 60} min while the band
              expected at least {t.FLATLINE_EXPECTED} debits (Poisson chance of
              zero ≈ 2 × 10⁻⁹). It fires when both are true.
            </li>
            <li>
              Rate drop: an hour under {(t.RATE_DROP_RATIO ?? 0) * 100} % of its
              expected count, when at least {t.RATE_DROP_MIN_EXPECTED} were
              expected.
            </li>
            <li>
              Signals under {(t.EPISODE_MERGE_SEC ?? 0) / HOUR} h apart form one
              episode. A catch-up burst is the hour the episode ends, or the
              next, above {t.CATCH_UP_RATIO}× expected.
            </li>
          </ul>
          <h3>Coverage and sources</h3>
          <p>
            {meta.coverage} Indexed through block{" "}
            {fmtCount(meta.indexedThrough.block)} (
            {fmtStamp(meta.indexedThrough.ts)}), from the first debit on{" "}
            {fmtStamp(meta.firstDebit)}. Keyless public RPC (Tenderly public
            gateway; arb1 as fallback). USD values: {meta.fxSource}. No Bleap
            API, no accounts, no keys.
          </p>
          <h3>Privacy</h3>
          <p>
            {`The page ships counts per minute and per hour, and amounts only as ${FLOW_DAYS}-day totals and histograms. No wallet address or transaction hash is published. The live tail reduces fresh logs to per-minute counts in the browser.`}
          </p>
        </div>
      </div>
    </details>
  )
}
