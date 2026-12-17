import { useEffect, useMemo } from 'react'
import { buildLocations, type LocationIndexes } from '../domain/locations'
import { useAppStore } from '../state/useAppStore'
import { useDataStore } from '../state/useDataStore'

/**
 * The locations of the loaded terminals (SPEC §6.9), under the "show unavailable terminals"
 * toggle. The prices, when loaded, only order the terminals of a location. Null until the static
 * data is there.
 */
export function useLocations(): LocationIndexes | null {
  const terminals = useDataStore((s) => s.staticData?.data.terminals)
  const offers = useDataStore((s) => s.prices?.data.offers ?? null)
  const includeUnavailable = useAppStore((s) => s.showUnavailableTerminals)
  return useMemo(
    () => (terminals ? buildLocations(terminals, offers, includeUnavailable) : null),
    [terminals, offers, includeUnavailable],
  )
}

/**
 * A route saved with terminal ids (before revision 19) becomes a route of locations as soon as
 * the static data is loaded (SPEC §6.9). The key of a location does not depend on the
 * availability toggle, so the toggle is ignored here.
 */
export function useAdoptLegacyRoute(): void {
  const terminals = useDataStore((s) => s.staticData?.data.terminals)
  const pending = useAppStore((s) => s.legacyRoute !== null)
  const adopt = useAppStore((s) => s.adoptLegacyRoute)
  useEffect(() => {
    if (!terminals || !pending) return
    adopt(buildLocations(terminals, null, true).locationOfTerminal)
  }, [terminals, pending, adopt])
}
