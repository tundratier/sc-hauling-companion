import { beforeEach, describe, expect, it } from 'vitest'
import { fixtureStatic } from '../test-utils/staticData'
import {
  MAX_STOPS,
  STORAGE_KEY,
  clampFreeScu,
  defaultMaxBox,
  normalizeBoxRange,
  useAppStore,
} from './useAppStore'

const { vehicles } = fixtureStatic().data
const vehicle = (id: number) => vehicles.find((v) => v.id === id)!

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('ship selection', () => {
  it('sets free SCU to the ship capacity and max box to its largest accepted size', () => {
    useAppStore.getState().selectVehicle(vehicle(100))
    expect(useAppStore.getState()).toMatchObject({
      vehicleId: 100,
      freeScu: 46,
      boxMin: 4,
      boxMax: 16,
    })
  })

  it('preselects 32 when the ship box sizes are unknown', () => {
    useAppStore.getState().selectVehicle(vehicle(104))
    expect(useAppStore.getState()).toMatchObject({ freeScu: 288, boxMin: 4, boxMax: 32 })
    expect(defaultMaxBox(vehicle(104))).toBe(32)
    expect(defaultMaxBox(null)).toBe(32)
  })

  it('clears the ship', () => {
    useAppStore.getState().selectVehicle(vehicle(100))
    useAppStore.getState().selectVehicle(null)
    expect(useAppStore.getState()).toMatchObject({ vehicleId: null, boxMin: 4, boxMax: 32 })
  })
})

describe('free SCU', () => {
  it('clamps to 1…ship SCU, or 1…100,000 without a ship', () => {
    expect(clampFreeScu(0, 46)).toBe(1)
    expect(clampFreeScu(500, 46)).toBe(46)
    expect(clampFreeScu(500)).toBe(500)
    expect(clampFreeScu(1_000_000)).toBe(100_000)
    expect(clampFreeScu(Number.NaN, 46)).toBe(1)
    expect(clampFreeScu(12.9, 46)).toBe(12)
  })

  it('setFreeScu stores the clamped value', () => {
    useAppStore.getState().setFreeScu(80, 46)
    expect(useAppStore.getState().freeScu).toBe(46)
  })
})

describe('box size and filters', () => {
  it('snaps the box range to standard sizes and orders the ends', () => {
    useAppStore.getState().setBoxRange(4, 16)
    expect(useAppStore.getState()).toMatchObject({ boxMin: 4, boxMax: 16 })
    useAppStore.getState().setBoxRange(7, 3)
    expect(useAppStore.getState()).toMatchObject({ boxMin: 2, boxMax: 8 })
    expect(normalizeBoxRange(100, 0)).toEqual({ boxMin: 1, boxMax: 32 })
  })

  it('has the documented defaults', () => {
    expect(useAppStore.getState()).toMatchObject({
      includeIllegal: true,
      includeVolatileQt: false,
      maxPriceAgeDays: null,
      showConceptShips: false,
      showUnavailableTerminals: false,
    })
  })
})

describe('route stops', () => {
  // stops are location keys; these tests count with the number inside `L<n>`
  const add = (...ids: number[]) => ids.forEach((id) => useAppStore.getState().addStop(`L${id}`))
  const stops = () => useAppStore.getState().stops.map((key) => Number(key.slice(1)))

  it('adds stops (the same terminal may repeat) up to 10', () => {
    add(1, 2, 1)
    expect(stops()).toEqual([1, 2, 1])
    add(...Array.from({ length: 20 }, (_, i) => i + 10))
    expect(stops()).toHaveLength(MAX_STOPS)
  })

  it('removes by position', () => {
    add(1, 2, 1)
    useAppStore.getState().removeStop(0)
    expect(stops()).toEqual([2, 1])
  })

  it('moves a stop', () => {
    add(1, 2, 3, 4)
    useAppStore.getState().moveStop(0, 2)
    expect(stops()).toEqual([2, 3, 1, 4])
    useAppStore.getState().moveStop(3, 0)
    expect(stops()).toEqual([4, 2, 3, 1])
  })

  it('ignores invalid moves', () => {
    add(1, 2)
    useAppStore.getState().moveStop(0, 0)
    useAppStore.getState().moveStop(-1, 1)
    useAppStore.getState().moveStop(0, 5)
    useAppStore.getState().moveStop(5, 0)
    expect(stops()).toEqual([1, 2])
  })

  it('reverses and clears', () => {
    add(1, 2, 3)
    useAppStore.getState().reverseStops()
    expect(stops()).toEqual([3, 2, 1])
    useAppStore.getState().clearStops()
    expect(stops()).toEqual([])
  })
})

describe('persistence', () => {
  it('persists user input under shc:v1 (no actions, no API data)', () => {
    useAppStore.getState().selectVehicle(vehicle(100))
    useAppStore.getState().addStop('station:10')
    useAppStore.getState().setTab('route')
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.version).toBe(3)
    expect(saved.state).toMatchObject({
      tab: 'route',
      vehicleId: 100,
      freeScu: 46,
      boxMin: 4,
      boxMax: 16,
      stops: ['station:10'],
    })
    expect(Object.values(saved.state).some((v) => typeof v === 'function')).toBe(false)
  })

  it('restores persisted state on rehydrate', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, state: { tab: 'trades', stops: ['L1', 'L2'], freeScu: 12 } }),
    )
    await useAppStore.persist.rehydrate()
    expect(useAppStore.getState()).toMatchObject({
      tab: 'trades',
      stops: ['L1', 'L2'],
      freeScu: 12,
    })
  })
})

describe('migration to version 2 and 3 (four steps, SPEC §7.2)', () => {
  const rehydrate = async (version: number, state: Record<string, unknown>) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version, state }))
    await useAppStore.persist.rehydrate()
    return useAppStore.getState()
  }

  it.each(['ship', 'route', 'trades'] as const)('keeps the stored tab %s', async (tab) => {
    expect((await rehydrate(1, { tab, stops: ['L1', 'L2'] })).tab).toBe(tab)
  })

  it('keeps the new EN ROUTE tab and falls back to SHIP for an unknown one', async () => {
    expect((await rehydrate(2, { tab: 'enroute' })).tab).toBe('enroute')
    expect((await rehydrate(1, { tab: 'settings' })).tab).toBe('ship')
  })

  it('keeps everything else, the trade filters included', async () => {
    const state = await rehydrate(1, {
      tab: 'trades',
      stops: ['L3', 'L4', 'L5'],
      freeScu: 24,
      includeIllegal: false,
      includeVolatileQt: true,
      hideLowStock: true,
      maxPriceAgeDays: 3,
      smallHangar: true,
    })
    expect(state).toMatchObject({
      stops: ['L3', 'L4', 'L5'],
      freeScu: 24,
      includeIllegal: false,
      includeVolatileQt: true,
      hideLowStock: true,
      maxPriceAgeDays: 3,
      smallHangar: true,
      budget: null,
    })
  })

  it('drops the old on/off flag of the suggestions and keeps their settings', async () => {
    const state = await rehydrate(1, {
      suggest: { enabled: true, perGap: 2, total: 5, perGroup: 1, detourPct: 200 },
    })
    expect(state.suggest).toEqual({
      safeLoadingOnly: false,
      perGap: 2,
      total: 5,
      perGroup: 1,
      detourPct: 200,
    })
    expect(state.suggest).not.toHaveProperty('enabled')
  })
})

describe('budget (SPEC §7.3)', () => {
  it('defaults to no limit, keeps whole aUEC and is persisted', () => {
    expect(useAppStore.getState().budget).toBeNull()
    useAppStore.getState().setBudget(250_000.7)
    expect(useAppStore.getState().budget).toBe(250_000)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.budget).toBe(250_000)
  })

  it('treats empty, zero and invalid values as no limit', () => {
    for (const v of [null, 0, -5, Number.NaN]) {
      useAppStore.getState().setBudget(100)
      useAppStore.getState().setBudget(v)
      expect(useAppStore.getState().budget).toBeNull()
    }
  })
})

describe('a route saved with terminal ids (SPEC §6.9)', () => {
  const locationOfTerminal = new Map<number, string>([
    [10, 'station:7'],
    [11, 'city:5'],
    [12, 'city:5'],
    [13, 'outpost:301'],
  ])
  const save = (state: Record<string, unknown>, version = 2) =>
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version, state }))
  const s = () => useAppStore.getState()
  const trip = { currentStop: 2, bought: [] }

  it('waits for the static data: nothing is shown or computed for the old ids', async () => {
    save({ stops: [10, 11, 13], origins: ['fixed', 'dynamic', 'fixed'], trip })
    await useAppStore.persist.rehydrate()
    expect(s().stops).toEqual([])
    expect(s().origins).toEqual([])
    expect(s().legacyRoute).toEqual({ stops: [10, 11, 13], origins: ['fixed', 'dynamic', 'fixed'] })
    // a reload before the data is there keeps the pending route
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.state.legacyRoute.stops).toEqual([10, 11, 13])
    await useAppStore.persist.rehydrate()
    expect(s().legacyRoute?.stops).toEqual([10, 11, 13])
  })

  it('turns into location keys once the data is there; the origins carry over', async () => {
    save({ stops: [10, 11, 13], origins: ['fixed', 'dynamic', 'fixed'], trip })
    await useAppStore.persist.rehydrate()
    s().adoptLegacyRoute(locationOfTerminal)
    expect(s().stops).toEqual(['station:7', 'city:5', 'outpost:301'])
    expect(s().origins).toEqual(['fixed', 'dynamic', 'fixed'])
    expect(s().legacyRoute).toBeNull()
  })

  it('keeps the trip when no stop merged: the indices are unchanged', async () => {
    const bought = { key: '0:1:2', buyStop: 0, sellStop: 2, commodityId: 1 }
    save({ stops: [10, 11, 13], trip: { currentStop: 1, bought: [bought] } })
    await useAppStore.persist.rehydrate()
    s().adoptLegacyRoute(locationOfTerminal)
    expect(s().trip.currentStop).toBe(1)
    expect(s().trip.bought).toHaveLength(1)
  })

  it('merges adjacent duplicates and resets the trip only because the list changed', async () => {
    save({ stops: [10, 11, 12, 13], trip: { currentStop: 2, bought: [] } })
    await useAppStore.persist.rehydrate()
    s().adoptLegacyRoute(locationOfTerminal)
    expect(s().stops).toEqual(['station:7', 'city:5', 'outpost:301'])
    expect(s().trip).toEqual({ currentStop: 0, bought: [] })
  })

  it('keeps unknown terminal ids as terminal:<id>', async () => {
    save({ stops: [10, 99999] })
    await useAppStore.persist.rehydrate()
    s().adoptLegacyRoute(locationOfTerminal)
    expect(s().stops).toEqual(['station:7', 'terminal:99999'])
  })

  it('does nothing without a pending route, and never touches a route of location keys', async () => {
    save({ stops: ['city:5', 'station:7'] }, 3)
    await useAppStore.persist.rehydrate()
    expect(s().legacyRoute).toBeNull()
    s().adoptLegacyRoute(locationOfTerminal)
    expect(s().stops).toEqual(['city:5', 'station:7'])
  })

  it('drops a damaged pending route instead of crashing', async () => {
    save({ stops: [], legacyRoute: { stops: 'nope' } }, 3)
    await useAppStore.persist.rehydrate()
    expect(s().legacyRoute).toBeNull()
    expect(s().stops).toEqual([])
  })
})
