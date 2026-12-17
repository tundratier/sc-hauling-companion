import { describe, expect, it } from 'vitest'
import { DEFAULT_CALC_OPTIONS, generateCandidates, type CalcInput } from '../../calc'
import { pairProfits } from '../../calc/pairProfits'
import { testMap, type TestNode } from '../../test-utils/mapFixture'
import {
  NOW,
  buyOffer,
  commodity,
  makeData,
  makeInput,
  sellOffer,
  stationKey,
  terminal,
} from '../../test-utils/calcFixtures'
import type { Terminal } from '../../domain/types'
import { locationKeyOf } from '../../domain/locations'
import { buildMapIndexes, candidateLocations, suggestStops } from '.'
import {
  DEFAULT_SUGGEST_OPTIONS,
  normalizeSuggestOptions,
  type SuggestOptions,
  type SuggestOutcome,
  type SuggestResult,
} from './types'

type Offers = Parameters<typeof makeData>[0]['offers']

const calcBase: Omit<CalcInput, 'stops'> = {
  freeScu: 10,
  shipBoxSizes: null,
  boxRange: { min: 1, max: 32 },
  smallHangar: false,
  budget: null,
  options: DEFAULT_CALC_OPTIONS,
}

const OPTS: SuggestOptions = { ...DEFAULT_SUGGEST_OPTIONS }

interface Scenario {
  nodes: TestNode[]
  d?: Parameters<typeof testMap>[1]
  terminals?: Terminal[]
  offers: Offers
  /** Ids of the default fixture terminals (each its own station); the search gets their keys. */
  fixed: number[]
  accepted?: { terminalId: number; afterFixed: number }[]
  options?: Partial<SuggestOptions>
  dismissed?: number[]
  calc?: Partial<Omit<CalcInput, 'stops'>>
}

const quartz = commodity(1, { name: 'Quartz' })
const waste = commodity(2, { name: 'Waste' })
const scrap = commodity(3, { name: 'Scrap' })
const commodities = [quartz, waste, scrap]

function run(s: Scenario): SuggestOutcome {
  const terminals = s.terminals ?? s.nodes.flatMap((n) => n.terminals).map((id) => terminal(id))
  const map = buildMapIndexes(testMap(s.nodes, s.d))
  const data = makeData({ commodities, terminals, offers: s.offers })
  // the location key of a fixture terminal id: its own station, or what the test made it
  const keyOf = (id: number) => {
    const t = terminals.find((x) => x.id === id)
    return t ? locationKeyOf(t) : stationKey(id)
  }
  return suggestStops(
    {
      fixed: s.fixed.map(keyOf),
      accepted: s.accepted?.map((a) => ({
        locationKey: keyOf(a.terminalId),
        afterFixed: a.afterFixed,
      })),
      calc: { ...calcBase, ...s.calc },
      options: { ...OPTS, ...s.options },
      dismissed: (s.dismissed ?? []).map(keyOf),
      nowSec: NOW,
    },
    { data, map },
  )
}

const ok = (outcome: SuggestOutcome): SuggestResult => {
  if (outcome.kind !== 'ok') throw new Error(`expected a suggestion, got ${outcome.kind}`)
  return outcome.result
}
/** The id of a default fixture terminal from its location key. */
const idOf = (key: string) => Number(key.split(':')[1])
const stopIds = (outcome: SuggestOutcome) => ok(outcome).stops.map((s) => idOf(s.locationKey))

// A (t1) at 0 and B (t2) at 100 are fixed; X (t3) at 50 buys Quartz that B buys.
const A: TestNode = { id: 'station:A', x: 0, terminals: [1] }
const B: TestNode = { id: 'station:B', x: 100, terminals: [2] }
const X: TestNode = { id: 'station:X', x: 50, terminals: [3] }
const quartzXtoB: Offers = [buyOffer(1, 3, 100), sellOffer(1, 2, 150)] // 10 SCU × 50 = 500

describe('suggestStops: the basic suggestion', () => {
  it('suggests a stop that raises the route profit and reports before/after', () => {
    const outcome = run({ nodes: [A, X, B], offers: quartzXtoB, fixed: [1, 2] })
    const r = ok(outcome)
    expect(r.stops).toHaveLength(1)
    expect(r.stops[0]).toMatchObject({
      locationKey: 'station:3',
      gapIndex: 0,
      position: 0,
      routeIndex: 1,
    })
    expect(r.profitBefore).toBe(0)
    expect(r.profitAfter).toBe(500)
    expect(r.route.map(idOf)).toEqual([1, 3, 2])
    expect(r.distanceBefore).toBe(100)
    expect(r.distanceAfter).toBe(100)
    expect(r.legs).toEqual([{ from: 1, to: 2, commodityName: 'Quartz', profit: 500 }])
    expect(r.stops[0].role).toEqual({
      buy: { commodityName: 'Quartz', toLocationKey: 'station:2', toIndex: 2 },
    })
    expect(r.bestFound).toBe(false)
  })

  it('describes the sell role of a stop too', () => {
    // A buys Waste, X (on the way) buys it
    const outcome = run({
      nodes: [A, X, B],
      offers: [buyOffer(2, 1, 100), sellOffer(2, 3, 130)],
      fixed: [1, 2],
    })
    expect(ok(outcome).stops[0].role).toEqual({
      sell: { commodityName: 'Waste', fromLocationKey: 'station:1', fromIndex: 0 },
    })
  })

  it('suggests nothing when no insertion raises the profit', () => {
    // A→B already earns 500; X adds nothing
    const outcome = run({
      nodes: [A, X, B],
      offers: [buyOffer(1, 1, 100), sellOffer(1, 2, 150), buyOffer(2, 3, 100), sellOffer(2, 3, 90)],
      fixed: [1, 2],
    })
    expect(outcome).toEqual({ kind: 'none', bestFound: false })
  })

  it('suggests nothing when the stop has no trade', () => {
    expect(run({ nodes: [A, X, B], offers: [], fixed: [1, 2] }).kind).toBe('none')
  })

  it('reports why it is unavailable', () => {
    expect(run({ nodes: [A, X, B], offers: quartzXtoB, fixed: [1] })).toEqual({
      kind: 'unavailable',
      reason: 'Add at least two stops first.',
    })
  })

  it('never suggests when the option leaves no room (per gap 0)', () => {
    expect(
      run({ nodes: [A, X, B], offers: quartzXtoB, fixed: [1, 2], options: { perGap: 0 } }).kind,
    ).toBe('none')
  })
})

describe('detour limit', () => {
  // X is off the line: d(A,X) + d(X,B) is set explicitly; d(A,B) = 100
  const detour = (via: number) =>
    run({
      nodes: [A, X, B],
      d: (a, b) =>
        a.id === 'station:X' && b.id === 'station:B'
          ? via / 2
          : a.id === 'station:A' && b.id === 'station:X'
            ? via / 2
            : undefined,
      offers: quartzXtoB,
      fixed: [1, 2],
    })

  it('allows a detour of exactly p (150 %)', () => {
    expect(detour(150).kind).toBe('ok')
  })

  it('rejects a detour just above p', () => {
    expect(detour(151).kind).toBe('none')
  })

  it('follows a changed p', () => {
    // A → X is 120, X → B is 80 (still closer to B): a detour of 200 %
    const around = (pct: number) =>
      run({
        nodes: [A, X, B],
        d: (a, b) =>
          a.id === 'station:A' && b.id === 'station:X'
            ? 120
            : a.id === 'station:X' && b.id === 'station:B'
              ? 80
              : undefined,
        offers: quartzXtoB,
        fixed: [1, 2],
        options: { detourPct: pct },
      })
    expect(around(200).kind).toBe('ok')
    expect(around(190).kind).toBe('none')
  })

  it('sums the detour over several stops of one gap', () => {
    // Quartz X1→X2 and Waste X2→B only pay when both stops are inserted
    const x1: TestNode = { id: 'station:X1', x: 30, terminals: [3] }
    const x2: TestNode = { id: 'station:X2', x: 60, terminals: [4] }
    const offers: Offers = [
      buyOffer(1, 3, 100),
      sellOffer(1, 4, 150),
      buyOffer(2, 4, 100),
      sellOffer(2, 2, 160),
    ]
    const both = run({ nodes: [A, x1, x2, B], offers, fixed: [1, 2], options: { perGap: 2 } })
    expect(stopIds(both)).toEqual([3, 4])
    expect(ok(both).profitAfter).toBe(500 + 600)
    // with the second stop behind B the pair needs 30 + 110 + 40 = 180 > 150 % of the gap
    const far: TestNode = { id: 'station:far', x: 140, terminals: [4] }
    expect(
      run({ nodes: [A, x1, far, B], offers, fixed: [1, 2], options: { perGap: 2 } }).kind,
    ).toBe('none')
  })
})

describe('forward rule', () => {
  const behind: TestNode = { id: 'station:behind', x: -40, terminals: [3] }
  const wide: Partial<SuggestOptions> = { detourPct: 300 }

  it('rejects a stop in another planetary group that moves away from the next fixed stop', () => {
    // d(A,behind) + d(behind,B) = 40 + 140 = 180 ≤ 300 % but d(behind,B) = 140 ≥ d(A,B) = 100
    expect(
      run({ nodes: [behind, A, B], offers: quartzXtoB, fixed: [1, 2], options: wide }).kind,
    ).toBe('none')
  })

  it('allows the same position inside one planetary group (planet → moon → station)', () => {
    const planet: TestNode = { id: 'planet:P', x: 0, group: 'planet:P', terminals: [1] }
    const moon: TestNode = { id: 'moon:M', x: -40, group: 'planet:P', terminals: [3] }
    const out = run({ nodes: [moon, planet, B], offers: quartzXtoB, fixed: [1, 2], options: wide })
    expect(stopIds(out)).toEqual([3])
  })

  it('allows planet → moon → station in any order inside the group', () => {
    const planet: TestNode = { id: 'planet:P', x: 0, group: 'planet:P', terminals: [1] }
    const moon: TestNode = { id: 'moon:M', x: -30, group: 'planet:P', terminals: [3] }
    const station: TestNode = { id: 'station:S', x: -10, group: 'planet:P', terminals: [4] }
    const offers: Offers = [
      buyOffer(1, 3, 100),
      sellOffer(1, 4, 150),
      buyOffer(2, 4, 100),
      sellOffer(2, 2, 160),
    ]
    const out = run({
      nodes: [moon, station, planet, B],
      offers,
      fixed: [1, 2],
      options: { ...wide, perGap: 2, perGroup: 2 },
    })
    expect(stopIds(out)).toEqual([3, 4]) // moon, then the station nearer to the planet
  })
})

describe('limits', () => {
  const x1: TestNode = { id: 'station:X1', x: 40, terminals: [3] }
  const x2: TestNode = { id: 'station:X2', x: 60, terminals: [4] }
  const chain: Offers = [
    buyOffer(1, 3, 100),
    sellOffer(1, 4, 140), // X1 → X2: 10 × 40 = 400
    buyOffer(2, 4, 100),
    sellOffer(2, 2, 150), // X2 → B: 10 × 50 = 500
  ]

  it('allows two stops in one gap when the per-gap limit is 2', () => {
    const out = run({ nodes: [A, x1, x2, B], offers: chain, fixed: [1, 2], options: { perGap: 2 } })
    expect(stopIds(out)).toEqual([3, 4])
    expect(ok(out).profitAfter).toBe(900)
  })

  it('keeps one stop per gap by default', () => {
    const out = run({ nodes: [A, x1, x2, B], offers: chain, fixed: [1, 2] })
    expect(stopIds(out)).toHaveLength(1)
    expect(ok(out).profitAfter).toBe(500) // X2 → B alone
  })

  it('allows only one dynamic stop per planetary group (terminal stops count, fixed stops do not)', () => {
    const g1: TestNode = { ...x1, id: 'moon:M1', group: 'planet:P' }
    const g2: TestNode = { ...x2, id: 'station:S1', group: 'planet:P' }
    const limited = run({
      nodes: [A, g1, g2, B],
      offers: chain,
      fixed: [1, 2],
      options: { perGap: 2, perGroup: 1 },
    })
    expect(stopIds(limited)).toHaveLength(1)
    const free = run({
      nodes: [A, g1, g2, B],
      offers: chain,
      fixed: [1, 2],
      options: { perGap: 2, perGroup: 2 },
    })
    expect(stopIds(free)).toEqual([3, 4])
  })

  it('does not count a fixed stop towards the per-group limit', () => {
    const planet: TestNode = { ...A, id: 'planet:P', group: 'planet:P' }
    const moon: TestNode = { ...x1, id: 'moon:M1', group: 'planet:P' }
    const out = run({
      nodes: [planet, moon, B],
      offers: [buyOffer(1, 3, 100), sellOffer(1, 2, 150)],
      fixed: [1, 2],
      options: { perGroup: 1 },
    })
    expect(stopIds(out)).toEqual([3])
  })

  it('honours the total limit', () => {
    // three gaps, each with a profitable stop; total limit 2
    const nodes: TestNode[] = [
      { id: 'station:F0', x: 0, terminals: [1] },
      { id: 'station:G0', x: 50, terminals: [11] },
      { id: 'station:F1', x: 100, terminals: [2] },
      { id: 'station:G1', x: 150, terminals: [12] },
      { id: 'station:F2', x: 200, terminals: [3] },
      { id: 'station:G2', x: 250, terminals: [13] },
      { id: 'station:F3', x: 300, terminals: [4] },
    ]
    const offers: Offers = [
      buyOffer(1, 11, 100),
      sellOffer(1, 2, 150), // 500
      buyOffer(2, 12, 100),
      sellOffer(2, 3, 160), // 600
      buyOffer(3, 13, 100),
      sellOffer(3, 4, 170), // 700
    ]
    const base = { nodes, offers, fixed: [1, 2, 3, 4] }
    expect(stopIds(run({ ...base, options: { total: 3 } }))).toEqual([11, 12, 13])
    const two = run({ ...base, options: { total: 2 } })
    expect(stopIds(two)).toEqual([12, 13])
    expect(ok(two).profitAfter).toBe(1300)
  })

  it('never exceeds the 10-stop route limit', () => {
    const nodes: TestNode[] = []
    const offers: Offers = []
    const fixed: number[] = []
    for (let i = 0; i < 9; i++) {
      nodes.push({ id: `station:F${i}`, x: i * 100, terminals: [i + 1] })
      fixed.push(i + 1)
      nodes.push({ id: `station:G${i}`, x: i * 100 + 50, terminals: [i + 21] })
      offers.push(buyOffer(1, i + 21, 100), sellOffer(1, i + 2, 150 + i))
    }
    const out = run({ nodes, offers, fixed: fixed.slice(0, 9), options: { total: 8, perGap: 1 } })
    expect(ok(out).route.length).toBeLessThanOrEqual(10)
    expect(ok(out).stops).toHaveLength(1) // 9 fixed + 1
  })
})

describe('candidates', () => {
  it('never suggests a city terminal', () => {
    const terminals = [
      terminal(1),
      terminal(2),
      terminal(3, { idSpaceStation: 0, idCity: 3, cityName: 'Area 18' }),
    ]
    expect(run({ nodes: [A, X, B], terminals, offers: quartzXtoB, fixed: [1, 2] }).kind).toBe(
      'none',
    )
  })

  it('never suggests a star system the fixed stops do not use', () => {
    const other: TestNode = { ...X, system: 2 }
    expect(run({ nodes: [A, other, B], offers: quartzXtoB, fixed: [1, 2] }).kind).toBe('none')
  })

  it('never suggests unavailable, invisible, dismissed or terminals without a map node', () => {
    const hidden = (over: Partial<Terminal>) => [terminal(1), terminal(2), terminal(3, over)]
    const base = { nodes: [A, X, B], offers: quartzXtoB, fixed: [1, 2] }
    expect(run({ ...base, terminals: hidden({ isAvailableLive: false }) }).kind).toBe('none')
    expect(run({ ...base, terminals: hidden({ isVisible: false }) }).kind).toBe('none')
    expect(run({ ...base, dismissed: [3] }).kind).toBe('none')
    // t3 has offers but no node in the map
    expect(
      run({ nodes: [A, B], terminals: hidden({}), offers: quartzXtoB, fixed: [1, 2] }).kind,
    ).toBe('none')
  })

  it('never suggests a fixed stop and needs an eligible commodity at the terminal', () => {
    const terminals = [terminal(1), terminal(2), terminal(3)]
    const map = buildMapIndexes(testMap([A, X, B]))
    const data = makeData({
      commodities: [commodity(1, { isRaw: true })],
      terminals,
      offers: [buyOffer(1, 3, 100)],
    })
    const keys = (ids: number[]) => ids.map(stationKey)
    const candidates = (d: typeof data, route: number[]) =>
      candidateLocations(d.locations, keys(route), [], map, d).map((l) => l.key)
    expect(candidates(data, [1, 2])).toEqual([])
    const ok2 = makeData({ commodities, terminals, offers: [buyOffer(1, 3, 100)] })
    expect(candidates(ok2, [1, 2])).toEqual(['station:3'])
    expect(candidates(ok2, [1, 3])).toEqual([])
    const sellOnly = makeData({ commodities, terminals, offers: [sellOffer(1, 3, 100)] })
    expect(candidates(sellOnly, [1, 2])).toEqual(['station:3'])
  })

  it('cannot insert into a gap whose fixed stop has no map node', () => {
    // B (t2) has no node: the gap A→B stays empty, but A and the other gap work
    const nodes: TestNode[] = [A, X, { id: 'station:C', x: 200, terminals: [5] }]
    const out = run({
      nodes,
      terminals: [1, 2, 3, 5].map((id) => terminal(id)),
      offers: quartzXtoB,
      fixed: [1, 2, 5],
    })
    expect(out.kind).toBe('none')
  })

  it('is unavailable when no fixed stop has a map node', () => {
    const out = run({
      nodes: [X],
      terminals: [1, 2, 3].map((id) => terminal(id)),
      offers: quartzXtoB,
      fixed: [1, 2],
    })
    expect(out).toEqual({
      kind: 'unavailable',
      reason: 'None of the stops has a position on the map.',
    })
  })
})

describe('trades that span a fixed stop', () => {
  it('buys at X before B and sells at Y after B', () => {
    const nodes: TestNode[] = [
      { id: 'station:A', x: 0, terminals: [1] },
      { id: 'station:X', x: 50, terminals: [3] },
      { id: 'station:B', x: 100, terminals: [2] },
      { id: 'station:Y', x: 150, terminals: [4] },
      { id: 'station:C', x: 200, terminals: [5] },
    ]
    const out = run({
      nodes,
      terminals: [1, 2, 3, 4, 5].map((id) => terminal(id)),
      offers: [buyOffer(1, 3, 100), sellOffer(1, 4, 180)], // X → Y: 800
      fixed: [1, 2, 5],
    })
    const r = ok(out)
    expect(r.route.map(idOf)).toEqual([1, 3, 2, 4, 5])
    expect(r.stops.map((s) => [idOf(s.locationKey), s.gapIndex, s.position])).toEqual([
      [3, 0, 0],
      [4, 1, 0],
    ])
    expect(r.legs).toEqual([{ from: 1, to: 3, commodityName: 'Quartz', profit: 800 }])
    expect(r.profitBefore).toBe(0)
    expect(r.profitAfter).toBe(800)
    expect(r.stops[0].role.buy).toMatchObject({ toLocationKey: 'station:4', toIndex: 3 })
    expect(r.stops[1].role.sell).toMatchObject({ fromLocationKey: 'station:3', fromIndex: 1 })
  })
})

describe('unused dynamic stops are dropped', () => {
  it('removes a stop the chosen chain neither buys nor sells at', () => {
    // via Z the route A → X → Z → B is shorter than A → X → B (a shortcut), so the search
    // prefers it at equal profit; Z carries nothing in the chain and is dropped again
    const z: TestNode = { id: 'station:Z', x: 70, terminals: [4] }
    const out = run({
      nodes: [A, X, z, B],
      d: (a, b) => {
        const k = `${a.id}>${b.id}`
        if (k === 'station:X>station:Z') return 2
        if (k === 'station:Z>station:B') return 2
        if (k === 'station:X>station:B') return 50
        return undefined
      },
      offers: [...quartzXtoB, buyOffer(2, 4, 100), sellOffer(2, 2, 105)], // Z → B pays only 50
      fixed: [1, 2],
      options: { perGap: 2, perGroup: 2 },
    })
    // Z → B (50) is part of no better chain than X → B (500): Z is on no leg
    expect(stopIds(out)).toEqual([3])
    expect(ok(out).route.map(idOf)).toEqual([1, 3, 2])
  })
})

describe('deterministic tie-breaks', () => {
  it('prefers the shorter total distance at equal profit', () => {
    const near: TestNode = { id: 'station:near', x: 50, terminals: [4] }
    const out = run({
      nodes: [A, X, near, B],
      d: (a, b) =>
        a.id === 'station:X' || b.id === 'station:X'
          ? a.id === 'station:A' || b.id === 'station:B'
            ? 60
            : undefined
          : undefined,
      offers: [...quartzXtoB, buyOffer(1, 4, 100)],
      fixed: [1, 2],
    })
    // X is 60 + 60 = 120 away (detour), `near` 50 + 50 = 100: both earn 500
    expect(stopIds(out)).toEqual([4])
  })

  it('prefers the smallest terminal id when everything else is equal', () => {
    const twin: TestNode = { id: 'station:twin', x: 50, terminals: [4] }
    const offers: Offers = [...quartzXtoB, buyOffer(1, 4, 100)]
    const out = run({ nodes: [A, X, twin, B], offers, fixed: [1, 2] })
    expect(stopIds(out)).toEqual([3])
    const reversed = run({ nodes: [A, twin, X, B], offers, fixed: [1, 2] })
    expect(stopIds(reversed)).toEqual([3])
  })

  it('gives the same suggestion for the same inputs', () => {
    const args: Scenario = { nodes: [A, X, B], offers: quartzXtoB, fixed: [1, 2] }
    expect(run(args)).toEqual(run(args))
  })

  it('prefers fewer dynamic stops at equal profit and distance', () => {
    const a: TestNode = { id: 'station:X1', x: 30, terminals: [3] }
    const b: TestNode = { id: 'station:X2', x: 60, terminals: [4] }
    // one stop (X1 → B: 500) is as good as two (X1 and X2 on the way, X2 useless)
    const out = run({
      nodes: [A, a, b, B],
      offers: [buyOffer(1, 3, 100), sellOffer(1, 2, 150), buyOffer(2, 4, 10), sellOffer(2, 2, 11)],
      fixed: [1, 2],
      options: { perGap: 2 },
    })
    expect(stopIds(out)).toEqual([3]) // X2 adds nothing, so only X1 is inserted
    expect(ok(out).profitAfter).toBe(500)
  })
})

describe('search budget', () => {
  it('flags "best found" when the time budget is hit on a big search', () => {
    // 3 gaps × 15 candidates: thousands of search nodes, so the clock is checked
    const nodes: TestNode[] = [0, 1, 2, 3].map((i) => ({
      id: `station:F${i}`,
      x: i * 100,
      terminals: [i + 1],
    }))
    const offers: Offers = [sellOffer(1, 4, 200)]
    for (let g = 0; g < 3; g++) {
      for (let k = 0; k < 15; k++) {
        const id = 100 + g * 20 + k
        nodes.push({ id: `station:C${id}`, x: g * 100 + 20 + k * 4, terminals: [id] })
        offers.push(buyOffer(1, id, 100 + k))
      }
    }
    const terminals = nodes.flatMap((n) => n.terminals).map((id) => terminal(id))
    const map = buildMapIndexes(testMap(nodes))
    const data = makeData({ commodities, terminals, offers })
    const outcome = suggestStops(
      {
        fixed: [1, 2, 3, 4].map(stationKey),
        calc: calcBase,
        options: { ...OPTS, total: 8 },
        dismissed: [],
        nowSec: NOW,
        budgetMs: -1, // exhausted at the first clock check
      },
      { data, map },
    )
    expect(
      outcome.kind === 'ok'
        ? outcome.result.bestFound
        : outcome.kind === 'none' && outcome.bestFound,
    ).toBe(true)
  })
})

describe('pairProfits', () => {
  it('equals the best haul profit of the candidate generation for every ordered pair', () => {
    const terminals = [1, 2, 3, 4].map((id) =>
      terminal(id, { maxContainerSize: id === 4 ? 2 : 32 }),
    )
    const offers: Offers = [
      buyOffer(1, 1, 100),
      sellOffer(1, 2, 150),
      sellOffer(1, 3, 130),
      buyOffer(2, 2, 90),
      sellOffer(2, 1, 120),
      sellOffer(2, 4, 200, { containerSizes: [] }),
      buyOffer(3, 3, 50, { containerSizes: [8, 16] }),
      sellOffer(3, 4, 80),
      sellOffer(3, 1, 70, { dateModified: NOW - 40 * 86400 }),
    ]
    const data = makeData({ commodities, terminals, offers })
    for (const calc of [
      calcBase,
      { ...calcBase, boxRange: { min: 4, max: 16 }, freeScu: 46 },
      { ...calcBase, options: { ...DEFAULT_CALC_OPTIONS, maxPriceAgeDays: 7 } },
    ]) {
      const ids = [1, 2, 3, 4]
      const pp = pairProfits(ids.map(stationKey), calc, data, NOW)
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) {
          if (a === b) continue
          const { hauls } = generateCandidates(
            makeInput({ ...calc, stops: [ids[a], ids[b]] }),
            data,
            NOW,
          )
          const best = Math.max(0, ...hauls.map((h) => h.profit))
          expect(pp.profit[a * 4 + b], `${ids[a]}→${ids[b]}`).toBe(best)
        }
      }
    }
  })

  it('returns zeros when there is no free space', () => {
    const data = makeData({
      commodities,
      terminals: [terminal(1), terminal(2)],
      offers: quartzXtoB,
    })
    const pp = pairProfits([stationKey(1), stationKey(2)], { ...calcBase, freeScu: 0 }, data, NOW)
    expect([...pp.profit]).toEqual([0, 0, 0, 0])
  })
})

describe('options', () => {
  it('clamps persisted options into their documented ranges', () => {
    expect(
      normalizeSuggestOptions({
        safeLoadingOnly: true,
        perGap: 9,
        total: 0,
        perGroup: 7,
        detourPct: 333,
      }),
    ).toEqual({ safeLoadingOnly: true, perGap: 3, total: 1, perGroup: 3, detourPct: 300 })
    expect(normalizeSuggestOptions({ detourPct: 94, perGap: -2 })).toMatchObject({
      detourPct: 100,
      perGap: 0,
    })
    expect(normalizeSuggestOptions({})).toEqual(DEFAULT_SUGGEST_OPTIONS)
    expect(normalizeSuggestOptions({ detourPct: 155 }).detourPct).toBe(160)
  })
})

describe('accepted dynamic stops (§6.7, revision 13)', () => {
  const x1: TestNode = { id: 'station:X1', x: 30, terminals: [3] }
  const x2: TestNode = { id: 'station:X2', x: 60, terminals: [4] }
  // Quartz X1 → X2 (400), Waste X2 → B (500)
  const chain: Offers = [
    buyOffer(1, 3, 100),
    sellOffer(1, 4, 140),
    buyOffer(2, 4, 100),
    sellOffer(2, 2, 150),
  ]
  const acceptedX1 = [{ terminalId: 3, afterFixed: 0 }]

  it('counts towards the per-gap limit: a full gap gets no more stops', () => {
    // fixed A, B with X1 accepted; X2 would add Waste X2 → B, but the gap holds 1 already
    const out = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
    })
    expect(out.kind).toBe('none')
    // with room for two per gap the second stop is suggested after the accepted one
    const room = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2 },
    })
    expect(stopIds(room)).toEqual([4])
    expect(ok(room).route.map(idOf)).toEqual([1, 3, 4, 2])
    expect(ok(room).origins).toEqual(['fixed', 'dynamic', 'dynamic', 'fixed'])
    expect(ok(room).stops[0]).toMatchObject({
      gapIndex: 0,
      position: 0,
      routeIndex: 2,
      insertAt: 2,
    })
    // before = the current route including the accepted stop
    expect(ok(room).profitBefore).toBe(0) // A, X1, B alone trade nothing
    expect(ok(room).profitAfter).toBe(900)
  })

  it('counts towards the total limit', () => {
    const out = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2, total: 1 },
    })
    expect(out.kind).toBe('none')
  })

  it('counts towards the per-planetary-group limit', () => {
    const g1: TestNode = { ...x1, id: 'moon:M1', group: 'planet:P' }
    const g2: TestNode = { ...x2, id: 'station:S1', group: 'planet:P' }
    const base = { nodes: [A, g1, g2, B], offers: chain, fixed: [1, 2], accepted: acceptedX1 }
    expect(run({ ...base, options: { perGap: 2, perGroup: 1 } }).kind).toBe('none')
    expect(stopIds(run({ ...base, options: { perGap: 2, perGroup: 2 } }))).toEqual([4])
  })

  it('counts towards the 10-stop cap', () => {
    const nodes: TestNode[] = [A, x1, x2, B]
    // 8 fixed stops sharing A and B's positions are not needed: use the cap through a long route
    const many: TestNode[] = Array.from({ length: 7 }, (_, i) => ({
      id: `station:F${i}`,
      x: 200 + i * 10,
      terminals: [20 + i],
    }))
    const out = run({
      nodes: [...nodes, ...many],
      offers: chain,
      fixed: [1, 2, ...many.map((n) => n.terminals[0])], // 9 fixed + 1 accepted = 10
      accepted: acceptedX1,
      options: { perGap: 2, total: 8 },
    })
    expect(out.kind).toBe('none')
  })

  it('is never moved, replaced or removed, even when the suggestion would be better without it', () => {
    // the accepted stop is useless (no trade), the other candidate X2 is valuable
    const out = run({
      nodes: [A, x1, x2, B],
      offers: [buyOffer(2, 4, 100), sellOffer(2, 2, 150)],
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2 },
    })
    expect(ok(out).route.map(idOf)).toEqual([1, 3, 4, 2])
    expect(ok(out).origins).toEqual(['fixed', 'dynamic', 'dynamic', 'fixed'])
    expect(ok(out).stops.map((s) => idOf(s.locationKey))).toEqual([4]) // the accepted one is not "suggested"
  })

  it('may place a new stop before the accepted stop of the same gap', () => {
    // Quartz X1 → X2 only pays with X1 first: the accepted stop is X2 (terminal 4)
    const out = run({
      nodes: [A, x1, x2, B],
      offers: [buyOffer(1, 3, 100), sellOffer(1, 4, 140)],
      fixed: [1, 2],
      accepted: [{ terminalId: 4, afterFixed: 0 }],
      options: { perGap: 2 },
    })
    expect(ok(out).route.map(idOf)).toEqual([1, 3, 4, 2])
    expect(ok(out).stops[0]).toMatchObject({ locationKey: 'station:3', insertAt: 1 })
  })

  it('counts towards the detour of its gap', () => {
    // accepted X1 at 30 and a candidate behind B: 30 + 110 + 40 = 180 > 150 % of 100
    const far: TestNode = { id: 'station:far', x: 140, terminals: [4] }
    const out = run({
      nodes: [A, x1, far, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2 },
    })
    expect(out.kind).toBe('none')
  })

  it('counts towards the forward rule of its gap', () => {
    // accepted X1 sits behind A in another group: A → X1 moves away from B, so the gap
    // cannot take new stops (the accepted one is left alone)
    const behind: TestNode = { id: 'station:behind', x: -20, terminals: [3] }
    const out = run({
      nodes: [behind, A, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2, detourPct: 300 },
    })
    expect(out.kind).toBe('none')
  })

  it('a dynamic stop outside every gap counts towards total and group limits only', () => {
    const before = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: [{ terminalId: 3, afterFixed: -1 }],
      options: { total: 1 },
    })
    expect(before.kind).toBe('none') // total 1 is used up
    const free = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: [{ terminalId: 3, afterFixed: 1 }],
    })
    // the gap itself is empty: X2 may still be suggested (Waste X2 → B) with 2 of 4 used
    expect(stopIds(free)).toEqual([4])
    expect(ok(free).route.map(idOf)).toEqual([1, 4, 2, 3])
  })

  it('recomputing after accepting every suggestion with default options finds nothing more', () => {
    const first = ok(run({ nodes: [A, x1, x2, B], offers: chain, fixed: [1, 2] }))
    const accepted = first.stops.map((s) => ({
      terminalId: idOf(s.locationKey),
      afterFixed: s.gapIndex,
    }))
    expect(accepted).toHaveLength(1)
    const again = run({ nodes: [A, x1, x2, B], offers: chain, fixed: [1, 2], accepted })
    expect(again.kind).toBe('none')
  })

  it('leaves exhausted limits alone: nothing is removed when the user lowered an option', () => {
    // two accepted stops, per-gap lowered to 1: the search just finds no room
    const out = run({
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: [
        { terminalId: 3, afterFixed: 0 },
        { terminalId: 4, afterFixed: 0 },
      ],
      options: { perGap: 1 },
    })
    expect(out.kind).toBe('none')
  })

  it('is deterministic', () => {
    const args: Scenario = {
      nodes: [A, x1, x2, B],
      offers: chain,
      fixed: [1, 2],
      accepted: acceptedX1,
      options: { perGap: 2 },
    }
    expect(run(args)).toEqual(run(args))
  })
})

describe('elevator caps and stock filter reach the search (revision 14)', () => {
  const big = { freeScu: 64 }
  const only32: Offers = [
    buyOffer(1, 3, 100, { containerSizes: [32] }),
    sellOffer(1, 2, 150, { containerSizes: [32] }),
  ]
  const stations = (over: Partial<Terminal> = {}) => [1, 2, 3].map((id) => terminal(id, over))

  it('does not suggest an outpost whose trade needs 32 SCU boxes', () => {
    const terminals = [
      terminal(1),
      terminal(2),
      terminal(3, { idSpaceStation: 0, idCity: 0, outpostName: 'Outpost' }),
    ]
    expect(
      run({ nodes: [A, X, B], terminals, offers: only32, fixed: [1, 2], calc: big }).kind,
    ).toBe('none')
    // the same trade at a station is fine
    expect(
      run({ nodes: [A, X, B], terminals: stations(), offers: only32, fixed: [1, 2], calc: big })
        .kind,
    ).toBe('ok')
  })

  it('uses the small-hangar toggle: stations need boxes of 24 or less', () => {
    const args = {
      nodes: [A, X, B],
      terminals: stations(),
      offers: only32,
      fixed: [1, 2],
      calc: big,
    }
    expect(run({ ...args, calc: { ...big, smallHangar: true } }).kind).toBe('none')
    expect(run({ ...args, calc: { ...big, smallHangar: false } }).kind).toBe('ok')
  })

  it('limits the suggested profit to what the elevator takes', () => {
    // 64 SCU free in 32 SCU boxes = 64; with a small hangar only 24s fit: 48
    const offers: Offers = [buyOffer(1, 3, 100), sellOffer(1, 2, 150)]
    const args = {
      nodes: [A, X, B],
      terminals: stations(),
      offers,
      fixed: [1, 2],
      calc: { freeScu: 64, boxRange: { min: 24, max: 32 } },
    }
    expect(ok(run(args)).profitAfter).toBe(64 * 50)
    expect(ok(run({ ...args, calc: { ...args.calc, smallHangar: true } })).profitAfter).toBe(
      48 * 50,
    )
  })

  it('applies the opt-in stock filter to the suggested trades', () => {
    const offers: Offers = [buyOffer(1, 3, 100, { statusBuy: 1 }), sellOffer(1, 2, 150)]
    const args = { nodes: [A, X, B], terminals: stations(), offers, fixed: [1, 2] }
    expect(run(args).kind).toBe('ok')
    expect(
      run({
        ...args,
        calc: { options: { ...DEFAULT_CALC_OPTIONS, hideLowStock: true } },
      }).kind,
    ).toBe('none')
  })
})

describe('the inventory filter also covers sell-side demand in the search (revision 15)', () => {
  it('does not suggest a stop whose sell terminal reports no demand when the filter is on', () => {
    const offers: Offers = [buyOffer(1, 3, 100), sellOffer(1, 2, 150, { statusSell: 7 })]
    const args = { nodes: [A, X, B], offers, fixed: [1, 2] }
    expect(run(args).kind).toBe('ok')
    expect(
      run({ ...args, calc: { options: { ...DEFAULT_CALC_OPTIONS, hideLowStock: true } } }).kind,
    ).toBe('none')
  })
})

describe('safe loading only (§6.8)', () => {
  const unsafeX = [terminal(1), terminal(2), terminal(3, { safeLoading: false })]
  const base = { nodes: [A, X, B], terminals: unsafeX, offers: quartzXtoB, fixed: [1, 2] }

  it('suggests an unsafe terminal when the option is off', () => {
    expect(stopIds(run(base))).toEqual([3])
  })

  it('never suggests an unsafe terminal when the option is on, even as the best one', () => {
    expect(run({ ...base, options: { safeLoadingOnly: true } }).kind).toBe('none')
  })

  it('still suggests a safe terminal when the option is on', () => {
    const safe = [terminal(1), terminal(2), terminal(3)]
    expect(stopIds(run({ ...base, terminals: safe, options: { safeLoadingOnly: true } }))).toEqual([
      3,
    ])
  })

  it('prefers the safe terminal over a better unsafe one when the option is on', () => {
    const nodes: TestNode[] = [A, X, B, { id: 'station:Z', x: 60, terminals: [4] }]
    const terminals = [terminal(1), terminal(2), terminal(3, { safeLoading: false }), terminal(4)]
    const offers: Offers = [
      buyOffer(1, 3, 100), // Quartz X → B: 500
      sellOffer(1, 2, 150),
      buyOffer(2, 4, 100), // Waste Z → B: 300
      sellOffer(2, 2, 130),
    ]
    expect(stopIds(run({ nodes, terminals, offers, fixed: [1, 2] }))).toEqual([3])
    expect(
      stopIds(run({ nodes, terminals, offers, fixed: [1, 2], options: { safeLoadingOnly: true } })),
    ).toEqual([4])
  })

  it('never affects fixed stops', () => {
    // the fixed stop B is unsafe and stays the end of the route
    const terminals = [terminal(1), terminal(2, { safeLoading: false }), terminal(3)]
    const r = ok(
      run({ ...base, terminals, options: { safeLoadingOnly: true }, offers: quartzXtoB }),
    )
    expect(r.route.map(idOf)).toEqual([1, 3, 2])
  })
})

describe('locations are the candidates (SPEC §6.7, §6.9)', () => {
  // X is an outpost location with two terminals (3 and 5), B and A single stations
  const outpost = (id: number) =>
    terminal(id, { idSpaceStation: 0, idOutpost: 70, outpostName: 'Outpost' })

  it('suggests the location once, whichever of its terminals has the offers', () => {
    const terminals = [terminal(1), terminal(2), outpost(3), outpost(5)]
    const r = ok(
      run({
        nodes: [A, X, B],
        terminals,
        offers: [buyOffer(1, 5, 100), sellOffer(1, 2, 150)],
        fixed: [1, 2],
      }),
    )
    expect(r.stops.map((s) => s.locationKey)).toEqual(['outpost:70'])
    expect(r.route).toEqual([stationKey(1), 'outpost:70', stationKey(2)])
  })

  it('takes the map node of the first terminal that has one', () => {
    // terminal 3 is not on the map, terminal 5 sits on X: the location is still positioned
    const terminals = [terminal(1), terminal(2), outpost(3), outpost(5)]
    const nodes: TestNode[] = [A, { ...X, terminals: [5] }, B]
    const r = ok(
      run({ nodes, terminals, offers: [buyOffer(1, 3, 100), sellOffer(1, 2, 150)], fixed: [1, 2] }),
    )
    expect(r.stops[0].locationKey).toBe('outpost:70')
  })

  it('never suggests a location that is a stop of the route, even through its other terminal', () => {
    const terminals = [terminal(1), outpost(3), outpost(5)]
    // the route is A → the outpost location (terminal 3); terminal 5 is the same stop
    const r = run({
      nodes: [A, X],
      terminals,
      offers: [buyOffer(1, 5, 100), sellOffer(1, 3, 150)],
      fixed: [1, 3],
    })
    expect(r.kind).toBe('none')
  })

  it('never suggests a city location, whatever its terminals are called', () => {
    const city = (id: number) => terminal(id, { idSpaceStation: 0, idCity: 9, cityName: '' })
    const terminals = [terminal(1), terminal(2), city(3), city(5)]
    expect(run({ nodes: [A, X, B], terminals, offers: quartzXtoB, fixed: [1, 2] }).kind).toBe(
      'none',
    )
  })

  it('counts a location with two terminals as one stop in the per-group limit', () => {
    const terminals = [terminal(1), terminal(2), outpost(3), outpost(5), terminal(4)]
    const nodes: TestNode[] = [
      A,
      { ...X, terminals: [3, 5] },
      B,
      { id: 'station:Y', x: 60, terminals: [4], group: 'g1' },
    ]
    // one planetary group could hold only one dynamic stop; both X (two terminals) and Y trade
    const offers: Offers = [
      buyOffer(1, 3, 100),
      sellOffer(1, 2, 150),
      buyOffer(2, 5, 100),
      sellOffer(2, 2, 140),
    ]
    const r = ok(
      run({ nodes, terminals, offers, fixed: [1, 2], options: { perGap: 2, perGroup: 1 } }),
    )
    // both goods come from the one location X: it is one stop
    expect(r.stops).toHaveLength(1)
    expect(r.profitAfter).toBeGreaterThan(r.profitBefore)
  })
})
