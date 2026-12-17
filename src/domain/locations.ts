import type { PriceOffer, Terminal } from './types'

/** A city, space station or outpost with one or more commodity terminals (SPEC §6.9). */
export type LocationKind = 'city' | 'station' | 'outpost' | 'other'

export interface Location {
  /** `city:<id>`, `station:<id>`, `outpost:<id>`, or `terminal:<id>` for a terminal with none. */
  key: string
  kind: LocationKind
  /** In-game name: the `displayname` of the first terminal. */
  name: string
  /**
   * The terminals that pass the availability filter, the one that buys the most commodities from
   * the player first (so the trade division comes before the admin office), then by id.
   */
  terminals: Terminal[]
  starSystemName: string
  planetName: string
  moonName: string
  /** Safe for loading (§6.8): the same for every terminal of a location. */
  safeLoading: boolean
}

export interface LocationIndexes {
  /** Locations with at least one terminal under the availability filter, in a stable order. */
  locations: Location[]
  locationByKey: Map<string, Location>
  /** Every terminal id → its location key (the key does not depend on the availability filter). */
  locationOfTerminal: Map<number, string>
}

/** The location key of a terminal: its city, station or outpost, else the terminal itself. */
export function locationKeyOf(terminal: Terminal): string {
  if (terminal.idCity > 0) return `city:${terminal.idCity}`
  if (terminal.idSpaceStation > 0) return `station:${terminal.idSpaceStation}`
  if (terminal.idOutpost > 0) return `outpost:${terminal.idOutpost}`
  return `terminal:${terminal.id}`
}

function kindOf(terminal: Terminal): LocationKind {
  if (terminal.idCity > 0) return 'city'
  if (terminal.idSpaceStation > 0) return 'station'
  if (terminal.idOutpost > 0) return 'outpost'
  return 'other'
}

export const isAvailableTerminal = (t: Terminal) => t.isAvailableLive && t.isVisible

/** How many commodities each terminal buys from the player (sell offers), for the part order. */
export function sellOfferCounts(offers: readonly PriceOffer[] | null): Map<number, number> {
  const counts = new Map<number, number>()
  for (const o of offers ?? []) {
    if (o.priceSell > 0) counts.set(o.terminalId, (counts.get(o.terminalId) ?? 0) + 1)
  }
  return counts
}

const cache = new WeakMap<
  Terminal[],
  Map<PriceOffer[] | null, { all?: LocationIndexes; available?: LocationIndexes }>
>()

/**
 * Group the commodity terminals into locations (§6.9). With `includeUnavailable` off (the
 * default) only terminals that are `is_available_live && is_visible` count, and a location
 * without any such terminal does not exist. `offers` only orders the terminals of a location
 * (most sell offers first, then id): without prices the order is by id. Memoized on the
 * identity of `terminals` and `offers`.
 */
export function buildLocations(
  terminals: Terminal[],
  offers: PriceOffer[] | null,
  includeUnavailable = false,
): LocationIndexes {
  let byOffers = cache.get(terminals)
  if (!byOffers) cache.set(terminals, (byOffers = new Map()))
  let slot = byOffers.get(offers)
  if (!slot) byOffers.set(offers, (slot = {}))
  const cached = includeUnavailable ? slot.all : slot.available
  if (cached) return cached

  const counts = sellOfferCounts(offers)
  const locationOfTerminal = new Map<number, string>()
  const groups = new Map<string, Terminal[]>()
  for (const t of terminals) {
    const key = locationKeyOf(t)
    locationOfTerminal.set(t.id, key)
    if (!includeUnavailable && !isAvailableTerminal(t)) continue
    const group = groups.get(key)
    if (group) group.push(t)
    else groups.set(key, [t])
  }
  const locations: Location[] = []
  for (const [key, group] of groups) {
    group.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.id - b.id)
    const first = group[0]
    locations.push({
      key,
      kind: kindOf(first),
      name: first.displayname || first.name,
      terminals: group,
      starSystemName: first.starSystemName,
      planetName: first.planetName,
      moonName: first.moonName,
      safeLoading: first.safeLoading,
    })
  }
  locations.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
  const indexes: LocationIndexes = {
    locations,
    locationByKey: new Map(locations.map((l) => [l.key, l])),
    locationOfTerminal,
  }
  if (includeUnavailable) slot.all = indexes
  else slot.available = indexes
  return indexes
}

/** A saved route entry that is a bare terminal id (before revision 19) → its location key. */
export function migrateTerminalId(id: number, locationOfTerminal: ReadonlyMap<number, string>) {
  return locationOfTerminal.get(id) ?? `terminal:${id}`
}
