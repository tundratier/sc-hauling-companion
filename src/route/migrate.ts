import { migrateTerminalId } from '../domain/locations'
import type { StopOrigin } from './suggest/types'

/**
 * A route saved before revision 19 held terminal ids; stops are location keys now (SPEC §6.9).
 * Every id becomes the key of its terminal's location (an id the data doesn't know becomes
 * `terminal:<id>`, which shows as an unknown stop). Adjacent stops that end up as the same
 * location merge into one — a route `TDD Area 18 → Area 18 IO Tower` becomes one Area18 stop —
 * and the merged stop is `fixed` if either was. `merged` tells whether the list got shorter
 * (the trip resets then, as for any route edit; otherwise stop indices are unchanged).
 */
export function migrateRoute(
  stops: readonly number[],
  origins: readonly StopOrigin[],
  locationOfTerminal: ReadonlyMap<number, string>,
): { stops: string[]; origins: StopOrigin[]; merged: boolean } {
  const keys: string[] = []
  const outOrigins: StopOrigin[] = []
  stops.forEach((id, i) => {
    const key = migrateTerminalId(id, locationOfTerminal)
    const origin: StopOrigin = origins[i] === 'dynamic' ? 'dynamic' : 'fixed'
    if (keys.length > 0 && keys[keys.length - 1] === key) {
      if (origin === 'fixed') outOrigins[outOrigins.length - 1] = 'fixed'
      return
    }
    keys.push(key)
    outOrigins.push(origin)
  })
  return { stops: keys, origins: outOrigins, merged: keys.length < stops.length }
}
