// ECB USD/EUR reference rates (keyless data API), cached in cache/ecb.csv.
// Refetched when the cache is older than a day.
import { existsSync, readFileSync, statSync } from "node:fs"
import { parseEcbCsv, type Rates } from "../src/core/fx"
import { writeAtomic } from "./cache"

const PATH = "cache/ecb.csv"
const URL_ =
  "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?startPeriod=2024-10-01&format=csvdata"

export async function loadRates(): Promise<Rates> {
  const fresh =
    existsSync(PATH) && Date.now() - statSync(PATH).mtimeMs < 86_400_000
  if (!fresh) {
    const res = await fetch(URL_, { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`ECB ${res.status}`)
    const csv = await res.text()
    parseEcbCsv(csv) // validate before caching
    writeAtomic(PATH, csv)
  }
  return parseEcbCsv(readFileSync(PATH, "utf8"))
}
