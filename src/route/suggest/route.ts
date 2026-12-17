import type { AcceptedStop, StopOrigin } from './types'

/**
 * Split a route into its fixed stops and the accepted dynamic stops with the fixed stop each one
 * follows (§6.7). `origins` is parallel to `stops`; a missing entry counts as `fixed`.
 */
export function splitRoute(
  stops: readonly string[],
  origins: readonly StopOrigin[],
): { fixed: string[]; accepted: AcceptedStop[] } {
  const fixed: string[] = []
  const accepted: AcceptedStop[] = []
  stops.forEach((locationKey, i) => {
    if (origins[i] === 'dynamic') accepted.push({ locationKey, afterFixed: fixed.length - 1 })
    else fixed.push(locationKey)
  })
  return { fixed, accepted }
}
