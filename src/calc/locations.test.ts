import { describe, expect, it } from 'vitest'
import {
  NOW,
  buyOffer,
  commodity,
  makeData,
  makeInput,
  sellOffer,
  terminal,
} from '../test-utils/calcFixtures'
import { calculate, generateCandidates } from '.'

// Stops are locations (SPEC §6.9). Lorville = city 5 with the trade division (1) that buys from the
// player and the admin office (2) that sells to the player; ARC-L1 (3) and Hurston (4) are single.
const lorville = (id: number, over = {}) =>
  terminal(id, { idSpaceStation: 0, idCity: 5, displayname: 'Lorville', ...over })
const terminals = [lorville(1), lorville(2), terminal(3), terminal(4)]
const commodities = [commodity(1, { name: 'Gold' }), commodity(2, { name: 'Scrap' })]

const run = (stops: string[], offers: ReturnType<typeof buyOffer>[], over = {}) =>
  calculate(
    makeInput({ stops, freeScu: 32, ...over }),
    makeData({ commodities, terminals, offers }),
    NOW,
  )

describe('hauls between locations', () => {
  it('buys at the admin office and sells at the trade division of the stop', () => {
    // ARC-L1 → Lorville: Gold sells at the trade division (1); Lorville → Hurston: Scrap is bought
    // at the admin office (2)
    const result = run(
      ['station:3', 'city:5', 'station:4'],
      [buyOffer(1, 3, 100), sellOffer(1, 1, 150), buyOffer(2, 2, 10), sellOffer(2, 4, 40)],
    )
    const gold = result.hauls.find((h) => h.commodity.name === 'Gold')!
    expect(gold).toMatchObject({ from: 0, to: 1, buyTerminalId: 3, sellTerminalId: 1 })
    const scrap = result.hauls.find((h) => h.commodity.name === 'Scrap')!
    expect(scrap).toMatchObject({ from: 1, to: 2, buyTerminalId: 2, sellTerminalId: 4 })
    expect(scrap.buyOffer.terminalId).toBe(2)
  })

  it('uses the best offer of the location before it generates hauls', () => {
    const result = run(
      ['station:3', 'city:5'],
      [
        buyOffer(1, 3, 100),
        sellOffer(1, 1, 150),
        sellOffer(1, 2, 170), // the admin office pays more for Gold
      ],
    )
    expect(result.hauls).toHaveLength(1)
    expect(result.hauls[0]).toMatchObject({ sellTerminalId: 2, unitSell: 170 })
  })

  it('has no trade inside one stop: buy at one terminal, sell at the other of the same location', () => {
    const { hauls } = generateCandidates(
      makeInput({ stops: ['city:5', 'station:4'], freeScu: 32 }),
      makeData({
        commodities,
        terminals,
        offers: [buyOffer(1, 2, 100), sellOffer(1, 1, 500)],
      }),
      NOW,
    )
    // Gold bought at Lorville's admin office is not sold at its trade division
    expect(hauls).toEqual([])
  })

  it('still allows a location visited twice to trade with itself across stops', () => {
    const { hauls } = generateCandidates(
      makeInput({ stops: ['city:5', 'station:3', 'city:5'], freeScu: 32 }),
      makeData({
        commodities,
        terminals,
        offers: [buyOffer(1, 2, 100), sellOffer(1, 1, 500)],
      }),
      NOW,
    )
    expect(hauls).toHaveLength(1)
    expect(hauls[0]).toMatchObject({ from: 0, to: 2, buyTerminalId: 2, sellTerminalId: 1 })
  })

  it('reads the box sizes of the terminal of each offer', () => {
    const { hauls } = generateCandidates(
      makeInput({ stops: ['station:3', 'city:5'], freeScu: 32 }),
      makeData({
        commodities,
        terminals,
        offers: [
          buyOffer(1, 3, 100),
          sellOffer(1, 1, 150, { containerSizes: [1, 2] }),
          sellOffer(1, 2, 140, { containerSizes: [8, 16] }),
        ],
      }),
      NOW,
    )
    // the better price is at terminal 1: its row sizes apply, not terminal 2's
    expect(hauls[0].boxSizes).toEqual([1, 2])
  })

  it('applies the elevator cap of the terminal whose offer wins, not of its neighbour', () => {
    // station 8 has a terminal with a loading dock (1) and one without (2); the buy stop is a
    // docked station (3). In a small hangar only the docked terminal takes 32 SCU boxes.
    const hangar = (id: number, dock: boolean) =>
      terminal(id, { idSpaceStation: 8, hasLoadingDock: dock })
    const list = [hangar(1, true), hangar(2, false), terminal(3, { hasLoadingDock: true })]
    const haulsFor = (winner: number) =>
      generateCandidates(
        makeInput({ stops: ['station:3', 'station:8'], freeScu: 64, smallHangar: true }),
        makeData({
          commodities,
          terminals: list,
          offers: [
            buyOffer(1, 3, 100, { containerSizes: [32] }),
            sellOffer(1, 1, winner === 1 ? 170 : 150, { containerSizes: [32] }),
            sellOffer(1, 2, winner === 2 ? 170 : 150, { containerSizes: [32] }),
          ],
        }),
        NOW,
      )
    const docked = haulsFor(1)
    expect(docked.hauls[0]).toMatchObject({ sellTerminalId: 1, boxSizes: [32], qtyMax: 64 })
    const undocked = haulsFor(2)
    expect(undocked.hauls).toHaveLength(0)
    expect(undocked.dropped.elevator).toBe(1)
  })
})
