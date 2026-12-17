import type { Location } from '../domain/locations'
import { locationDisplay, locationShortName, unknownStop } from '../domain/terminalDisplay'
import { StopBadges } from './Badges'
import type { SuggestResult, SuggestedStop } from '../route/suggest'

interface SuggestedRowProps {
  stop: SuggestedStop
  result: SuggestResult
  byId: Map<string, Location>
  onAdd: () => void
  onDismiss: () => void
}

/** What a position of the combined route is called: `#5` for a fixed stop, else its name. */
function routeLabel(result: SuggestResult, byId: Map<string, Location>, index: number): string {
  const dynamic = result.stops.find((s) => s.routeIndex === index)
  if (dynamic) return locationShortName(byId.get(dynamic.locationKey), dynamic.locationKey)
  let fixed = 0
  for (let i = 0; i <= index; i++) {
    if (!result.stops.some((s) => s.routeIndex === i)) fixed++
  }
  return `#${fixed}`
}

/** `buy Quartz → #5` / `sell Waste ← #1` (a stop can do both). */
export function roleText(
  stop: SuggestedStop,
  result: SuggestResult,
  byId: Map<string, Location>,
): string {
  const parts: string[] = []
  if (stop.role.buy) {
    parts.push(
      `buy ${stop.role.buy.commodityName} → ${routeLabel(result, byId, stop.role.buy.toIndex)}`,
    )
  }
  if (stop.role.sell) {
    parts.push(
      `sell ${stop.role.sell.commodityName} ← ${routeLabel(result, byId, stop.role.sell.fromIndex)}`,
    )
  }
  return parts.join(' · ')
}

/** A suggested stop inside the EN ROUTE list: dashed, no number, handle or reorder buttons. */
export function SuggestedRow({ stop, result, byId, onAdd, onDismiss }: SuggestedRowProps) {
  const location = byId.get(stop.locationKey)
  const display = location ? locationDisplay(location) : undefined
  const name = display?.primary ?? unknownStop(stop.locationKey)
  return (
    <li className="stop stop--suggested" data-suggested={stop.locationKey}>
      <span className="badge badge--dim stop__tag">SUGGESTED</span>
      <div className="stop__text">
        <div className="stop__primary">{name}</div>
        {display?.secondary && <div className="stop__secondary">{display.secondary}</div>}
        <StopBadges safe={location?.safeLoading !== false} />
        <div className="stop__role">{roleText(stop, result, byId)}</div>
      </div>
      <div className="stop__actions">
        <button type="button" className="btn btn--primary" onClick={onAdd}>
          Add
        </button>
        <button
          type="button"
          className="btn"
          aria-label={`Dismiss ${name}`}
          title="Do not suggest this location again"
          onClick={onDismiss}
        >
          ✕
        </button>
      </div>
    </li>
  )
}
