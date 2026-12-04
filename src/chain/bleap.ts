// Bleap's card settlement address on Arbitrum and the tokens it settles in.
// The address is the `bleap-card` recipient in DefiLlama's crypto-card adapter.
// It lives only here (the live tail needs it) and is never rendered.
import { type Hex, pad } from "viem"

export const SETTLEMENT: Hex = "0x476756c3d75a05757e3e8abad6736ea6ab14675f"

export const TRANSFER: Hex =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

/** The settlement address as a 32-byte topic. */
export const PAD: Hex = pad(SETTLEMENT)

export type Sym = "EURe" | "EURA" | "USDC" | "USDC.e" | "USDT" | "WETH"
export type Ccy = "EUR" | "USD" | "ETH"
export type Token = { sym: Sym; decimals: 6 | 18; ccy: Ccy }

export const TOKENS: Record<Hex, Token> = {
  "0x0c06ccf38114ddfc35e07427b9424adcca9f44f8": {
    sym: "EURe",
    decimals: 18,
    ccy: "EUR",
  },
  "0xfa5ed56a203466cbbc2430a43c66b9d8723528e7": {
    sym: "EURA",
    decimals: 18,
    ccy: "EUR",
  },
  "0xaf88d065e77c8cc2239327c5edb3a432268e5831": {
    sym: "USDC",
    decimals: 6,
    ccy: "USD",
  },
  "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8": {
    sym: "USDC.e",
    decimals: 6,
    ccy: "USD",
  },
  "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": {
    sym: "USDT",
    decimals: 6,
    ccy: "USD",
  },
  "0x82af49447d8a07e3bd95bd0d56f35241523fbab1": {
    sym: "WETH",
    decimals: 18,
    ccy: "ETH",
  },
}

export const tokenOf = (address: string): Token | undefined =>
  TOKENS[address.toLowerCase() as Hex]

/** A EUR stablecoin; any other stablecoin counts as USD. */
export const isEur = (address: string): boolean =>
  tokenOf(address)?.ccy === "EUR"

/** EUR or USD stablecoin (the pulse metric counts these debits). */
export const isStable = (address: string): boolean => {
  const t = tokenOf(address)
  return t !== undefined && t.ccy !== "ETH"
}
