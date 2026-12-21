import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, Plus, Search } from 'lucide-react'
import { bounds, coords, number, routeLength, type Waypoint } from './core'
import { readFlightDraft, storeFlightDraft, draftAtRisk } from './validity'
import { matchIds, moveMatch } from './keyboard'
import { detour, review, type Picks, type Choice, type Review } from './planning'
import { parseEstimate } from './estimates'
import { pointResults, routeTokens } from './places'
import { chartHint, correctedPlace, pointRestriction } from './checkpoints'
import { routeProximity } from './geodesy'
import { signedNM } from './waypointEdit'
import { type Model } from './model'
import { IconButton } from './ui'

export function RouteSearch({
  m,
  onPick,
  placeholder = 'Find an airport, navaid or fix',
  multiple = false,
  position,
  origin = false,
  replacing = false,
  onQuery,
}: {
  m: Model
  onPick: (wp: Waypoint[]) => boolean | void
  placeholder?: string
  multiple?: boolean
  position?: number
  origin?: boolean
  replacing?: boolean
  onQuery?: (value: string) => void
}) {
  const [q, query] = useState(() => (multiple ? readFlightDraft() : '')),
    [picks, select] = useState<Picks>({}),
    [resolving, resolve] = useState(false),
    [active, highlight] = useState(''),
    [open, toggle] = useState(false)
  const [pending, retry] = useState(() => multiple && draftAtRisk())
  const box = useRef<HTMLInputElement>(null),
    id = useId()
  const ready =
    m.cat.extensions.has('fixes') && m.cat.extensions.has('navaids') && m.cat.extensions.has('airways')
  const base = origin ? [] : replacing ? m.route.pts.filter((_, i) => i !== position) : m.route.pts
  const at = position ?? base.length
  function parse(v: Picks) {
    return review(m.cat, q, v, base, at, !multiple, m.library.custom)
  }
  const parsed: Review = useMemo(
    () => (resolving && q.trim() && ready ? parse(picks) : {}),
    [m.rev, m.cat, resolving, q, picks, at, m.route.pts, ready, m.library.custom],
  )
  const suggestions = useMemo(() => {
    if (!open || resolving || !q.trim()) return []
    const tokens = routeTokens(q, m.cat, m.library.custom)
    if (tokens.length !== 1 || tokens[0].point || tokens[0].error) return []
    return pointResults(m.cat, m.library.custom, q).map((wp) => ({ wp }) as Choice)
  }, [open, q, m.cat, m.rev, resolving, m.library.custom])
  const options = parsed.options || suggestions
  const correction = correctedPlace(q)
  const existing = routeLength(origin ? [] : m.route.pts)
  const initial = routeLength(base)
  const blocked = parsed.points?.map((p) => pointRestriction(p, m.now)).find(Boolean)
  const ids = matchIds(
    id,
    options.map((o) => o.wp),
  )
  const idx = ids.indexOf(active)
  const show = !!(open && q.trim())
  function reset(clear = false) {
    highlight('')
    toggle(false)
    select({})
    resolve(false)
    if (clear) {
      query('')
      if (multiple) retry(!storeFlightDraft(''))
    }
  }
  function submit(next: Picks, confirm = false) {
    toggle(true)
    resolve(true)
    select(next)
    highlight('')
    box.current?.focus({ preventScroll: true })
    if (!ready) return
    const r = parse(next)
    if (!r.points || r.error || r.points.some((p) => pointRestriction(p, m.now)) || (r.preview && !confirm))
      return
    if (onPick(r.points) !== false) reset(true)
  }
  function choose(wp: Waypoint) {
    if (pointRestriction(wp, m.now)) return
    if (!resolving) {
      const id = q.trim().toUpperCase()
      const exact = [...m.cat.exact(id), ...m.library.custom.filter((p) => p.id === id)]
      if (exact.length > 1) {
        submit({})
        return
      }
      if (onPick([wp]) !== false) reset(true)
      else {
        resolve(true)
        select({ 0: wp })
      }
    } else if (parsed.index != null) submit({ ...picks, [parsed.index]: wp })
  }
  function commit() {
    if (idx >= 0 && options[idx]) choose(options[idx].wp)
    else submit(picks, !!parsed.preview)
  }
  useEffect(() => {
    if (idx >= 0 && show) document.getElementById(active)?.scrollIntoView({ block: 'nearest' })
    if (active && idx < 0) highlight('')
  }, [idx, active, show])
  return (
    <div
      className="route-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          toggle(false)
          highlight('')
        }
      }}
    >
      <div className="input-wrap">
        <Search size={16} />
        <input
          ref={box}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={show}
          aria-controls={show ? id : undefined}
          aria-describedby={show ? id + '-status' : undefined}
          aria-activedescendant={show ? ids[idx] : undefined}
          autoCapitalize="characters"
          spellCheck={false}
          autoComplete="off"
          placeholder={placeholder}
          aria-label={placeholder}
          value={q}
          onFocus={() => toggle(true)}
          onClick={() => toggle(true)}
          onChange={(e) => {
            onQuery?.(e.target.value)
            query(e.target.value)
            if (multiple) retry(!storeFlightDraft(e.target.value))
            select({})
            resolve(false)
            highlight('')
            toggle(true)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!e.repeat) commit()
            } else if (e.key === 'Escape' && q) {
              e.stopPropagation()
              e.preventDefault()
              if (!show) onQuery?.('')
              reset(!show)
            } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              toggle(true)
              highlight(moveMatch(ids, active, e.key))
            }
          }}
        />
        {q && (
          <IconButton
            icon={multiple ? Plus : Check}
            title={multiple ? 'Add entered waypoints' : origin ? 'Use as origin' : 'Select point'}
            click={commit}
          />
        )}
      </div>
      {pending && (
        <div className="warn-inline" role="alert">
          Entry changes are only in memory. Copy your entry before reloading.{' '}
          <button type="button" className="inline-link" onClick={() => retry(!storeFlightDraft(q))}>
            Retry
          </button>
        </div>
      )}
      {show && (
        <>
          <div className="route-search-results">
            <div
              className={'entry-status' + (parsed.error ? ' invalid' : '')}
              role="status"
              id={id + '-status'}
            >
              {blocked ||
                (correction && !resolving
                  ? 'Did you mean ' + correction + '? Select to confirm.'
                  : !ready
                    ? 'Waiting for navigation data. Check data status if unavailable.'
                    : parsed.error
                      ? parsed.error + (!options.length ? '' : ' · ' + options.length + ' shown')
                      : parsed.ambiguous
                        ? 'Choose ' + parsed.token?.word + ' · ' + options.length + ' exact matches'
                        : parsed.token?.point
                          ? 'Confirm position · ' + coords(parsed.token.point, 6, m.prefs.dms)
                          : parsed.preview
                            ? 'Review airway order · ' + parsed.nm?.toFixed(1) + ' NM'
                            : options.length
                              ? options.length +
                                (options.length === 1 ? ' match' : ' matches') +
                                ' · ↑ ↓ to choose'
                              : 'Enter IDs or coordinates · Press Enter to review')}
              {parsed.hint && <small>{parsed.hint}</small>}
              {parsed.provisional && (
                <small>Distances use the first remaining matches until you choose each point.</small>
              )}
            </div>
            <div role="listbox" id={id} aria-label="Waypoint matches">
              {options.map(({ wp, nm, error }, i) => {
                const reason = pointRestriction(wp, m.now)
                const total = nm ?? initial + detour(base, at, wp)
                const proximity = origin ? '' : routeProximity(base, wp, at)
                return (
                  <button
                    key={ids[i]}
                    id={ids[i]}
                    tabIndex={-1}
                    type="button"
                    role="option"
                    aria-selected={idx === i}
                    aria-disabled={!!reason}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(wp)}
                    className={'lookup-result' + (idx === i ? ' pointed' : '')}
                  >
                    <span className="grow">
                      <span className="result-id">
                        <strong>{wp.id}</strong> {wp.uid ? 'User waypoint' : wp.type || 'Coordinates'}{' '}
                        {wp.st && ' · ' + wp.st}
                      </span>
                      <span className="result-name">
                        {wp.visual ? (wp.name === wp.id ? '' : wp.name + ' · ') + chartHint(wp) : wp.name}
                        {resolving && !wp.visual && wp.kind !== 'point'
                          ? ' · ' + coords(wp, 3, m.prefs.dms)
                          : ''}
                      </span>
                      {proximity && <small className="result-track">{proximity}</small>}
                      {(reason || error) && <small className="warn-inline">{reason || error}</small>}
                    </span>
                    {!origin && (base.length > 0 || nm != null) && (
                      <span className="dist">
                        {number(total, 1)} NM<small>{signedNM(total - existing)}</small>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            {parsed.preview && !parsed.error && !blocked && (
              <div className="airway-check">
                <b>{parsed.preview}</b>
                <p>{parsed.points?.map((p) => p.id).join(' → ')}</p>
                <small>Order only. Direction restrictions and minimum altitudes have not been evaluated.</small>
              </div>
            )}
          </div>
          <div className="row-actions entry-actions">
            {parsed.preview && !parsed.error && !blocked && (
              <button className="primary" onClick={() => submit(picks, true)}>
                Add route
              </button>
            )}
            {parsed.token?.point && (
              <button className="inline-link" onClick={() => m.go(parsed.token!.point!, 10)}>
                Locate
              </button>
            )}
            {(resolving || q) && (
              <button
                className="inline-link"
                onClick={() => {
                  box.current?.focus()
                  reset()
                }}
              >
                Cancel
              </button>
            )}
            <button
              className="inline-link"
              onClick={() => {
                onQuery?.('')
                reset(true)
                box.current?.focus()
              }}
            >
              Clear entry
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function Param({
  field,
  value,
  set,
  invalid,
}: {
  field: keyof typeof bounds
  value: number
  set: (n: number) => void
  invalid: (flag: boolean) => void
}) {
  const { label, min, max, step, unit } = bounds[field]
  const [raw, edit] = useState(String(value)),
    [touched, mark] = useState(false)
  const id = useId(),
    { error, value: next } = parseEstimate(field, raw)
  useEffect(() => {
    edit(String(value))
    mark(false)
  }, [value])
  const commit = () => {
    invalid(!!error)
    if (error) {
      mark(true)
      return
    }
    if (next === undefined) return
    if (next !== value) set(next)
    edit(String(next))
    mark(false)
  }
  return (
    <label className={'param' + (touched && error ? ' invalid' : '')}>
      <span>{label}</span>
      <span>
        <input
          aria-label={label}
          aria-invalid={!!(touched && error)}
          aria-describedby={id}
          value={raw}
          type="text"
          inputMode={step < 1 ? 'decimal' : 'numeric'}
          autoComplete="off"
          onChange={(e) => {
            invalid(!!parseEstimate(field, e.target.value).error)
            edit(e.target.value)
            mark(true)
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            }
            if (e.key === 'Escape') {
              e.stopPropagation()
              invalid(false)
              edit(String(value))
              mark(false)
            }
          }}
        />
        <small>{unit}</small>
      </span>
      <small className="param-range" id={id}>
        {min}–{max} {unit}
        {touched && error && (
          <strong role="alert">
            {error}. Last valid {value}. Esc to reset.
          </strong>
        )}
      </small>
    </label>
  )
}
