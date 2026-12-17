import { describe, expect, it } from 'vitest'
import { buyOffer, sellOffer, terminal } from '../test-utils/calcFixtures'
import { buildLocations, locationKeyOf, migrateTerminalId, sellOfferCounts } from './locations'
import type { Terminal } from './types'

// Lorville (city 5): the trade division and the admin office; CRU-L4 (station 8): two terminals
const city = (id: number, over: Partial<Terminal> = {}) =>
  terminal(id, {
    idSpaceStation: 0,
    idCity: 5,
    displayname: 'Lorville',
    cityName: 'Lorville',
    nickname: `N${id}`,
    ...over,
  })
const station = (id: number, over: Partial<Terminal> = {}) =>
  terminal(id, { idSpaceStation: 8, displayname: 'CRU-L4 Shallow Fields Station', ...over })
const outpost = (id: number) =>
  terminal(id, { idSpaceStation: 0, idOutpost: 70, displayname: 'Outpost', outpostName: 'Outpost' })
const bare = (id: number) => terminal(id, { idSpaceStation: 0, idCity: 0, idOutpost: 0 })

describe('locationKeyOf (SPEC §6.9)', () => {
  it('is the city, the station or the outpost, whichever the terminal has', () => {
    expect(locationKeyOf(city(1))).toBe('city:5')
    expect(locationKeyOf(station(2))).toBe('station:8')
    expect(locationKeyOf(outpost(3))).toBe('outpost:70')
  })

  it('falls back to the terminal itself when it has none of them', () => {
    expect(locationKeyOf(bare(9))).toBe('terminal:9')
  })
})

describe('buildLocations', () => {
  const terminals = [
    city(1),
    city(2),
    station(3),
    station(4),
    outpost(5),
    bare(6),
    city(7, { idCity: 6, displayname: 'Area18' }),
  ]

  it('groups terminals into one location per city, station or outpost', () => {
    const { locations, locationByKey } = buildLocations(terminals, null)
    expect(locations.map((l) => l.key).sort()).toEqual([
      'city:5',
      'city:6',
      'outpost:70',
      'station:8',
      'terminal:6',
    ])
    expect(locationByKey.get('city:5')?.terminals.map((t) => t.id)).toEqual([1, 2])
    expect(locationByKey.get('station:8')?.terminals.map((t) => t.id)).toEqual([3, 4])
    expect(locationByKey.get('terminal:6')?.terminals.map((t) => t.id)).toEqual([6])
  })

  it('takes kind, name and place from the first terminal', () => {
    const { locationByKey } = buildLocations(terminals, null)
    expect(locationByKey.get('city:5')).toMatchObject({
      kind: 'city',
      name: 'Lorville',
      starSystemName: 'Stanton',
    })
    expect(locationByKey.get('station:8')?.kind).toBe('station')
    expect(locationByKey.get('outpost:70')?.kind).toBe('outpost')
    expect(locationByKey.get('terminal:6')?.kind).toBe('other')
  })

  it('keeps safe loading: the same for every terminal of a location', () => {
    const unsafe = [outpost(5), { ...outpost(8), safeLoading: false }]
    const { locationByKey } = buildLocations(
      [{ ...unsafe[0], safeLoading: false }, unsafe[1]],
      null,
    )
    expect(locationByKey.get('outpost:70')?.safeLoading).toBe(false)
    expect(buildLocations([city(1)], null).locationByKey.get('city:5')?.safeLoading).toBe(true)
  })

  it('orders the terminals by how many commodities they buy from the player, then by id', () => {
    const offers = [
      buyOffer(1, 1, 100), // terminal 1 only sells to the player
      sellOffer(1, 2, 150), // terminal 2 buys three commodities
      sellOffer(2, 2, 150),
      sellOffer(3, 2, 150),
      sellOffer(1, 4, 150), // station 8: terminal 4 buys one, terminal 3 none
    ]
    const { locationByKey } = buildLocations(terminals, offers)
    expect(locationByKey.get('city:5')?.terminals.map((t) => t.id)).toEqual([2, 1])
    expect(locationByKey.get('station:8')?.terminals.map((t) => t.id)).toEqual([4, 3])
    // equal counts: the lower id first; no prices at all: by id
    expect(buildLocations(terminals, []).locationByKey.get('city:5')?.terminals[0].id).toBe(1)
    expect(sellOfferCounts(offers).get(2)).toBe(3)
  })

  it('leaves out unavailable and invisible terminals, and a location without terminals', () => {
    const list = [
      city(1, { isAvailableLive: false }),
      city(2),
      station(3, { isVisible: false }),
      station(4, { isAvailableLive: false }),
    ]
    const { locations, locationByKey, locationOfTerminal } = buildLocations(list, null)
    expect(locationByKey.get('city:5')?.terminals.map((t) => t.id)).toEqual([2])
    expect(locations.map((l) => l.key)).toEqual(['city:5']) // station:8 does not exist
    // the key of any terminal is still known, for the saved-route migration
    expect(locationOfTerminal.get(3)).toBe('station:8')
    // with "show unavailable terminals" everything is there
    const all = buildLocations(list, null, true)
    expect(all.locationByKey.get('city:5')?.terminals.map((t) => t.id)).toEqual([1, 2])
    expect(all.locationByKey.get('station:8')?.terminals.map((t) => t.id)).toEqual([3, 4])
  })

  it('is memoized per terminal list, offers and filter', () => {
    const offers = [sellOffer(1, 1, 100)]
    expect(buildLocations(terminals, offers)).toBe(buildLocations(terminals, offers))
    expect(buildLocations(terminals, offers)).not.toBe(buildLocations(terminals, offers, true))
    expect(buildLocations(terminals, offers)).not.toBe(buildLocations(terminals, [...offers]))
    expect(buildLocations(terminals, null)).not.toBe(buildLocations([...terminals], null))
  })
})

describe('migrateTerminalId', () => {
  it('maps a terminal id to its location, and an unknown one to terminal:<id>', () => {
    const { locationOfTerminal } = buildLocations([city(1), station(3)], null)
    expect(migrateTerminalId(1, locationOfTerminal)).toBe('city:5')
    expect(migrateTerminalId(3, locationOfTerminal)).toBe('station:8')
    expect(migrateTerminalId(999, locationOfTerminal)).toBe('terminal:999')
  })
})
