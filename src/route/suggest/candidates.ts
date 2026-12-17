import type { CalcData } from '../../calc'
import { isAvailableTerminal, type Location } from '../../domain/locations'
import type { MapIndexes } from './map'

/**
 * Locations that may become dynamic stops (§6.7, §6.9): available and visible, with a node in
 * the terminal map, not a city, in a star system the fixed stops already use, not already a stop
 * of the route, not dismissed, and with at least one buy or sell offer of an eligible commodity.
 * With `safeLoadingOnly` also safe for loading (§6.8). Sorted by key (the search is
 * deterministic).
 */
export function candidateLocations(
  locations: Location[],
  routeKeys: string[],
  dismissed: string[],
  map: MapIndexes,
  data: CalcData,
  safeLoadingOnly = false,
): Location[] {
  const systems = new Set<number>()
  for (const key of routeKeys) {
    const location = data.locationByKey.get(key)
    const node = location && map.nodeOfLocation(location)
    if (node) systems.add(map.systemOf(node))
  }
  const excluded = new Set([...routeKeys, ...dismissed])
  const eligible = (commodityId: number) => {
    const c = data.commodityById.get(commodityId)
    return !!c && !c.isRaw && c.isAvailableLive
  }
  const hasOffer = (key: string) =>
    (data.buyOffers.get(key)?.some((o) => eligible(o.commodityId)) ?? false) ||
    [...(data.sellOffers.get(key)?.keys() ?? [])].some(eligible)

  return locations
    .filter((l) => {
      if (l.kind === 'city' || !l.terminals.some(isAvailableTerminal)) return false
      if (excluded.has(l.key)) return false
      if (safeLoadingOnly && !l.safeLoading) return false
      const node = map.nodeOfLocation(l)
      return !!node && systems.has(map.systemOf(node)) && hasOffer(l.key)
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}
