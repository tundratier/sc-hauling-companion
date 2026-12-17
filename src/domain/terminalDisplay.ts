import type { Location } from './locations'
import { normalize } from './search'
import type { Terminal } from './types'

export interface TerminalDisplay {
  /** `displayname` (falls back to `name`). */
  primary: string
  /** name (only if it adds information) · planet · moon · system; '' when there is nothing. */
  secondary: string
}

const compact = (normalized: string) => normalized.replaceAll(' ', '')

/**
 * Two-line terminal label used in the route rows, the autocomplete results and TRADES.
 * The secondary line joins `name`, `planet_name`, `moon_name` and `star_system_name`, skipping
 * empty parts and any part that equals, or is contained in, the primary line or an earlier
 * part (so `HDMS-Hahn` shows `Hurston · Magda · Stanton`, not `HDMS-Hahn · Stanton`).
 */
export function terminalDisplay(terminal: Terminal): TerminalDisplay {
  return display(terminal.displayname || terminal.name, [
    terminal.name,
    terminal.planetName,
    terminal.moonName,
    terminal.starSystemName,
  ])
}

/**
 * The same two lines for a location (§7.4). A single-terminal location reads exactly like its
 * terminal; for several terminals the first part of the secondary line is their nicknames
 * joined with ` + ` (`TDD Area 18 + Area 18 IO Tower · ArcCorp · Stanton`).
 */
export function locationDisplay(location: Location): TerminalDisplay {
  const [first] = location.terminals
  if (location.terminals.length === 1 && first) return terminalDisplay(first)
  return display(location.name, [
    location.terminals.map((t) => t.nickname || t.displayname || t.name).join(' + '),
    location.planetName,
    location.moonName,
    location.starSystemName,
  ])
}

/** A location's short name for route summaries and option lines: the terminal's, or its own. */
export function locationShortName(location: Location | undefined, key?: string): string {
  if (!location) return key ? unknownStop(key) : '?'
  const [first] = location.terminals
  return location.terminals.length === 1 && first
    ? first.nickname || first.displayname || location.name
    : location.name
}

/** What an unknown stop (a key the current data doesn't know) is called. */
export const unknownStop = (key: string) => `Unknown stop (${key})`

function display(primary: string, candidates: string[]): TerminalDisplay {
  const seen = [normalize(primary)]
  const parts: string[] = []
  for (const part of candidates) {
    if (!part) continue
    const n = normalize(part)
    if (!n) continue
    const redundant = seen.some((s) => s.includes(n) || compact(s).includes(compact(n)))
    if (redundant) continue
    parts.push(part)
    seen.push(n)
  }
  return { primary, secondary: parts.join(' · ') }
}
