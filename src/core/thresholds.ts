// Detection and classification thresholds. All are demo objectives, chosen
// on the history in the cache, not Bleap's own targets.
import { HOUR } from "./day"

/** Weeks of the same hour-of-week that form the expected band. */
export const BAND_WEEKS = 4
/** A silence fires once this many debits were expected and none came. */
export const FLATLINE_EXPECTED = 20
/** …and it lasted at least this long. */
export const FLATLINE_MIN_SILENCE_SEC = 600
/** An hour is a rate drop below this share of its expected count… */
export const RATE_DROP_RATIO = 0.4
/** …when at least this many debits were expected. */
export const RATE_DROP_MIN_EXPECTED = 60
/** Signals closer than this merge into one episode. */
export const EPISODE_MERGE_SEC = 4 * HOUR
/** The hour after an episode is a catch-up burst above this × expected. */
export const CATCH_UP_RATIO = 2
/** An outbound different currency within this window is a conversion leg. */
export const CONVERSION_WINDOW_SEC = 600
/** A refund this soon after its debit is a bounce. */
export const BOUNCE_MAX_SEC = HOUR
/** A day is a bounce spike above this × the trailing median rate… */
export const BOUNCE_SPIKE_RATIO = 3
/** …with at least this many bounces… */
export const BOUNCE_SPIKE_MIN = 20
/** …over this many days before it… */
export const BOUNCE_SPIKE_LOOKBACK_DAYS = 14
/** …once this many days of history exist. */
export const BOUNCE_SPIKE_WARMUP_DAYS = 7

export const THRESHOLDS = {
  BAND_WEEKS,
  FLATLINE_EXPECTED,
  FLATLINE_MIN_SILENCE_SEC,
  RATE_DROP_RATIO,
  RATE_DROP_MIN_EXPECTED,
  EPISODE_MERGE_SEC,
  CATCH_UP_RATIO,
  CONVERSION_WINDOW_SEC,
  BOUNCE_MAX_SEC,
  BOUNCE_SPIKE_RATIO,
  BOUNCE_SPIKE_MIN,
  BOUNCE_SPIKE_LOOKBACK_DAYS,
  BOUNCE_SPIKE_WARMUP_DAYS,
}
