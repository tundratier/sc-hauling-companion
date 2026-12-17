import { describe, expect, it, vi } from 'vitest'
import commodities from '../__fixtures__/commodities.json'
import pricesAll from '../__fixtures__/pricesAll.json'
import terminals from '../__fixtures__/terminals.json'
import { buildLocations } from '../domain/locations'
import type { PriceOffer } from '../domain/types'
import { DAY, NOW, buyOffer, sellOffer, terminal } from '../test-utils/calcFixtures'
import { buildPriceIndexes, buildStaticIndexes } from './indexes'
import { mapCommodities, mapPrices, mapTerminals } from './mappers'

vi.spyOn(console, 'warn').mockImplementation(() => {})
const offers = mapPrices(pricesAll.data)
const terminalList = mapTerminals(terminals.data)
const locations = buildLocations(terminalList, offers)

describe('buildPriceIndexes', () => {
  const { buyOffers, sellOffers } = buildPriceIndexes(offers, locations)

  it('indexes buy offers per location', () => {
    expect(buyOffers.get('station:7')?.map((o) => o.commodityId)).toEqual([1])
    expect(buyOffers.get('station:15')?.map((o) => o.commodityId)).toEqual([4])
    expect(buyOffers.has('city:5')).toBe(false)
  })

  it('indexes sell offers per location and commodity, keeping the terminal of each offer', () => {
    expect(sellOffers.get('city:5')?.get(1)?.priceSell).toBe(3315)
    expect(sellOffers.get('city:5')?.get(1)?.terminalId).toBe(11)
    expect(sellOffers.get('station:7')).toBeUndefined()
  })

  it('is memoized per dataset and per location index', () => {
    expect(buildPriceIndexes(offers, locations)).toBe(buildPriceIndexes(offers, locations))
    expect(buildPriceIndexes([...offers], locations)).not.toBe(buildPriceIndexes(offers, locations))
    expect(buildPriceIndexes(offers, buildLocations(terminalList, offers, true))).not.toBe(
      buildPriceIndexes(offers, locations),
    )
  })
})

describe('buildStaticIndexes', () => {
  const c = mapCommodities(commodities.data)
  const t = terminalList

  it('indexes by id and memoizes', () => {
    const idx = buildStaticIndexes(c, t)
    expect(idx.commodityById.get(1)?.name).toBe('Agricium')
    expect(idx.terminalById.get(12)?.name).toBe('Admin - Area 18')
    expect(buildStaticIndexes(c, t)).toBe(idx)
  })

  it('rebuilds when a dataset changes', () => {
    expect(buildStaticIndexes([...c], t)).not.toBe(buildStaticIndexes(c, t))
  })
})

describe('best offer per commodity at a location (SPEC §6.9)', () => {
  // Lorville: two terminals offering the same commodity
  const lorville = [
    terminal(1, { idSpaceStation: 0, idCity: 5 }),
    terminal(2, { idSpaceStation: 0, idCity: 5 }),
    terminal(3, { idSpaceStation: 0, idCity: 5, isAvailableLive: false }),
  ]
  const index = (list: PriceOffer[], includeUnavailable = false) =>
    buildPriceIndexes(list, buildLocations(lorville, list, includeUnavailable))
  const buy = (idx: ReturnType<typeof index>) => idx.buyOffers.get('city:5')?.[0]
  const sell = (idx: ReturnType<typeof index>) => idx.sellOffers.get('city:5')?.get(1)

  it('buys at the lowest price_buy and sells at the highest price_sell', () => {
    const idx = index([
      buyOffer(1, 1, 120),
      buyOffer(1, 2, 100),
      sellOffer(1, 1, 150),
      sellOffer(1, 2, 170),
    ])
    expect(idx.buyOffers.get('city:5')).toHaveLength(1)
    expect(buy(idx)).toMatchObject({ terminalId: 2, priceBuy: 100 })
    expect(sell(idx)).toMatchObject({ terminalId: 2, priceSell: 170 })
  })

  it('breaks a tie by the newer date_modified, then the lower terminal id', () => {
    const newer = index([
      buyOffer(1, 1, 100, { dateModified: NOW - 2 * DAY }),
      buyOffer(1, 2, 100, { dateModified: NOW - DAY }),
      sellOffer(1, 1, 150, { dateModified: NOW - DAY }),
      sellOffer(1, 2, 150, { dateModified: NOW - 2 * DAY }),
    ])
    expect(buy(newer)?.terminalId).toBe(2)
    expect(sell(newer)?.terminalId).toBe(1)
    const sameAge = index([
      buyOffer(1, 2, 100),
      buyOffer(1, 1, 100),
      sellOffer(1, 2, 150),
      sellOffer(1, 1, 150),
    ])
    expect(buy(sameAge)?.terminalId).toBe(1)
    expect(sell(sameAge)?.terminalId).toBe(1)
  })

  it('picks per commodity: each terminal can win a different one', () => {
    const idx = index([
      buyOffer(1, 1, 100),
      buyOffer(2, 2, 50),
      sellOffer(3, 1, 10),
      sellOffer(3, 2, 20),
    ])
    expect(idx.buyOffers.get('city:5')?.map((o) => [o.commodityId, o.terminalId])).toEqual([
      [1, 1],
      [2, 2],
    ])
  })

  it('ignores the offers of a terminal the availability filter leaves out', () => {
    const both = [buyOffer(1, 1, 120), buyOffer(1, 3, 90)]
    expect(buy(index(both))).toMatchObject({ terminalId: 1, priceBuy: 120 })
    expect(buy(index(both, true))).toMatchObject({ terminalId: 3, priceBuy: 90 })
  })
})
