import { describe, expect, it } from "vitest"
import { parseEcbCsv, usdCents } from "./fx"

const CSV = `KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS,TITLE
EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-11-20,1.099,A,"ECB reference exchange rate, US dollar/Euro"
EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-11-24,1.0963,A,"x, y"
`

describe("fx", () => {
  const rates = parseEcbCsv(CSV)

  it("parses TIME_PERIOD,OBS_VALUE rows", () => {
    expect(rates.get("2026-11-24")).toBe(1.0963)
    expect(rates.size).toBe(2)
  })

  it("rejects a malformed row", () => {
    expect(() => parseEcbCsv(CSV.replace("1.0963", "n/a"))).toThrow()
  })

  it("uses Friday's rate on Saturday", () => {
    // 10 EURe (18 decimals) on Sat 21 Nov at Fri 20 Nov's 1.099
    expect(usdCents("EUR", 10n * 10n ** 18n, 18, "2026-11-21", rates)).toBe(
      1099,
    )
  })

  it("passes USD through and throws before the first rate", () => {
    expect(usdCents("USD", 13_650_000n, 6, "2020-01-01", rates)).toBe(1365)
    expect(() => usdCents("EUR", 1n, 18, "2026-11-19", rates)).toThrow()
  })
})
