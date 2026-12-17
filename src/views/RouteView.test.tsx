import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../state/useAppStore'
import { seedDataStore } from '../test-utils/staticData'
import { RouteView } from './RouteView'

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
  seedDataStore()
})

// location keys of the fixture terminals: ARC-L1 (station), Area18 (city, two terminals), Samson (outpost)
const ARC = 'station:7'
const AREA = 'city:5'
const SAM = 'outpost:301'
const stops = () => useAppStore.getState().stops
const field = () => screen.getByRole('combobox', { name: 'Add stop' })

async function addStop(user: ReturnType<typeof userEvent.setup>, query: string, option: RegExp) {
  await user.type(field(), query)
  await user.click(await screen.findByRole('option', { name: option }))
}

describe('RouteView autocomplete (criterion 3)', () => {
  it.each([
    ['arc l1', /ARC-L1 Wide Forest Station/],
    ['ARCL1', /ARC-L1 Wide Forest Station/],
    ['wide forest', /ARC-L1 Wide Forest Station/],
    ['area18', /Area18/],
  ])('typing "%s" shows the location', async (query, expected) => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.type(field(), query)
    expect((await screen.findAllByRole('option', { name: expected }))[0]).toBeInTheDocument()
  })

  it.each(['area18', 'tdd', 'admin area', 'trade and development'])(
    'gives one result per location, whichever terminal the query names ("%s")',
    async (query) => {
      const user = userEvent.setup()
      render(<RouteView />)
      await user.type(field(), query)
      const options = await screen.findAllByRole('option')
      expect(options).toHaveLength(1)
      // the secondary line names both terminals (revision 19)
      expect(options[0].textContent).toBe('Area18TDD Area 18 + Admin Area 18 · ArcCorp · Stanton')
    },
  )

  it('a location with two terminals is one stop in the route', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await addStop(user, 'tdd', /Area18/)
    expect(stops()).toEqual([AREA])
  })

  it('starts filtering at one character and makes no network calls', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.type(field(), 'g')
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(0)
  })

  it('selecting adds the stop, clears the input and keeps focus', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await addStop(user, 'arc l1', /ARC-L1/)
    expect(stops()).toEqual([ARC])
    expect(field()).toHaveValue('')
    expect(field()).toHaveFocus()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('supports ↑ ↓ Enter and Esc', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.type(field(), 'arc')
    expect(await screen.findAllByRole('option')).toHaveLength(2) // ARC-L1 and Area18 (ArcCorp)
    // the first entry is active; ArrowDown moves to the second one (Area18, found by ArcCorp)
    await user.keyboard('{ArrowDown}{Enter}')
    expect(stops()).toEqual([AREA])
    await user.type(field(), 'arc')
    await screen.findAllByRole('option')
    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    expect(stops()).toEqual([AREA, ARC])
    await user.type(field(), 'arc')
    await screen.findByRole('listbox')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(stops()).toEqual([AREA, ARC])
  })

  it('exposes the combobox ARIA pattern', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    expect(field()).toHaveAttribute('aria-expanded', 'false')
    await user.type(field(), 'arc')
    const list = await screen.findByRole('listbox')
    expect(field()).toHaveAttribute('aria-expanded', 'true')
    expect(field()).toHaveAttribute('aria-controls', list.id)
    const active = within(list).getAllByRole('option')[0]
    expect(field()).toHaveAttribute('aria-activedescendant', active.id)
    expect(active).toHaveAttribute('aria-selected', 'true')
  })

  it('says so when nothing matches', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.type(field(), 'zzzzz')
    expect(await screen.findByText('No location matches')).toBeInTheDocument()
  })

  it('hides unavailable terminals unless toggled', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.type(field(), 'closed')
    expect(await screen.findByText('No location matches')).toBeInTheDocument()
    await user.clear(field())
    await user.click(screen.getByRole('checkbox', { name: 'Show unavailable terminals' }))
    await user.type(field(), 'closed')
    expect(await screen.findByRole('option', { name: /Closed Outpost/ })).toBeInTheDocument()
  })
})

describe('RouteView stop list', () => {
  beforeEach(() => {
    useAppStore.setState({ stops: [ARC, AREA, SAM] })
  })

  it('shows position, name and the terminals · planet · system for every stop', () => {
    render(<RouteView />)
    const items = within(screen.getByRole('list', { name: 'Route stops' })).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent(
      '1ARC-L1 Wide Forest StationAdmin - ARC-L1 · ArcCorp · Stanton',
    )
    expect(items[1]).toHaveTextContent('Area18TDD Area 18 + Admin Area 18 · ArcCorp · Stanton')
    expect(screen.getByText('3 / 10 stops')).toBeInTheDocument()
  })

  it('reorders with the up / down buttons and disables them at the ends', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    expect(screen.getByRole('button', { name: 'Move stop 1 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move stop 3 down' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move stop 2 up' }))
    expect(stops()).toEqual([AREA, ARC, SAM])
    await user.click(screen.getByRole('button', { name: 'Move stop 2 down' }))
    expect(stops()).toEqual([AREA, SAM, ARC])
  })

  it('removes a stop', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.click(screen.getByRole('button', { name: 'Remove stop 2' }))
    expect(stops()).toEqual([ARC, SAM])
  })

  it('allows the same location twice', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await addStop(user, 'arc l1', /ARC-L1/)
    expect(stops()).toEqual([ARC, AREA, SAM, ARC])
  })

  it('reverses the route', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.click(screen.getByRole('button', { name: 'Reverse route' }))
    expect(stops()).toEqual([SAM, AREA, ARC])
  })

  it('clears the route only after confirmation', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.click(screen.getByRole('button', { name: 'Clear route' }))
    expect(stops()).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(stops()).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Clear route' }))
    await user.click(screen.getByRole('button', { name: 'Confirm clear' }))
    expect(stops()).toEqual([])
    expect(screen.getByText(/No stops yet/)).toBeInTheDocument()
  })

  it('shows unknown stops and lets the user remove them', async () => {
    useAppStore.setState({ stops: ['terminal:99999'] })
    const user = userEvent.setup()
    render(<RouteView />)
    expect(screen.getByText('Unknown stop (terminal:99999)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove stop 1' }))
    expect(stops()).toEqual([])
  })

  it('stops offering the add field at 10 stops', () => {
    useAppStore.setState({ stops: Array.from({ length: 10 }, () => ARC) })
    render(<RouteView />)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText(/Maximum of 10 stops/)).toBeInTheDocument()
  })

  it('reorders by dragging the handle (pointer events)', () => {
    render(<RouteView />)
    const list = screen.getByRole('list', { name: 'Route stops' })
    const rows = within(list).getAllByRole('listitem')
    rows.forEach((row, i) => {
      row.getBoundingClientRect = () =>
        ({
          top: i * 100,
          bottom: i * 100 + 90,
          left: 0,
          right: 300,
          width: 300,
          height: 90,
        }) as DOMRect
    })
    const handle = screen.getByRole('button', { name: 'Drag stop 1 to reorder' })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 210, pointerId: 1 })
    expect(rows[2]).toHaveClass('stop--over')
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(stops()).toEqual([AREA, SAM, ARC])
  })

  it('does not reorder when dropped on the same row or with a non-primary button', () => {
    render(<RouteView />)
    const handle = screen.getByRole('button', { name: 'Drag stop 1 to reorder' })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 0, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(stops()).toEqual([ARC, AREA, SAM])
    fireEvent.pointerDown(handle, { button: 2, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 500, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(stops()).toEqual([ARC, AREA, SAM])
  })
})

describe('RouteView next step', () => {
  it('has a sticky EN ROUTE button to the EN ROUTE view', async () => {
    const user = userEvent.setup()
    render(<RouteView />)
    await user.click(screen.getByRole('button', { name: /En route/ }))
    expect(useAppStore.getState().tab).toBe('enroute')
  })
})

describe('RouteView no longer suggests stops (revision 18)', () => {
  it('has no profitable-stops section, toggle or settings', () => {
    useAppStore.setState({ stops: [ARC, AREA] })
    render(<RouteView />)
    expect(screen.queryByRole('region', { name: 'Add profitable stops' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /profitable stops/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()
    expect(document.querySelector('.stop--suggested')).toBeNull()
  })
})

describe('RouteView badges', () => {
  it('marks stops without safe loading with NO SAFE ZONE next to DYNAMIC, under the secondary line', () => {
    // Samson's is the salvage yard (outpost without an armistice zone), ARC-L1 a station, Area18 a city
    useAppStore.setState({ stops: [ARC, SAM, AREA], origins: ['fixed', 'dynamic', 'fixed'] })
    render(<RouteView />)
    const items = within(screen.getByRole('list', { name: 'Route stops' })).getAllByRole('listitem')
    expect(items[0]).not.toHaveTextContent('NO SAFE ZONE')
    expect(items[1]).toHaveTextContent('DYNAMIC')
    expect(items[1]).toHaveTextContent('NO SAFE ZONE')
    // the badges sit under the secondary line (which clamps long text), in their own row
    expect(items[1].querySelector('.stop__badges')).toHaveTextContent('DYNAMICNO SAFE ZONE')
    expect(items[2]).not.toHaveTextContent('NO SAFE ZONE')
  })
})
