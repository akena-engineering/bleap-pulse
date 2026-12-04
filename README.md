<p align="center">
  <img src="docs/header.svg" alt="Bleap Pulse: Bleap's card debits on Arbitrum, minute by minute, from public chain data" width="100%" />
</p>

One page that reads Bleap's card as a heartbeat, from public chain data only. Every Bleap card payment is a debit from the cardholder's smart wallet to one settlement address on Arbitrum, so the chain carries a minute-by-minute pulse of the card. The page checks every minute against the same hour of the week and finds 7 slowdowns in card debits on-chain over the last 12 months: on Saturday 24 October 2026, 131 debits came in against 2,595 a week before.

## Demo

[![Watch the demo](docs/demo-poster.jpg)](docs/demo.mp4)

[Watch the demo (1.5 min, mp4, narrated)](docs/demo.mp4)

## How it works

A card payment is one ERC-4337 user operation: the cardholder's Kernel smart account runs `transfer(settlement, amount)` in EURe, EURA, USDC or USDT. Declines and authorisations happen off-chain, so on-chain they show only as silence or as money coming back.

1. **Index:** every ERC-20 `Transfer` into and out of the settlement address, from the keyless Tenderly Arbitrum gateway (`scripts/index.ts`). Counterparties that are Kernel smart accounts are card wallets (`scripts/senders.ts`).
2. **Detect** (`src/core/`): each minute against the band of the same UTC hour over the previous 4 weeks.

   ```ts
   flatline = silence >= 10 min && expected >= 20   // debits
   rateDrop = hour < 0.4 × expected && expected >= 60
   ```

   Signals under 4 h apart form one episode; an hour above 2× expected right after it is a catch-up burst. All thresholds are in `src/core/thresholds.ts`.
3. **Classify flows** (inferred from amounts and timing): a debit followed within 10 min by the other currency back to the same wallet is a conversion; the exact amount of an earlier debit going back is a refund, and within 60 min a bounce. Over the last 30 days card spend was 64 % of gross inflow.

`pnpm aggregate` writes anonymous snapshots to `public/data/` (counts and totals only; `assertNoIdentifiers` blocks any address or hash). In the browser, a live tail polls the chain every 30 s; `?intro` opens the step-through intro and `?window=2026-06-13T1636` opens an episode.

## Run

```bash
pnpm install
pnpm dev                                       # http://localhost:5173
pnpm typecheck && pnpm lint && pnpm test
pnpm index --from 2024-10-24 --to 2025-06-30   # backfill into cache/ (gitignored: it holds addresses)
pnpm index --from 2026-11-01                   # refresh to the chain head
pnpm senders && pnpm aggregate                 # classify counterparties, rebuild public/data
```

## Not yet

- Ethereum, Polygon and Base (Arbitrum carries ≈ 99 % of card debits)
- Alert delivery (a Slack webhook) and an agent-readable `pulse.json`
- Bleap's own labels for flows: conversions, refunds, credits and sweeps are inferred

---

Built by [Akena](https://akena.co). Independent tool, not affiliated with Bleap.
