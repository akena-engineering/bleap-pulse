// Canvas and SVG colours. Mirrors the :root tokens in styles.css (canvas can't
// read CSS variables); change both together.

/** "#rrggbb" at opacity `a`, as an rgba() string. */
export function alpha(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

const BASE = {
  glass: "#000000",
  ink: "#ffffff",
  trace: "#ffffff",
  muted: "#898989",
  /** The ECG paper's grid lines, before opacity. */
  paper: "#ffffff",
  eur: "#2f7bff",
  eura: "#8d54ff",
  usd: "#34c77b",
  amber: "#ffb547",
  /** Dark text and fills that sit on amber (the flatline chip). */
  amberInk: "#3a2a0d",
  /** Inferred, secondary flows: conversions, bounces. */
  steel: "#8c8c8c",
  /** Non-card flows: inflow from elsewhere, sweeps. */
  slate: "#3d3d3d",
  /** Credits back to card wallets and refund lag. */
  violet: "#b08cff",
  /** Bleap card face: lime to aqua. */
  cardFrom: "#a8d86a",
  cardTo: "#9fe0dc",
  /** Ink on the card face. */
  cardInk: "#0b1a12",
  white: "#ffffff",
  /** The blue glow behind Bleap's hero and CTA. */
  glow: "#2478f4",
}

export const COLORS = {
  ...BASE,
  grid: alpha(BASE.paper, 0.045),
  gridMajor: alpha(BASE.paper, 0.09),
  amberWash: alpha(BASE.amber, 0.14),
}
