import { describe, expect, it } from 'vitest'
import { migrateRoute } from './migrate'

// terminal ids of Area18 (11, 12) and Lorville (21, 22); ARC-L1 (10) is a single terminal
const locationOfTerminal = new Map<number, string>([
  [10, 'station:7'],
  [11, 'city:5'],
  [12, 'city:5'],
  [21, 'city:9'],
  [22, 'city:9'],
])

describe('migrateRoute (SPEC §6.9)', () => {
  it('turns every terminal id into the key of its location, origins carried over', () => {
    expect(migrateRoute([10, 21], ['fixed', 'dynamic'], locationOfTerminal)).toEqual({
      stops: ['station:7', 'city:9'],
      origins: ['fixed', 'dynamic'],
      merged: false,
    })
  })

  it('merges adjacent stops of one location: TDD Area 18 → Area 18 IO Tower is one stop', () => {
    expect(
      migrateRoute([10, 11, 12, 21], ['fixed', 'fixed', 'fixed', 'fixed'], locationOfTerminal),
    ).toEqual({
      stops: ['station:7', 'city:5', 'city:9'],
      origins: ['fixed', 'fixed', 'fixed'],
      merged: true,
    })
  })

  it('keeps a location visited twice as two stops when something lies between', () => {
    const { stops, merged } = migrateRoute([11, 10, 12], [], locationOfTerminal)
    expect(stops).toEqual(['city:5', 'station:7', 'city:5'])
    expect(merged).toBe(false)
  })

  it('makes the merged stop fixed if either was', () => {
    expect(migrateRoute([11, 12], ['dynamic', 'fixed'], locationOfTerminal).origins).toEqual([
      'fixed',
    ])
    expect(migrateRoute([11, 12], ['fixed', 'dynamic'], locationOfTerminal).origins).toEqual([
      'fixed',
    ])
    expect(migrateRoute([11, 12], ['dynamic', 'dynamic'], locationOfTerminal).origins).toEqual([
      'dynamic',
    ])
  })

  it('merges a run of any length', () => {
    const r = migrateRoute([11, 12, 11, 12], [], locationOfTerminal)
    expect(r).toMatchObject({ stops: ['city:5'], origins: ['fixed'], merged: true })
  })

  it('keeps unknown terminal ids as terminal:<id> (an unknown stop) and merges equal ones', () => {
    expect(migrateRoute([999, 999, 10], [], locationOfTerminal)).toEqual({
      stops: ['terminal:999', 'station:7'],
      origins: ['fixed', 'fixed'],
      merged: true,
    })
  })

  it('treats a missing or odd origin as fixed and an empty route as empty', () => {
    expect(migrateRoute([10, 21], [], locationOfTerminal).origins).toEqual(['fixed', 'fixed'])
    expect(migrateRoute([], [], locationOfTerminal)).toEqual({
      stops: [],
      origins: [],
      merged: false,
    })
  })
})
