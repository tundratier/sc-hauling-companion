import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SUGGEST_OPTIONS } from '../route/suggest/types'
import { INITIAL_TRIP } from '../trip/tripReducer'
import { STORAGE_KEY, useAppStore } from './useAppStore'

const s = () => useAppStore.getState()

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({ stops: ['L10', 'L11', 'L12'], origins: [] })
})

describe('accepting suggested stops', () => {
  it('inserts a stop as a normal stop at its position', () => {
    s().insertStop(1, 'L99')
    expect(s().stops).toEqual(['L10', 'L99', 'L11', 'L12'])
    s().insertStop(0, 'L98')
    s().insertStop(100, 'L97') // clamped to the end
    expect(s().stops).toEqual(['L98', 'L10', 'L99', 'L11', 'L12', 'L97'])
  })

  it('replaces the whole list (add all) and respects the 10-stop limit', () => {
    s().replaceStops(['L10', 'L20', 'L11', 'L30', 'L12'], [])
    expect(s().stops).toEqual(['L10', 'L20', 'L11', 'L30', 'L12'])
    s().replaceStops(
      Array.from({ length: 11 }, (_, i) => `L${i + 1}`),
      [],
    )
    expect(s().stops).toEqual(['L10', 'L20', 'L11', 'L30', 'L12'])
  })

  it('does not insert beyond 10 stops', () => {
    useAppStore.setState({ stops: Array.from({ length: 10 }, (_, i) => `L${i + 1}`) })
    s().insertStop(2, 'L99')
    expect(s().stops).toHaveLength(10)
    expect(s().stops).not.toContain('L99')
  })

  it('resets trip progress like every route edit, but not when nothing changes', () => {
    s().departStop()
    expect(s().trip.currentStop).toBe(1)
    s().replaceStops(['L10', 'L11', 'L12'], [])
    expect(s().trip.currentStop).toBe(1)
    s().insertStop(1, 'L99')
    expect(s().trip).toEqual(INITIAL_TRIP)
    s().departStop()
    s().replaceStops(['L1', 'L2'], [])
    expect(s().trip).toEqual(INITIAL_TRIP)
  })
})

describe('suggest options', () => {
  it('start off with the documented defaults', () => {
    expect(s().suggest).toEqual(DEFAULT_SUGGEST_OPTIONS)
    expect(s().suggest).toMatchObject({
      safeLoadingOnly: false,
      perGap: 1,
      total: 4,
      perGroup: 1,
      detourPct: 150,
    })
  })

  it('merge partial updates and clamp them into their ranges', () => {
    s().setSuggestOptions({ safeLoadingOnly: true, perGap: 2 })
    expect(s().suggest).toMatchObject({ safeLoadingOnly: true, perGap: 2, total: 4 })
    s().setSuggestOptions({ total: 99, perGroup: 0, detourPct: 400 })
    expect(s().suggest).toMatchObject({ total: 8, perGroup: 1, detourPct: 300 })
  })

  it('are persisted with the other inputs', () => {
    s().setSuggestOptions({ safeLoadingOnly: true, detourPct: 200 })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    expect(saved.state.suggest).toMatchObject({ safeLoadingOnly: true, detourPct: 200 })
  })
})

describe('stop origin (§6.7)', () => {
  const origins = () => s().origins

  it('marks typed stops fixed and accepted ones dynamic', () => {
    useAppStore.setState({ stops: [], origins: [] })
    s().addStop('L1')
    s().addStop('L2')
    expect(origins()).toEqual(['fixed', 'fixed'])
    s().insertStop(1, 'L99')
    expect(s().stops).toEqual(['L1', 'L99', 'L2'])
    expect(origins()).toEqual(['fixed', 'dynamic', 'fixed'])
    s().insertStop(1, 'L98', 'fixed')
    expect(origins()).toEqual(['fixed', 'fixed', 'dynamic', 'fixed'])
  })

  it('add all keeps the given origins', () => {
    s().replaceStops(['L10', 'L20', 'L11'], ['fixed', 'dynamic', 'fixed'])
    expect(origins()).toEqual(['fixed', 'dynamic', 'fixed'])
    // a missing origin counts as fixed
    s().replaceStops(['L10', 'L20', 'L11', 'L30'], ['fixed', 'dynamic'])
    expect(origins()).toEqual(['fixed', 'dynamic', 'fixed', 'fixed'])
  })

  it('travels with the stop on reorder, reverse and remove', () => {
    s().replaceStops(['L1', 'L2', 'L3', 'L4'], ['fixed', 'dynamic', 'fixed', 'dynamic'])
    s().moveStop(1, 3)
    expect(s().stops).toEqual(['L1', 'L3', 'L4', 'L2'])
    expect(origins()).toEqual(['fixed', 'fixed', 'dynamic', 'dynamic'])
    s().reverseStops()
    expect(s().stops).toEqual(['L2', 'L4', 'L3', 'L1'])
    expect(origins()).toEqual(['dynamic', 'dynamic', 'fixed', 'fixed'])
    s().removeStop(0)
    expect(s().stops).toEqual(['L4', 'L3', 'L1'])
    expect(origins()).toEqual(['dynamic', 'fixed', 'fixed'])
    s().clearStops()
    expect(origins()).toEqual([])
  })

  it('is persisted with the route', () => {
    s().replaceStops(['L1', 'L2', 'L3'], ['fixed', 'dynamic', 'fixed'])
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    expect(saved.state.origins).toEqual(['fixed', 'dynamic', 'fixed'])
  })

  it('migrates saved state without origins to all fixed', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: { stops: ['L5', 'L6', 'L7'], freeScu: 20 }, version: 1 }),
    )
    await useAppStore.persist.rehydrate()
    expect(s().stops).toEqual(['L5', 'L6', 'L7'])
    expect(origins()).toEqual(['fixed', 'fixed', 'fixed'])
    expect(s().freeScu).toBe(20)
  })

  it('repairs saved origins that do not fit the stops', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { stops: ['L5', 'L6'], origins: ['dynamic', 'bogus', 'dynamic'] },
        version: 1,
      }),
    )
    await useAppStore.persist.rehydrate()
    expect(origins()).toEqual(['dynamic', 'fixed'])
  })

  it('completing the route clears the origins too', () => {
    s().replaceStops(['L1', 'L2', 'L3'], ['fixed', 'dynamic', 'fixed'])
    s().completeRoute()
    expect(s().stops).toEqual([])
    expect(origins()).toEqual([])
  })

  it('a changed origin alone does not reset the trip', () => {
    s().departStop()
    s().replaceStops(['L10', 'L11', 'L12'], ['fixed', 'dynamic', 'fixed'])
    expect(s().trip.currentStop).toBe(1)
    expect(origins()).toEqual(['fixed', 'dynamic', 'fixed'])
  })
})

describe('small hangar and stock filter', () => {
  const vehicle = (padType: string | null) =>
    ({ id: 1, name: 'V', nameFull: 'V', scu: 10, containerSizes: null, padType }) as never

  it('start off', () => {
    expect(s()).toMatchObject({ smallHangar: false, hideLowStock: false })
  })

  it('presets the small hangar from the ship pad: only S counts', () => {
    for (const [pad, expected] of [
      ['S', true],
      ['s', true],
      ['XS', false],
      ['M', false],
      ['L', false],
      ['', false],
      [null, false],
    ] as const) {
      s().selectVehicle(vehicle(pad))
      expect(s().smallHangar).toBe(expected)
    }
  })

  it('resets the user override whenever the ship changes, and is off without a ship', () => {
    s().selectVehicle(vehicle('M'))
    s().setSmallHangar(true)
    expect(s().smallHangar).toBe(true)
    s().selectVehicle(vehicle('M'))
    expect(s().smallHangar).toBe(false)
    s().selectVehicle(vehicle('S'))
    s().setSmallHangar(false)
    expect(s().smallHangar).toBe(false)
    s().selectVehicle(vehicle('S'))
    s().selectVehicle(null)
    expect(s().smallHangar).toBe(false)
  })

  it('persists both choices', () => {
    s().setSmallHangar(true)
    s().setHideLowStock(true)
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    expect(saved.state).toMatchObject({ smallHangar: true, hideLowStock: true })
  })

  it('loads saved state from before the options existed with both off', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: { stops: ['L1', 'L2'] }, version: 1 }),
    )
    await useAppStore.persist.rehydrate()
    expect(s()).toMatchObject({ smallHangar: false, hideLowStock: false })
  })
})
