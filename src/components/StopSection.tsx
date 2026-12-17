import { useEffect, useId, useRef, useState } from 'react'
import type { Haul } from '../calc'
import type { Location } from '../domain/locations'
import { locationDisplay, unknownStop } from '../domain/terminalDisplay'
import type { Terminal } from '../domain/types'
import { formatInt, formatSigned } from '../lib/format'
import { stopName } from '../lib/terminalNames'
import {
  boughtAt,
  boughtKey,
  isMoved,
  remindersAt,
  sellTerminalOf,
  snapshotOf,
  stopItems,
  summaryText,
  type StopItem,
  unitSellOf,
  type BoughtLine,
  type TripState,
} from '../trip/tripReducer'
import type { SellOption } from '../trip/sellElsewhere'
import { StopBadges } from './Badges'
import { OptionLine } from './OptionLine'

export const TOP_N = 5

interface StopSectionProps {
  index: number
  stopCount: number
  /** The stop: a location key (§6.9). */
  locationKey: string
  options: Haul[]
  locationByKey: Map<string, Location>
  terminalById: Map<number, Terminal>
  stops: string[]
  freeScu: number
  minBox: number
  budget: number | null
  now: number
  trip: TripState
  onToggle: (line: BoughtLine) => void
  onDepart: () => void
  onUndo: () => void
  /** Other stops a waiting reminder can move to ("Can't sell all?"). */
  sellOptionsFor: (line: BoughtLine) => SellOption[]
  onMoveReminder: (key: string, stop: number, unitSell: number, terminalId?: number) => void
}

/** A bought line whose haul disappeared from refreshed results, shown from its snapshot. */
function SnapshotLine({
  line,
  terminalById,
  locationByKey,
  stops,
  onToggle,
}: {
  line: BoughtLine
  terminalById: Map<number, Terminal>
  locationByKey: Map<string, Location>
  stops: string[]
  onToggle?: () => void
}) {
  const sellName = stopName(stops[line.sellStop], line.sellTerminalId, terminalById, locationByKey)
  const body = (
    <>
      <span className="option__name">
        <span className="option__check" aria-hidden="true">
          ✓{' '}
        </span>
        <strong>{line.commodityName}</strong>{' '}
        <span className="num muted option__boxes">□ {line.boxSizes.join('·')}</span>
      </span>
      <span className="option__sell">
        <span>
          → <span className="num">#{line.sellStop + 1}</span> {sellName}
        </span>
        <span className="badge badge--warn">UPDATED PRICES</span>
      </span>
      <span className="option__prices num">
        <span className="option__price">
          <span className="option__label">BUY</span> {formatInt(line.unitBuy)}
        </span>{' '}
        <span className="option__label">→</span>{' '}
        <span className="option__price">
          <span className="option__label">SELL</span> {formatInt(line.unitSell)}{' '}
          <span className="option__label">/SCU</span>
        </span>
      </span>
    </>
  )
  return (
    <li className="option option--bought option--snapshot">
      <div className="option__row">
        {onToggle ? (
          <button type="button" className="option__line" aria-pressed onClick={onToggle}>
            {body}
          </button>
        ) : (
          <div className="option__line option__line--static">{body}</div>
        )}
      </div>
    </li>
  )
}

/** One sell reminder with its muted "Can't sell all?" action (SPEC §7.6). */
function SellReminder({
  line,
  terminalById,
  locationByKey,
  stops,
  options,
  onMove,
}: {
  line: BoughtLine
  terminalById: Map<number, Terminal>
  locationByKey: Map<string, Location>
  stops: string[]
  options: SellOption[]
  onMove: (stop: number, unitSell: number, terminalId?: number) => void
}) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const moved = isMoved(line)
  const name = (stop: number, terminalId?: number) =>
    stopName(stops[stop], terminalId, terminalById, locationByKey)
  return (
    <li className="reminder">
      <div>
        <span aria-hidden="true">✓ </span>
        <strong>{line.commodityName}</strong> · bought{' '}
        <span className="num">#{line.buyStop + 1}</span> {name(line.buyStop, line.buyTerminalId)} @{' '}
        <span className="num">{formatInt(line.unitBuy)}</span> → sell @{' '}
        <span className="num reminder__sell">{formatInt(unitSellOf(line))}</span> /SCU
        {moved && (
          <span className="reminder__moved">
            {' '}
            · moved from <span className="num">#{line.sellStop + 1}</span>
          </span>
        )}
        {line.illegal && <span className="badge badge--illegal">ILLEGAL</span>}
      </div>
      <button
        type="button"
        className="reminder__more"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <span>Can't sell all?</span>
        <svg
          className="reminder__chevron"
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M2 4.25 6 8.25 10 4.25" />
        </svg>
      </button>
      {open && (
        <div id={listId} className="reminder__options">
          {options.length === 0 ? (
            <p className="muted">No other stop on this route buys {line.commodityName}.</p>
          ) : (
            <ul className="reminder__choices">
              {options.map((o) => (
                <li key={o.stop}>
                  <button
                    type="button"
                    className="btn reminder__choice"
                    onClick={() => {
                      onMove(o.stop, o.unitSell, o.terminalId)
                      setOpen(false)
                    }}
                  >
                    <span className="num">#{o.stop + 1}</span> {name(o.stop, o.terminalId)} · sell{' '}
                    <span className="num">{formatInt(o.unitSell)}</span> /SCU{' '}
                    <span className="num reminder__delta">
                      ({formatSigned(o.deltaVsBuy)} vs. buy)
                    </span>
                    {o.original && <span className="muted"> · original stop</span>}
                    {o.demand && (
                      <span className="badge badge--warn">
                        {o.demand === 'noDemand' ? 'NO DEMAND?' : 'LOW DEMAND?'}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

/** SELL HERE: bought lines from departed stops whose effective sell stop is this stop. */
function SellReminders({
  lines,
  upcoming,
  terminalById,
  locationByKey,
  stops,
  optionsFor,
  onMove,
}: {
  lines: BoughtLine[]
  upcoming: boolean
  terminalById: Map<number, Terminal>
  locationByKey: Map<string, Location>
  stops: string[]
  optionsFor: (line: BoughtLine) => SellOption[]
  onMove: (key: string, stop: number, unitSell: number, terminalId?: number) => void
}) {
  if (lines.length === 0) return null
  return (
    <div className={`reminders${upcoming ? ' reminders--upcoming' : ''}`}>
      <h4 className="label reminders__title">Sell here</h4>
      <ul className="reminders__list">
        {lines.map((line) => (
          <SellReminder
            key={line.key}
            line={line}
            terminalById={terminalById}
            locationByKey={locationByKey}
            stops={stops}
            options={optionsFor(line)}
            onMove={(stop, unitSell, terminalId) => onMove(line.key, stop, unitSell, terminalId)}
          />
        ))}
      </ul>
    </div>
  )
}

/**
/** One terminal's share of a stop card (§7.5): its reminders and its buy options. */
interface Part {
  /** Terminal id; null for a card that is not split (one part, no label). */
  terminalId: number | null
  label: string
  reminders: BoughtLine[]
  items: StopItem[]
}

/**
 * Split a stop into one part per terminal that has something to show: sell reminders at it or
 * buy options from it, in the location's terminal order (§7.5, §7.6). Lines without a known
 * terminal (persisted before revision 19) go to the first part.
 */
export function splitParts(
  location: Location | undefined,
  options: Haul[],
  bought: BoughtLine[],
  reminders: BoughtLine[],
): Part[] {
  const terminals = location?.terminals ?? []
  const whole = (): Part[] => {
    const items = stopItems(options, bought)
    return items.length > 0 || reminders.length > 0
      ? [{ terminalId: null, label: '', reminders, items }]
      : []
  }
  if (terminals.length < 2) return whole()
  const known = new Set(terminals.map((t) => t.id))
  const first = terminals[0].id
  const home = (id: number | undefined) => (id !== undefined && known.has(id) ? id : first)
  const parts: Part[] = terminals.map((t) => ({
    terminalId: t.id,
    label: t.nickname || t.displayname || t.name,
    reminders: reminders.filter((l) => home(sellTerminalOf(l)) === t.id),
    items: stopItems(
      options.filter((h) => home(h.buyTerminalId) === t.id),
      bought.filter((l) => home(l.buyTerminalId) === t.id),
    ),
  }))
  const shown = parts.filter((p) => p.reminders.length > 0 || p.items.length > 0)
  // a single part looks exactly like a single-terminal location: no label, no divider
  return shown.length === 1 ? [{ ...shown[0], terminalId: null, label: '' }] : shown
}

/**
 * One stop of the route: its buy options (top 5 plus every bought line), sell reminders for
 * earlier purchases, and the trip controls (DEPART →, UNDO). Departed stops collapse to a
 * header with a summary; the header expands them read-only. A location with several terminals
 * is still one card, split into one part per terminal with something to show (§7.5).
 */
export function StopSection({
  index,
  stopCount,
  locationKey,
  options,
  locationByKey,
  terminalById,
  stops,
  freeScu,
  minBox,
  budget,
  now,
  trip,
  onToggle,
  onDepart,
  onUndo,
  sellOptionsFor,
  onMoveReminder,
}: StopSectionProps) {
  // "Show N more" per part, keyed by the part's terminal (null: the one unlabelled part)
  const [shownAll, setShownAll] = useState<Record<string, boolean | undefined>>({})
  const [reopened, setReopened] = useState(false)
  const section = useRef<HTMLElement>(null)

  const location = locationByKey.get(locationKey)
  const display = location ? locationDisplay(location) : undefined
  const last = index === stopCount - 1
  const departed = index < trip.currentStop
  const current = index === trip.currentStop
  const markable = current && !last

  // Bring a stop into view when it becomes the current one (after DEPART).
  const wasCurrent = useRef(current)
  useEffect(() => {
    if (current && !wasCurrent.current) section.current?.scrollIntoView?.({ block: 'start' })
    wasCurrent.current = current
  }, [current])

  const bought = boughtAt(trip, index)
  const boughtKeys = new Set(bought.map((b) => b.key))
  const reminders = remindersAt(trip, index)
  const parts = splitParts(location, options, bought, reminders)
  const labelled = parts.length > 1

  const toggleHaul = (haul: Haul) => onToggle(snapshotOf(haul, options.indexOf(haul)))

  const head = (
    <>
      <span className="stop__index num">{index + 1}</span>
      <div className="stop__text">
        <h3 className="stop__primary">{display?.primary ?? unknownStop(locationKey)}</h3>
        {display?.secondary && <div className="stop__secondary">{display.secondary}</div>}
        <StopBadges safe={location?.safeLoading !== false} />
        {departed && (
          <div className="stop-section__summary">
            <span className="badge badge--dim">DEPARTED</span> {summaryText(trip, index)}
          </div>
        )}
      </div>
    </>
  )

  const showBody = !departed || reopened

  const renderPart = (part: Part) => {
    const id = String(part.terminalId)
    const showAll = shownAll[id] ?? false
    const visible = showAll
      ? part.items
      : part.items.filter((item, i) => i < TOP_N || boughtKeys.has(item.key))
    const hidden = part.items.length - visible.length
    return (
      <div key={id} className={`stop-part${labelled ? ' stop-part--divided' : ''}`}>
        {labelled && <h4 className="stop-part__label">{part.label}</h4>}
        <SellReminders
          lines={part.reminders}
          upcoming={!current}
          terminalById={terminalById}
          locationByKey={locationByKey}
          stops={stops}
          optionsFor={sellOptionsFor}
          onMove={onMoveReminder}
        />
        {part.items.length > 0 && (
          <>
            <ul
              className="options"
              aria-label={`Buy options at stop ${index + 1}${labelled ? ` · ${part.label}` : ''}`}
            >
              {visible.map((item) =>
                item.kind === 'haul' ? (
                  <OptionLine
                    key={item.key}
                    haul={item.haul}
                    terminalById={terminalById}
                    locationByKey={locationByKey}
                    stops={stops}
                    freeScu={freeScu}
                    minBox={minBox}
                    budget={budget}
                    now={now}
                    bought={boughtKeys.has(
                      boughtKey(item.haul.from, item.haul.commodity.id, item.haul.to),
                    )}
                    onToggle={markable ? () => toggleHaul(item.haul) : undefined}
                  />
                ) : (
                  <SnapshotLine
                    key={item.key}
                    line={item.line}
                    terminalById={terminalById}
                    locationByKey={locationByKey}
                    stops={stops}
                    onToggle={markable ? () => onToggle(item.line) : undefined}
                  />
                ),
              )}
            </ul>
            {(hidden > 0 || showAll) && (
              <button
                type="button"
                className="btn btn--block"
                onClick={() => setShownAll({ ...shownAll, [id]: !showAll })}
              >
                {showAll ? 'Show fewer' : `Show ${hidden} more`}
              </button>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <section
      ref={section}
      className={`stop-section${current ? ' stop-section--current' : ''}${departed ? ' stop-section--departed' : ''}`}
      aria-label={`Stop ${index + 1}`}
    >
      {departed ? (
        <div className="stop-section__head stop-section__head--departed">
          <button
            type="button"
            className="stop-section__toggle"
            aria-expanded={reopened}
            onClick={() => setReopened(!reopened)}
          >
            {head}
          </button>
          {index === trip.currentStop - 1 && (
            <button type="button" className="btn" onClick={onUndo}>
              Undo
            </button>
          )}
        </div>
      ) : (
        <header className="stop-section__head">{head}</header>
      )}

      {markable && (
        <button type="button" className="btn depart" onClick={onDepart}>
          Depart →
        </button>
      )}

      {showBody && (
        <div className="stop-section__body">
          {parts.map(renderPart)}
          {last ? (
            <p className="muted stop-section__note">Final stop — sell only</p>
          ) : options.length === 0 && bought.length === 0 ? (
            <p className="muted stop-section__note">Nothing profitable to buy here</p>
          ) : null}
        </div>
      )}
    </section>
  )
}
