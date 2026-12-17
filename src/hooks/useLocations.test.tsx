import { act, render, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore, STORAGE_KEY } from '../state/useAppStore'
import { useDataStore } from '../state/useDataStore'
import { seedDataStore } from '../test-utils/staticData'
import { useAdoptLegacyRoute, useLocations } from './useLocations'

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
  useDataStore.setState(useDataStore.getInitialState(), true)
})

describe('useLocations', () => {
  it('is null until the static data is there, then the locations of the terminals', () => {
    const { result } = renderHook(() => useLocations())
    expect(result.current).toBeNull()
    act(() => seedDataStore())
    // Area18 has two terminals in the fixture, Grim HEX two: 8 terminals make 6 locations,
    // and the unavailable outpost is left out
    expect(result.current?.locations.map((l) => l.key).sort()).toEqual([
      'city:5',
      'outpost:301',
      'station:14',
      'station:15',
      'station:7',
    ])
    expect(result.current?.locationByKey.get('city:5')?.terminals.map((t) => t.id)).toEqual([
      11, 12,
    ])
  })

  it('follows "show unavailable terminals"', () => {
    seedDataStore()
    const { result } = renderHook(() => useLocations())
    expect(result.current?.locationByKey.has('outpost:302')).toBe(false)
    act(() => useAppStore.getState().setShowUnavailableTerminals(true))
    expect(result.current?.locationByKey.has('outpost:302')).toBe(true)
  })

  it('orders the terminals of a location by their sell offers once prices are loaded', () => {
    seedDataStore({ prices: true })
    const { result } = renderHook(() => useLocations())
    // the fixture's only sell offer at Area18 is at terminal 11: it comes first either way
    expect(result.current?.locationByKey.get('city:5')?.terminals[0].id).toBe(11)
  })
})

describe('useAdoptLegacyRoute (SPEC §6.9)', () => {
  function Probe() {
    useAdoptLegacyRoute()
    const stops = useAppStore((s) => s.stops)
    return <p>{stops.join(',')}</p>
  }

  const saved = (state: Record<string, unknown>) =>
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, state }))

  it('migrates a saved route as soon as the static data is there, not before', async () => {
    // Area18 had two terminals in a row (TDD and the admin office): one stop now
    saved({ stops: [10, 11, 12, 13], origins: ['fixed', 'fixed', 'dynamic', 'fixed'] })
    await useAppStore.persist.rehydrate()
    render(<Probe />)
    expect(screen.getByText('', { selector: 'p' })).toBeInTheDocument() // nothing in between
    act(() => seedDataStore())
    expect(await screen.findByText('station:7,city:5,outpost:301')).toBeInTheDocument()
    expect(useAppStore.getState().origins).toEqual(['fixed', 'fixed', 'fixed'])
    expect(useAppStore.getState().legacyRoute).toBeNull()
    // and the migrated route is what gets saved from now on
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.stops).toEqual([
      'station:7',
      'city:5',
      'outpost:301',
    ])
  })

  it('does nothing for a route that is a list of location keys already', async () => {
    saved({ stops: ['city:5', 'station:7'] })
    await useAppStore.persist.rehydrate()
    seedDataStore()
    render(<Probe />)
    expect(screen.getByText('city:5,station:7')).toBeInTheDocument()
  })
})
