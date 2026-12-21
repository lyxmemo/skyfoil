import { quantity, clockAt } from './units'
import { useMemo, useState } from 'react'
import { History, Trash2, Route as RouteIcon, Pencil, ChevronRight } from 'lucide-react'
import { coords, cycle, distance, routeLength, zTime, type SavedRoute, type Route, type Waypoint } from './core'
import { readyForReview, revalidate, reviewed } from './revalidate'
import { IconButton } from './ui'
import { type Model } from './model'
import { PlanSummary } from './LibraryTools'
import { savedPlan, filterPlans } from './library'
import { pointId } from './planning'

export function RouteReview({
  m,
  r,
  load,
  close,
}: {
  m: Model
  r: Route
  load: (v: Route) => void
  close: () => void
}) {
  const [picks, set] = useState<Record<number, Waypoint>>({})
  const issues = revalidate(r, m.cat),
    ready = readyForReview(m.cat, r)
  return (
    <section className="route-review">
      <b>
        Directory review · {r.sourceCycle || 'Unknown'} → {cycle.plateCycle}
      </b>
      {!ready ? (
        <p role="status">Waiting for the current directory. The original coordinates are preserved.</p>
      ) : (
        <>
          {!issues.length && <p>No changed directory points found. Custom coordinates remain unchanged.</p>}
          {issues.map(({ index, old, matches, reason }) => (
            <div className="revision" key={index}>
              <b>
                #{index + 1} · {old.id} · {reason}
              </b>
              <button
                className={'review-pick' + (picks[index] === old ? ' chosen' : '')}
                aria-pressed={picks[index] === old}
                onClick={() => set({ ...picks, [index]: old })}
              >
                Keep saved · {old.name}
                <small>
                  {coords(old, 6, m.prefs.dms)} · {old.sourceCycle || 'Unknown cycle'}
                </small>
              </button>
              {matches.map((p) => (
                <button
                  key={pointId(p)}
                  className={
                    'review-pick' +
                    (picks[index] !== old && picks[index] && pointId(picks[index]) === pointId(p)
                      ? ' chosen'
                      : '')
                  }
                  onClick={() => set({ ...picks, [index]: p })}
                >
                  Use {p.name} · {p.type} {p.st}
                  <small>
                    {coords(p, 6, m.prefs.dms)} · {distance(p, old).toFixed(3)} NM from saved
                  </small>
                </button>
              ))}
            </div>
          ))}
        </>
      )}
      {!!issues.length && ready && (
        <button
          className="inline-link"
          onClick={() => set(Object.fromEntries(issues.map((i) => [i.index, i.old])))}
        >
          Keep all saved coordinates
        </button>
      )}
      <PlanSummary p={reviewed(r, picks)} />
      <div className="row-actions">
        <button
          className="primary"
          disabled={!ready || issues.some((i) => !picks[i.index])}
          onClick={() => load(reviewed(r, picks))}
        >
          Use reviewed plan
        </button>
        <button className="secondary" onClick={close}>
          Cancel
        </button>
      </div>
    </section>
  )
}
export function ActiveReview({ m }: { m: Model }) {
  const r = m.route
  const [open, toggle] = useState(false)
  const issues = useMemo(
    () => (r.reviewedCycle === cycle.plateCycle || !readyForReview(m.cat, r) ? [] : revalidate(r, m.cat)),
    [m.cat, m.rev, r],
  )
  if (!issues.length) return null
  return open ? (
    <RouteReview
      key={m.library.heads.get('active')?.[0]?.rev}
      r={r}
      m={m}
      load={(v) => {
        if (m.changeRoute(v, 'directory review')) toggle(false)
      }}
      close={() => toggle(false)}
    />
  ) : (
    <button className="directory-alert" onClick={() => toggle(true)}>
      {quantity(issues.length, 'point')} {issues.length === 1 ? 'needs' : 'need'} review · original coordinates
      in use <ChevronRight size={15} />
    </button>
  )
}
function PlanRow({ m, r, compare }: { m: Model; r: SavedRoute; compare: () => void }) {
  const [action, select] = useState(''),
    [name, title] = useState(r.name)
  const key = 'plan/' + r.key
  const items = m.library.groups.get(key) || []
  const latest = m.library.heads.get(key)?.[0]
  function load(plan: Route) {
    const { key: _k, name: _n, ts: _t, incomplete: _incomplete, ...data } = plan as SavedRoute
    const next = { ...data, savedKey: r.key, savedRev: latest?.rev }
    if (!m.changeRoute(next, 'load plan')) return
    m.activate('route')
    m.fit(plan.pts)
    select('')
  }
  function restore() {
    if (m.route.pts.length || !readyForReview(m.cat, r) || revalidate(r, m.cat).length) select('load')
    else load(r)
  }
  return (
    <article className="saved-plan">
      <div>
        <button className="grow" onClick={restore} title="Load plan">
          <b>{r.name}</b>
          <small>{r.pts.map((p) => p.id).join(' → ')}</small>
          <small>
            {r.incomplete ? 'Unfinished · 1 waypoint' : routeLength(r.pts).toFixed(1) + ' NM'} · {r.speed} kt ·{' '}
            {r.alt} ft · {r.sourceCycle || 'Unknown cycle'}
          </small>
          <small>Modified {clockAt(r.ts)}</small>
        </button>
        <IconButton
          title="Rename plan"
          icon={Pencil}
          size={15}
          click={() => {
            title(r.name)
            select(action === 'rename' ? '' : 'rename')
          }}
        />
        <IconButton title="Delete saved plan" icon={Trash2} size={16} click={() => select('delete')} />
      </div>
      <section className="plan-actions">
        <button className="inline-link" onClick={compare}>
          Compare
        </button>
        {items.length > 1 && (
          <button className="inline-link" onClick={() => select(action === 'history' ? '' : 'history')}>
            <History size={14} />
            Versions
          </button>
        )}
      </section>
      {action === 'history' && (
        <section>
          {items
            .filter((a) => a.rev !== latest?.rev)
            .map((a) =>
              savedPlan(a.value) ? (
                <div key={a.rev} className="revision">
                  <small>{zTime(a.at, true)}</small>
                  <PlanSummary p={a.value} />
                  <button
                    className="inline-link"
                    onClick={() => m.savePlan({ ...(a.value as SavedRoute), ts: Date.now() })}
                  >
                    Restore this version
                  </button>
                </div>
              ) : null,
            )}
        </section>
      )}
      {action === 'rename' && (
        <form
          className="row-actions"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) {
              m.savePlan({ ...r, name: name.trim(), ts: Date.now() })
              select('')
            }
          }}
        >
          <input
            autoFocus
            className="field"
            aria-label="New plan name"
            type="text"
            maxLength={65}
            value={name}
            onChange={(e) => title(e.target.value)}
          />
          <button type="submit" className="secondary" disabled={!name.trim()}>
            Rename
          </button>
          <button type="button" className="inline-link" onClick={() => select('')}>
            Cancel
          </button>
        </form>
      )}
      {action === 'load' && (
        <section>
          <p className="muted">
            {m.route.pts.length
              ? 'Replace the active plan? Changes can be undone.'
              : 'Confirm saved positions.'}
          </p>
          <RouteReview m={m} r={r} load={load} close={() => select('')} />
        </section>
      )}
      {action === 'delete' && (
        <div className="confirm">
          <span>Delete plan?</span>
          <button
            onClick={() => {
              m.library.put(key, null)
              select('')
            }}
          >
            Delete
          </button>
          <button onClick={() => select('')}>Cancel</button>
        </div>
      )}
    </article>
  )
}
export function PlanLibrary({ m }: { m: Model }) {
  const [term, query] = useState(''),
    [from, origin] = useState(''),
    [to, dest] = useState('')
  const [compare, pick] = useState<SavedRoute[]>([])
  const [since, after] = useState(''),
    [through, before] = useState('')
  const filtered = filterPlans(m.plans, term, from, to, since, through)
  function reset() {
    query('')
    origin('')
    dest('')
    after('')
    before('')
  }
  const trash = m.library.latest.filter((v) => v.key.startsWith('plan/') && v.value === null)
  return (
    <>
      <div className="section-heading divider">
        <h3>Flight plans</h3>
        <span className="count">{filtered.length}</span>
      </div>
      {(m.plans.length > 0 || term || from || to || since || through) && (
        <>
          <input
            className="field"
            value={term}
            aria-label="Filter saved plans"
            onChange={(e) => query(e.target.value)}
            placeholder="Plan name, note or waypoint"
          />
          <div className="compact-fields">
            <input
              className="field"
              aria-label="Saved origin"
              value={from}
              onChange={(e) => origin(e.target.value)}
              placeholder="From"
            />
            <input
              className="field"
              aria-label="Saved destination"
              value={to}
              onChange={(e) => dest(e.target.value)}
              placeholder="To"
            />
            <button className="inline-link" onClick={reset}>
              Reset
            </button>
          </div>
          <details className="transfer date-filters">
            <summary>
              Modified date · UTC{since || through ? ' · ' + (since || 'Any') + ' – ' + (through || 'Any') : ''}
            </summary>
            <div className="date-pair">
              <label>
                From
                <input
                  className="field"
                  aria-label="Modified on or after UTC"
                  type="date"
                  value={since}
                  max={through || '9999-12-31'}
                  onChange={(e) => after(e.target.value)}
                />
              </label>
              <label>
                Through
                <input
                  className="field"
                  aria-label="Modified on or before UTC"
                  type="date"
                  value={through}
                  max="9999-12-31"
                  min={since || '1970-01-01'}
                  onChange={(e) => before(e.target.value)}
                />
              </label>
            </div>
            {since && through && since > through && (
              <p role="alert" className="warn-inline">
                Choose an end date on or after the start date.
              </p>
            )}
          </details>
        </>
      )}
      {!!compare.length && (
        <section className="compare">
          <div className="section-heading">
            <b>Compare plans</b>
            <button className="inline-link" onClick={() => pick([])}>
              Close
            </button>
          </div>
          <div className="compare-cols">
            <PlanSummary p={compare[0]} />
            {compare[1] ? (
              <PlanSummary p={compare[1]} />
            ) : m.route.pts.length ? (
              <PlanSummary p={{ ...m.route, name: 'Active' }} />
            ) : (
              <p>Choose another plan below.</p>
            )}
          </div>
        </section>
      )}
      {filtered.map((r) => (
        <PlanRow
          m={m}
          r={r}
          key={r.key + '-' + m.library.heads.get('plan/' + r.key)?.[0]?.rev}
          compare={() => pick((old) => [...old.filter((p) => p.key !== r.key), r].slice(-2))}
        />
      ))}
      {!filtered.length && (
        <div className="empty">
          <RouteIcon size={23} />
          {m.plans.length ? 'No plans match.' : 'Save a flight plan with at least two points.'}
          {m.plans.length ? (
            <button className="inline-link" onClick={reset}>
              Clear filters
            </button>
          ) : (
            <button className="inline-link" onClick={() => m.activate('route')}>
              Open flight planner
            </button>
          )}
        </div>
      )}
      {!!trash.length && (
        <details className="transfer">
          <summary>Deleted plans · {trash.length}</summary>
          {trash.map((t) => {
            const last = m.library.groups.get(t.key)?.find((v) => savedPlan(v.value))?.value as
              | SavedRoute
              | undefined
            if (!last) return null
            return (
              <div className="revision" key={t.key}>
                <PlanSummary p={last} />
                <button className="inline-link" onClick={() => m.savePlan({ ...last, ts: Date.now() })}>
                  Restore deleted plan
                </button>
              </div>
            )
          })}
        </details>
      )}
    </>
  )
}
