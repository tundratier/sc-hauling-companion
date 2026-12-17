import type { LocationIndexes } from '../domain/locations'
import type { Commodity, PriceOffer, Terminal } from '../domain/types'

/**
 * The offers of a location (SPEC §6.9): for each commodity the best one over the location's
 * terminals. Each offer keeps its `terminalId`, so everything per terminal (box sizes, elevator
 * cap, price age, inventory) still reads the terminal that really sells or buys.
 */
export interface PriceIndexes {
  /** Best buy offer (player buys) per commodity at a location, keyed by location key. */
  buyOffers: Map<string, PriceOffer[]>
  /** Best sell offer (player sells) per commodity at a location, keyed by location key. */
  sellOffers: Map<string, Map<number, PriceOffer>>
}

export interface StaticIndexes {
  commodityById: Map<number, Commodity>
  terminalById: Map<number, Terminal>
}

const priceCache = new WeakMap<PriceOffer[], WeakMap<LocationIndexes, PriceIndexes>>()
const staticCache = new WeakMap<Terminal[], Map<Commodity[], StaticIndexes>>()

/** Ties: the newer `date_modified` wins, then the lower terminal id. */
const newerOrLower = (a: PriceOffer, b: PriceOffer) =>
  a.dateModified !== b.dateModified ? a.dateModified > b.dateModified : a.terminalId < b.terminalId

/** Built once per dataset load: memoized on the identity of the offers and the locations. */
export function buildPriceIndexes(offers: PriceOffer[], locations: LocationIndexes): PriceIndexes {
  let byLocations = priceCache.get(offers)
  if (!byLocations) priceCache.set(offers, (byLocations = new WeakMap()))
  const cached = byLocations.get(locations)
  if (cached) return cached

  // only terminals the location index knows (availability filter) take part
  const included = new Set<number>()
  for (const location of locations.locations) for (const t of location.terminals) included.add(t.id)

  const bestBuy = new Map<string, Map<number, PriceOffer>>()
  const sellOffers = new Map<string, Map<number, PriceOffer>>()
  for (const offer of offers) {
    if (!included.has(offer.terminalId)) continue
    const key = locations.locationOfTerminal.get(offer.terminalId)
    if (key === undefined) continue
    if (offer.priceBuy > 0) {
      let byCommodity = bestBuy.get(key)
      if (!byCommodity) bestBuy.set(key, (byCommodity = new Map()))
      const current = byCommodity.get(offer.commodityId)
      // the lowest price_buy
      if (
        !current ||
        offer.priceBuy < current.priceBuy ||
        (offer.priceBuy === current.priceBuy && newerOrLower(offer, current))
      ) {
        byCommodity.set(offer.commodityId, offer)
      }
    }
    if (offer.priceSell > 0) {
      let byCommodity = sellOffers.get(key)
      if (!byCommodity) sellOffers.set(key, (byCommodity = new Map()))
      const current = byCommodity.get(offer.commodityId)
      // the highest price_sell
      if (
        !current ||
        offer.priceSell > current.priceSell ||
        (offer.priceSell === current.priceSell && newerOrLower(offer, current))
      ) {
        byCommodity.set(offer.commodityId, offer)
      }
    }
  }
  const buyOffers = new Map<string, PriceOffer[]>()
  for (const [key, byCommodity] of bestBuy) buyOffers.set(key, [...byCommodity.values()])
  const indexes = { buyOffers, sellOffers }
  byLocations.set(locations, indexes)
  return indexes
}

export function buildStaticIndexes(commodities: Commodity[], terminals: Terminal[]): StaticIndexes {
  let byCommodities = staticCache.get(terminals)
  const cached = byCommodities?.get(commodities)
  if (cached) return cached
  const indexes: StaticIndexes = {
    commodityById: new Map(commodities.map((c) => [c.id, c])),
    terminalById: new Map(terminals.map((t) => [t.id, t])),
  }
  if (!byCommodities) staticCache.set(terminals, (byCommodities = new Map()))
  byCommodities.set(commodities, indexes)
  return indexes
}
