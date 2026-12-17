import { buildPriceIndexes, buildStaticIndexes } from '../../api/indexes'
import { buildLocations } from '../../domain/locations'
import type { Commodity, PriceOffer, Terminal } from '../../domain/types'
import type { TerminalMapData } from '../../domain/terminalMap'
import { buildMapIndexes } from './map'
import { suggestStops } from './search'
import type { SuggestOutcome, SuggestRequest } from './types'

/** Everything one search needs, as plain structured-cloneable data (it crosses to a worker). */
export interface SuggestJob {
  request: SuggestRequest
  terminals: Terminal[]
  commodities: Commodity[]
  offers: PriceOffer[]
  map: TerminalMapData
  /** "Show unavailable terminals" (§7.4): which terminals the locations are made of. */
  includeUnavailable: boolean
}

/** Build the lookup tables and search. Used by the worker and by the inline fallback. */
export function runSuggest(job: SuggestJob): SuggestOutcome {
  const locations = buildLocations(job.terminals, job.offers, job.includeUnavailable)
  return suggestStops(job.request, {
    data: {
      ...buildStaticIndexes(job.commodities, job.terminals),
      ...locations,
      ...buildPriceIndexes(job.offers, locations),
    },
    map: buildMapIndexes(job.map),
  })
}

export interface WorkerRequest {
  id: number
  job: SuggestJob
}

export interface WorkerResponse {
  id: number
  outcome: SuggestOutcome
}
