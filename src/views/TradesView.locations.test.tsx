import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../state/useAppStore'
import { buyOffer, commodity, sellOffer, terminal } from '../test-utils/calcFixtures'
import { seedTrades } from '../test-utils/tradesSeed'
import { TradesView } from './TradesView'

/**
 * A stop is a location (SPEC §6.9, §7.5): Lorville is one card with a part per terminal — the trade
 * division `CBD Lorville` (1) that buys from the player and the admin office `Lorville L19` (2) that
 * sells to the player. ARC-L1 and Hurston are single-terminal stops around it.
 */
const lorville = (id: number, nickname: string) =>
  terminal(id, {
    idSpaceStation: 0,
    idCity: 5,
    cityName: 'Lorville',
    displayname: 'Lorville',
    name: nickname,
    nickname,
    planetName: 'Hurston',
  })
const terminals = [
  terminal(10, { displayname: 'ARC-L1 Wide Forest Station', nickname: 'ARC-L1', name: 'ARC-L1' }),
  lorville(20, 'Lorville L19'),
  lorville(21, 'CBD Lorville'),
  terminal(30, { displayname: 'Everus Harbor', nickname: 'Everus', name: 'Everus' }),
]
const [ARC, LORVILLE, EVERUS] = ['station:10', 'city:5', 'station:30']

const goods = Array.from({ length: 14 }, (_, i) => commodity(i + 1, { name: `Good${i + 1}` }))
const commodities = [...goods, commodity(20, { name: 'Gold' }), commodity(21, { name: 'Scrap' })]

// ARC-L1 → Lorville → Everus
const offers = [
  // Gold: bought at ARC-L1, sold at the trade division of Lorville (CBD, id 21)
  buyOffer(20, 10, 100),
  sellOffer(20, 21, 150),
  // Scrap: bought at the admin office of Lorville (L19, id 20), sold at Everus
  buyOffer(21, 20, 10),
  sellOffer(21, 30, 40),
  // the trade division buys a lot (so it comes first), Everus buys the goods below too
  ...goods.map((g) => sellOffer(g.id, 21, 50)),
]

const section = (n: number) => screen.getByRole('region', { name: `Stop ${n}` })
const parts = (n: number) => [...section(n).querySelectorAll<HTMLElement>('.stop-part')]
const labels = (n: number) =>
  [...section(n).querySelectorAll('.stop-part__label')].map((l) => l.textContent)
const optionLines = (el: HTMLElement) => within(el).queryAllByRole('listitem')
// the line of a stop that is sold at the given stop number ("#2")
const lineSoldAt = (n: number, sellStop: string) => {
  const found = optionLines(section(n)).find((l) =>
    l.querySelector('.option__sell')?.textContent?.includes(sellStop),
  )
  if (!found) throw new Error(`no line sold at ${sellStop}`)
  return found
}
const names = (el: HTMLElement) =>
  optionLines(el).map((l) => l.querySelector('strong')?.textContent)

function seed(extra: ReturnType<typeof buyOffer>[] = [], stopKeys = [ARC, LORVILLE, EVERUS]) {
  seedTrades({ offers: [...offers, ...extra], commodities, terminals, stopKeys })
}

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('a location with several terminals is one card of parts (§7.5)', () => {
  it('shows one card per stop: Lorville with two terminals is still one card', () => {
    seed()
    render(<TradesView />)
    expect(screen.getAllByRole('region', { name: /^Stop \d$/ })).toHaveLength(3)
    expect(section(2).querySelector('h3')).toHaveTextContent('Lorville')
  })

  it('splits into two parts, each with its nickname label, when both terminals have buy options', () => {
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)])
    render(<TradesView />)
    // CBD (21) buys the most commodities from the player, so its part comes first
    expect(labels(2)).toEqual(['CBD Lorville', 'Lorville L19'])
    const [cbd, l19] = parts(2)
    expect(names(cbd)).toEqual(['Gold'])
    expect(names(l19)).toEqual(['Scrap'])
    // a divider between the parts, none above the first
    expect(l19).toHaveClass('stop-part--divided')
    expect(cbd.nextElementSibling).toBe(l19)
  })

  it('shows a card with a single part like a single-terminal location: no label, no divider', () => {
    seed()
    render(<TradesView />)
    expect(labels(2)).toEqual([])
    expect(parts(2)).toHaveLength(1)
    expect(parts(2)[0]).not.toHaveClass('stop-part--divided')
    expect(names(parts(2)[0])).toEqual(['Scrap'])
    // single-terminal stops look as before
    expect(labels(1)).toEqual([])
    expect(labels(3)).toEqual([])
  })

  it('lists each trade in the part of the terminal it is bought at, with the sell terminal named', () => {
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)])
    render(<TradesView />)
    const [, l19] = parts(2)
    // row 2 of a line names the terminal that buys: Everus, the nickname of the sell terminal
    expect(optionLines(l19)[0].querySelector('.option__sell')).toHaveTextContent('→ #3 Everus')
    // and the line at ARC-L1 names the counter at Lorville that buys Gold
    expect(lineSoldAt(1, '#2').querySelector('.option__sell')).toHaveTextContent(
      '→ #2 CBD Lorville',
    )
  })

  it('shows the location once in the header, with both nicknames', () => {
    seed()
    render(<TradesView />)
    const head = section(2).querySelector('.stop-section__head')!
    expect(head).toHaveTextContent('Lorville')
    // CBD buys the most from the player (the goods), so it is named first
    expect(head).toHaveTextContent('CBD Lorville + Lorville L19 · Hurston · Stanton')
    expect(section(2).querySelectorAll('h3')).toHaveLength(1)
  })

  it('shows the top 5 per part and "Show N more" per part', async () => {
    // seven goods bought at each terminal of Lorville, all sold at Everus
    const extra = goods.flatMap((g, i) => [
      buyOffer(g.id, i < 7 ? 21 : 20, 10 + i),
      sellOffer(g.id, 30, 100),
    ])
    const user = userEvent.setup()
    seed(extra)
    render(<TradesView />)
    const [first, second] = parts(2)
    expect(optionLines(first)).toHaveLength(5)
    expect(optionLines(second)).toHaveLength(5)
    expect(within(section(2)).getAllByRole('button', { name: /^Show \d+ more$/ })).toHaveLength(2)
    // expanding one part leaves the other one alone
    await user.click(within(first).getByRole('button', { name: /^Show \d+ more$/ }))
    expect(optionLines(first)).toHaveLength(7)
    expect(optionLines(second)).toHaveLength(5)
    expect(within(first).getByRole('button', { name: 'Show fewer' })).toBeInTheDocument()
    expect(within(second).getByRole('button', { name: /^Show \d+ more$/ })).toBeInTheDocument()
  })

  it('keeps the Depart button and the empty texts on the card, not in a part', () => {
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)])
    useAppStore.setState({ trip: { currentStop: 1, bought: [] } })
    render(<TradesView />)
    const card = section(2)
    const depart = within(card).getByRole('button', { name: /Depart/ })
    expect(parts(2).some((p) => p.contains(depart))).toBe(false)
    // the last stop and a stop with nothing to buy say so once, for the card
    expect(within(section(3)).getByText('Final stop — sell only')).toBeInTheDocument()
  })

  it('says "Nothing profitable to buy here" once for a card with nothing in any part', () => {
    seed([], [LORVILLE, EVERUS, ARC])
    render(<TradesView />)
    // Lorville is first now: Scrap at L19 sells at Everus, so there is one part; use Everus → ARC
    expect(within(section(2)).getByText('Nothing profitable to buy here')).toBeInTheDocument()
    expect(within(section(2)).queryAllByText('Nothing profitable to buy here')).toHaveLength(1)
  })
})

describe('trip reminders go to the part of the selling terminal (§7.6)', () => {
  async function departedFromArc() {
    const user = userEvent.setup()
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)])
    render(<TradesView />)
    // mark Gold at ARC-L1 (the first line), then depart
    await user.click(within(lineSoldAt(1, '#2')).getAllByRole('button')[0])
    await user.click(within(section(1)).getByRole('button', { name: /Depart/ }))
    return user
  }

  it('shows SELL HERE in the part of CBD Lorville, which buys the Gold', async () => {
    await departedFromArc()
    const [cbd, l19] = parts(2)
    expect(within(cbd).getByText('Sell here')).toBeInTheDocument()
    expect(cbd).toHaveTextContent('Gold')
    expect(within(l19).queryByText('Sell here')).not.toBeInTheDocument()
    // the snapshot remembers both terminals
    const [line] = useAppStore.getState().trip.bought
    expect(line).toMatchObject({ buyTerminalId: 10, sellTerminalId: 21 })
  })

  it('shows the reminder with the part labels also when only the reminder is there', async () => {
    seed()
    const user = userEvent.setup()
    render(<TradesView />)
    await user.click(within(lineSoldAt(1, '#2')).getAllByRole('button')[0])
    await user.click(within(section(1)).getByRole('button', { name: /Depart/ }))
    // CBD has the reminder, L19 has Scrap to buy: two parts, labelled
    expect(labels(2)).toEqual(['CBD Lorville', 'Lorville L19'])
  })

  it('puts a line saved before revision 19 (no terminal ids) into the first part', async () => {
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)])
    useAppStore.setState({
      trip: {
        currentStop: 1,
        bought: [
          {
            key: '0:20:1',
            buyStop: 0,
            sellStop: 1,
            commodityId: 20,
            commodityName: 'Gold',
            unitBuy: 100,
            unitSell: 150,
            boxSizes: [4],
            illegal: false,
            rank: 0,
          },
        ],
      },
    })
    render(<TradesView />)
    const [first, second] = parts(2)
    expect(within(first).getByText('Sell here')).toBeInTheDocument()
    expect(within(second).queryByText('Sell here')).not.toBeInTheDocument()
  })

  it('moves a reminder to the selling terminal of the stop it moves to', async () => {
    seed([buyOffer(20, 21, 120), sellOffer(20, 30, 200)], [ARC, LORVILLE, EVERUS])
    const user = await departedFromArc()
    // the reminder waits at Lorville; "Can't sell all?" offers Everus
    await user.click(within(section(2)).getByRole('button', { name: /Can't sell all/ }))
    await user.click(within(section(2)).getByRole('button', { name: /Everus · sell 200/ }))
    const [line] = useAppStore.getState().trip.bought
    expect(line).toMatchObject({ sellAt: 2, unitSellAt: 200, sellTerminalIdAt: 30 })
    expect(within(section(3)).getByText('Sell here')).toBeInTheDocument()
  })
})
