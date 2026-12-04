import { describe, expect, it } from "vitest"
import { fmtDuration, fmtEurCents, fmtPct, fmtSpan, fmtUsd } from "./format"

describe("format", () => {
  it("formats durations", () => {
    expect(fmtDuration(209 * 60)).toBe("3 h 29 min")
    expect(fmtDuration(3 * 3600)).toBe("3 h")
    expect(fmtDuration(19 * 60 + 20)).toBe("19 min")
    expect(fmtDuration(113)).toBe("113 s")
    expect(fmtDuration(52 * 3600 + 33 * 60)).toBe("52 h 33 min")
  })

  it("formats histogram bin bounds", () => {
    expect(
      [30, 60, 1800, 3600, 6 * 3600, 86_400, 90 * 86_400].map(fmtSpan),
    ).toEqual(["30 s", "1 min", "30 min", "1 h", "6 h", "1 d", "90 d"])
  })

  it("formats euro cents and shares", () => {
    expect(fmtEurCents(1199)).toBe("€11.99")
    expect(fmtPct(0.6412)).toBe("64 %")
    expect(fmtPct(0.0264, 2)).toBe("2.64 %")
  })

  it("formats USD", () => {
    expect(fmtUsd(541_000_000)).toBe("$5.41M")
    expect(fmtUsd(24_000_00)).toBe("$24k")
  })
})
