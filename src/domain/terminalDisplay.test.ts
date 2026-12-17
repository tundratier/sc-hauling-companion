import { describe, expect, it } from 'vitest'
import { terminal } from '../test-utils/calcFixtures'
import type { Location } from './locations'
import { locationDisplay, locationShortName, terminalDisplay, unknownStop } from './terminalDisplay'
import type { Terminal } from './types'

// Fixture terminals taken from the real data of 2026-10-27 (SPEC §7.4).
const hahn = terminal(1, {
  name: 'HDMS-Hahn',
  displayname: 'HDMS-Hahn',
  planetName: 'Hurston',
  moonName: 'Magda',
  starSystemName: 'Stanton',
})
const shubin = terminal(2, {
  name: 'Shubin Mining Facility SM0-22',
  displayname: 'Shubin Mining Facility SM0-22',
  planetName: 'MicroTech',
  moonName: '',
  starSystemName: 'Stanton',
})
const arcAdmin = terminal(3, {
  name: 'Admin - ARC-L1',
  displayname: 'ARC-L1 Wide Forest Station',
  planetName: 'ArcCorp',
  moonName: '',
  starSystemName: 'Stanton',
})
const arcPlatinum = terminal(4, {
  name: 'Platinum Bay - ARC-L1',
  displayname: 'ARC-L1 Wide Forest Station',
  planetName: 'ArcCorp',
  starSystemName: 'Stanton',
})
const area18 = terminal(5, {
  name: 'TDD - Trade and Development Division - Area 18',
  displayname: 'Area18',
  planetName: 'ArcCorp',
  starSystemName: 'Stanton',
})

describe('terminalDisplay (SPEC §7.4 examples)', () => {
  it.each([
    [hahn, 'HDMS-Hahn', 'Hurston · Magda · Stanton'],
    [shubin, 'Shubin Mining Facility SM0-22', 'MicroTech · Stanton'],
    [arcAdmin, 'ARC-L1 Wide Forest Station', 'Admin - ARC-L1 · ArcCorp · Stanton'],
    [arcPlatinum, 'ARC-L1 Wide Forest Station', 'Platinum Bay - ARC-L1 · ArcCorp · Stanton'],
    [area18, 'Area18', 'TDD - Trade and Development Division - Area 18 · ArcCorp · Stanton'],
  ])('%#: primary and secondary line', (t, primary, secondary) => {
    expect(terminalDisplay(t)).toEqual({ primary, secondary })
  })

  it('never repeats the primary line (HDMS-Hahn does not show its name again)', () => {
    expect(terminalDisplay(hahn).secondary).not.toContain('HDMS')
  })

  it('keeps terminals with the same displayname apart by name', () => {
    expect(terminalDisplay(arcAdmin).secondary).not.toBe(terminalDisplay(arcPlatinum).secondary)
  })

  it('skips parts contained in an earlier part, ignoring case and spacing', () => {
    const t = terminal(6, {
      name: 'Admin - Port Olisar',
      displayname: 'Port Olisar',
      planetName: 'crusader',
      moonName: 'Crusader Moon', // not contained IN an earlier part → kept
      starSystemName: 'CRUSADER',
    })
    expect(terminalDisplay(t).secondary).toBe('Admin - Port Olisar · crusader · Crusader Moon')
  })

  it('treats "Area 18" and "Area18" as the same text', () => {
    const t = terminal(7, {
      name: 'Area 18',
      displayname: 'Area18',
      planetName: '',
      starSystemName: '',
    })
    expect(terminalDisplay(t).secondary).toBe('')
  })

  it('falls back to the name when there is no displayname and handles empty parts', () => {
    const t = terminal(8, {
      name: 'Lonely Outpost',
      displayname: '',
      planetName: '',
      moonName: '',
      starSystemName: '',
    })
    expect(terminalDisplay(t)).toEqual({ primary: 'Lonely Outpost', secondary: '' })
    expect(terminalDisplay({ ...t, planetName: '  ' }).secondary).toBe('')
  })
})

describe('locationDisplay (SPEC §7.4)', () => {
  const counter = (id: number, nickname: string, name: string) =>
    terminal(id, {
      name,
      nickname,
      displayname: 'Area18',
      idSpaceStation: 0,
      idCity: 5,
      planetName: 'ArcCorp',
      starSystemName: 'Stanton',
    })
  const location = (...terminals: Terminal[]): Location => ({
    key: 'city:5',
    kind: 'city',
    name: terminals[0].displayname,
    terminals,
    starSystemName: terminals[0].starSystemName,
    planetName: terminals[0].planetName,
    moonName: terminals[0].moonName,
    safeLoading: true,
  })

  it('reads like the terminal for a single-terminal location', () => {
    expect(locationDisplay(location(hahn))).toEqual(terminalDisplay(hahn))
    expect(locationDisplay(location(arcAdmin))).toEqual({
      primary: 'ARC-L1 Wide Forest Station',
      secondary: 'Admin - ARC-L1 · ArcCorp · Stanton',
    })
  })

  it('names the nicknames of several terminals, joined with " + "', () => {
    const tdd = counter(11, 'TDD Area 18', 'TDD - Trade and Development Division - Area 18')
    const io = counter(12, 'Area 18 IO Tower', 'Area 18 IO Tower')
    expect(locationDisplay(location(tdd, io))).toEqual({
      primary: 'Area18',
      secondary: 'TDD Area 18 + Area 18 IO Tower · ArcCorp · Stanton',
    })
  })

  it('keeps the terminal order of the location', () => {
    const tdd = counter(11, 'TDD Area 18', 'TDD')
    const io = counter(12, 'Area 18 IO Tower', 'IO')
    expect(locationDisplay(location(io, tdd)).secondary).toBe(
      'Area 18 IO Tower + TDD Area 18 · ArcCorp · Stanton',
    )
  })

  it('does not repeat parts the primary line already has', () => {
    const t = (id: number, nickname: string) =>
      terminal(id, { displayname: 'ArcCorp Mining', nickname, planetName: 'ArcCorp' })
    expect(locationDisplay(location(t(1, 'A'), t(2, 'B'))).secondary).toBe('A + B · Stanton')
  })
})

describe('locationShortName / unknownStop', () => {
  it('is the terminal nickname for one terminal, the location name for several', () => {
    const one = terminal(1, { nickname: 'ARC-L1', displayname: 'ARC-L1 Wide Forest Station' })
    const single = { name: one.displayname, terminals: [one] } as Location
    expect(locationShortName(single)).toBe('ARC-L1')
    const several = { name: 'Lorville', terminals: [one, terminal(2)] } as Location
    expect(locationShortName(several)).toBe('Lorville')
  })

  it('names an unknown stop by its key', () => {
    expect(locationShortName(undefined, 'terminal:9')).toBe('Unknown stop (terminal:9)')
    expect(unknownStop('city:7')).toBe('Unknown stop (city:7)')
  })
})
