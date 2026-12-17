import { locationShortName } from '../domain/terminalDisplay'
import type { Location } from '../domain/locations'
import type { Terminal } from '../domain/types'

/** Short terminal name for route summaries and option lines: nickname, then displayname. */
export const shortName = (terminal: Terminal | undefined, id?: number): string =>
  terminal?.nickname || terminal?.displayname || `#${id ?? '?'}`

/**
 * What a stop is called in a reminder or an option line: the nickname of the terminal when it
 * belongs to the stop's location (at a merged location that names the counter), else the
 * location's short name (SPEC §7.5).
 */
export function stopName(
  stopKey: string | undefined,
  terminalId: number | undefined,
  terminalById: Map<number, Terminal>,
  locationByKey: Map<string, Location>,
): string {
  const location = stopKey === undefined ? undefined : locationByKey.get(stopKey)
  const terminal = terminalId === undefined ? undefined : terminalById.get(terminalId)
  if (terminal && location?.terminals.some((t) => t.id === terminal.id)) {
    return shortName(terminal, terminal.id)
  }
  return locationShortName(location, stopKey)
}
