'use client'
import { rangeText, quantity } from './units'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Eye,
  EyeOff,
  Pencil,
  MapPin,
  MapPinned,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Redo2,
  Trash2,
  Undo2,
  ArrowUpDown,
  Check,
  Download,
  Plane,
  X,
  Scan,
  Bookmark,
  Layers,
} from 'lucide-react'
import { PlanVersion, usePlanReview } from './CompareDialog'
import Flights, { useFlightChanges } from './FlightTools'
import { ProcedureTools, SuggestedRoutes } from './ProcedureTools'
import { PhaseSummary } from './PhaseStudy'
import { Navlog, Summary, AircraftPanel } from './Navlog'
import { navlog, profileName } from './performance'
import { PlanNotices } from './NoticeEvidence'
import { ActiveReview } from './PlanLibrary'
import { copyPlan } from './library'
import { zoneLimits } from './airspace'
import { crossings, zoneKey } from './intersections'
import { noticeGroups } from './tfr'
import { invalidEstimates } from './estimates'
import { RouteSearch, Param } from './RouteEntry'
import { mergePoints, insert } from './planning'
import { nameOfPoint } from './waypointEdit'
import { type Model } from './model'
import {
  geodesic,
  type Airport,
  type Waypoint,
  type Route as Plan,
  pointError,
  routeError,
  bounds,
  pointGap,
  distance,
  bearing,
  deg,
  zTime,
  zoneName,
  zoneStyle,
  toWay,
  gpxtxt,
  notams,
} from './core'
import { relationAt, crossingTimes } from './profileSpace'
import { feedState } from './freshness'
import { obs } from './weather'
import { RouteProfile } from './RouteProfile'
import { IconButton, RowLink, PanelHead, Tabs, External, WxBadge, Close } from './ui'
function ZoneReview({ m }: { m: Model }) {
  const [doCheck, set] = useState(false)
  const r = m.route
  const rows = useMemo(() => {
    if (!doCheck) return []
    return crossings(r.pts, m.cat.zones.concat(m.wx.tfr, m.wx.sigmet, m.wx.airmet))
  }, [doCheck, r.pts, m.rev, m.wx.tfr, m.wx.sigmet, m.wx.airmet, m.cat])
  const missing = noticeGroups(m.wx.notices, m.wx.tfr).filter((g) => !g.areas.length).length
  const gaps = (['notices', 'tfr', 'sigmet', 'airmet'] as const).filter(
    (k) => feedState(m.status[k], m.now) !== 'Ready',
  )
  const incomplete = ['sua', 'controlled', 'transitions'].filter((k) => !m.cat.extensions.has(k))
  return (
    <div className="review">
      <RowLink
        icon={Layers}
        click={() => set(!doCheck)}
        aside={doCheck ? <span className="subtle">Hide</span> : null}
      >
        Airspace along route
      </RowLink>
      {doCheck && (
        <>
          <p className="muted">
            Geodesic chords up to 2 NM. Compares the entered MSL line with published limits. Activity and
            clearance unknown.
          </p>
          {!!(gaps.length || missing || incomplete.length) && (
            <p className="warn-inline">
              {missing > 0 &&
                quantity(missing, 'FAA notice') + (missing === 1 ? ' has' : ' have') + ' no mapped boundary. '}
              {gaps.length > 0 && 'Check source status for ' + gaps.join(', ') + '. '}
              {incomplete.length > 0 && 'Missing airspace data for ' + incomplete.join(', ') + '.'}
            </p>
          )}
          {rows.length ? (
            rows.map((row, i) => {
              const { z, p, nm, exit, touch, leg, lastLeg } = row
              return (
                <button
                  className="brief-row"
                  key={zoneKey(z) + i}
                  data-zone={zoneKey(z)}
                  onClick={() => m.locateZone(z, p)}
                >
                  <span style={{ background: zoneStyle(z).color }} />
                  <span className="grow">
                    <b>
                      {zoneName(z)} · {nm.toFixed(1)}
                      {touch ? '' : '–' + exit.toFixed(1)} NM
                    </b>
                    <small>
                      Leg {leg}
                      {lastLeg !== leg ? '–' + lastLeg : ''} · {touch ? 'Boundary contact · ' : ''}
                      {z.n}
                    </small>
                    <small>
                      {zoneLimits(z)} · {relationAt(z, r.alt).relation}
                      {z.type === 'sua' && ' · Activity unknown'}
                    </small>
                    <small>{crossingTimes(row, m.profileCursor.log)}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              )
            })
          ) : (
            <p className="muted">No horizontal intersections in loaded layers.</p>
          )}
        </>
      )}
    </div>
  )
}
export default function FlightPlan({ m }: { m: Model }) {
  const r = m.route,
    pts = r.pts
  const chartFields = [
    ...new Set(
      pts
        .filter((p) => p.kind === 'airport')
        .map((p) => m.cat.indexed.get(p.id))
        .filter(Boolean),
    ),
  ]
  const [page, tab] = useState('Route')
  const updates = useFlightChanges(m)
  const review = usePlanReview(m)
  const calc = useMemo(() => navlog(r), [r])
  const [naming, setNaming] = useState(false),
    [name, title] = useState(''),
    [clear, confirm] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const [merge, askMerge] = useState<{ base: Plan; points: Waypoint[] } | null>(null)
  const [position, insertAt] = useState<number | null>(null)
  const undo = m.timeline.back.at(-1)?.name,
    redo = m.timeline.forward.at(-1)?.name
  const at = position == null ? pts.length : Math.min(position, pts.length)
  function update(next: Waypoint[], name: string, fit = true) {
    const problem = pointError(next)
    if (problem) {
      if (mergePoints(next).length < next.length && next.length <= 75) askMerge({ base: r, points: next })
      m.notice(problem)
      return false
    }
    if (!m.changeRoute({ ...r, pts: next }, name)) return false
    confirm(false)
    askMerge(null)
    insertAt(null)
    if (fit && next.length) m.fit(next)
    return true
  }
  function add(points: Waypoint[]) {
    const ok = update(insert(pts, at, points), at === pts.length ? 'add points' : 'insert points')
    if (ok && at !== pts.length) m.setMode('browse')
    return ok
  }
  function swap(i: number, j: number) {
    const arr = pts.slice()
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    update(arr, 'move ' + pts[i].id, false)
  }
  const [bad, flag] = useState<Partial<Record<keyof typeof bounds, number>>>({})
  const [resetKey, reset] = useState(0)
  const invalid = (k: keyof typeof bounds) => (flagged: boolean) =>
    flag((s) => ({ ...s, [k]: flagged ? r[k] : undefined }))
  const invalidKeys = invalidEstimates(r, bad)
  useEffect(() => {
    // A restored plan can have a different value. Retire errors from prior mounts.
    flag((s) => Object.fromEntries(invalidEstimates(r, s).map((k) => [k, s[k]])))
  }, [r.speed, r.burn, r.alt])
  const blocked = invalidKeys.length > 0
  const problem = blocked ? 'Correct or reset invalid estimates first.' : routeError(r, 2)
  const linked = r.savedKey ? m.plans.find((x) => x.key === r.savedKey) : undefined
  const canUpdate = linked && r.savedRev === m.library.heads.get('plan/' + linked.key)?.[0]?.rev
  function wk(replace = false) {
    if (problem) {
      m.notice(problem)
      return
    }
    const nm = name.trim() || pts[0].id + ' – ' + pts.at(-1)!.id
    const copy = copyPlan(r, replace && linked ? linked.name : nm)
    const stored = m.savePlan(replace && canUpdate ? { ...copy, key: linked.key } : copy, true)
    setNaming(false)
    title('')
    if (stored) m.notice('Flight plan saved')
  }
  function exportGPX() {
    if (problem) {
      m.notice(problem)
      return
    }
    const blob = new Blob([gpxtxt(r)], { type: 'application/gpx+xml' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download =
      'Skyfoil-' + pts[0].id.replace(/\s+/g, '_') + '-' + pts.at(-1)!.id.replace(/\s+/g, '_') + '.gpx'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  const example = ['KPAO', 'KHAF', 'KMRY'].map((k) => m.cat.indexed.get(k)).filter(Boolean) as Airport[]
  return (
    <>
      <PanelHead
        title={m.mode === 'add' ? 'Flight plan · Adding' : 'Flight plan'}
        close={() => m.choose(null)}
        extra={
          pts.length ? (
            <>
              <button className="route-return" onClick={m.returnToEdit}>
                Edit · {rangeText(calc.nm, m.prefs.metric)}
              </button>
              <IconButton
                title={m.quietRoute ? 'Restore route labels' : 'Hide route labels'}
                icon={m.quietRoute ? Eye : EyeOff}
                click={m.toggleRouteLabels}
              />
              <IconButton title="Fit route on map" icon={Scan} click={() => m.fit(pts)} />
            </>
          ) : null
        }
      />
      <Tabs
        options={['Route', 'Navlog', 'Aircraft', 'Flights']}
        value={page}
        set={(page) => {
          if (blocked && page !== 'Route') {
            m.notice(problem)
            return
          }
          tab(page)
          if (page !== 'Route' && m.mode === 'add') m.setMode('browse')
        }}
      />
      {page === 'Route' && pts.length > 1 && (
        <div className="route-totals">
          <Summary r={r} metric={m.prefs.metric} warning={false} />
        </div>
      )}
      {review.dialog}
      {review.result}
      {page !== 'Flights' && updates.length > 0 && (
        <button className="flight-alert" onClick={() => (blocked ? m.notice(problem) : tab('Flights'))}>
          Draft changes · {updates.length} · Review
        </button>
      )}
      <div className="scroll-pane detail-body" hidden={page !== 'Flights'}>
        <Flights m={m} updates={updates} compare={review.open} />
      </div>
      {page === 'Navlog' && (
        <div className="scroll-pane detail-body navlog-content">
          <PlanVersion m={m} review={review} />
          <Navlog m={m} settings={() => tab('Aircraft')} />
        </div>
      )}
      {page === 'Aircraft' && (
        <div className="scroll-pane detail-body aircraft-content">
          <AircraftPanel m={m} />
        </div>
      )}
      <div className="scroll-pane detail-body route-content" ref={log} hidden={page !== 'Route'}>
        <ActiveReview m={m} />
        {!!review.list.length && <PlanVersion m={m} review={review} disabled={blocked} />}
        {pts.length > 0 && (
          <label className="pair-label">
            Insert at
            <select
              value={at}
              aria-label="Insertion position"
              onChange={(e) => insertAt(+e.target.value === pts.length ? null : +e.target.value)}
            >
              <option value={pts.length}>End of plan</option>
              {pts.map((p, i) => (
                <option key={i} value={i}>
                  {i
                    ? nameOfPoint(pts[i - 1], i - 1) + ' → ' + nameOfPoint(p, i)
                    : 'Before ' + nameOfPoint(p, i)}{' '}
                  · #{i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <RouteSearch m={m} onPick={add} multiple position={at} placeholder="Add IDs, e.g. KPAO KHAF KMRY" />
        {merge?.base === r && (
          <div className="confirm">
            <span>{pointError(merge.points)}</span>
            <button onClick={() => update(mergePoints(merge.points), 'merge duplicates')}>Merge</button>
            <button onClick={() => askMerge(null)}>Cancel</button>
          </div>
        )}
        {pts.length >= 2 && (
          <>
            {calc.warning && <p className="warn-inline">{calc.warning}</p>}
            <PhaseSummary m={m} settings={() => (blocked ? m.notice(problem) : tab('Aircraft'))} />
            <RouteProfile m={m} />
          </>
        )}
        {!!chartFields.length && (
          <div className="route-charts">
            <b>Route charts</b>
            {chartFields.map(
              (a) =>
                a && (
                  <button
                    key={a.id}
                    type="button"
                    className="inline-link"
                    title={'View charts for ' + a.id}
                    onClick={() => m.show(a, 'Charts')}
                  >
                    {a.id}
                    <ChevronRight size={13} />
                  </button>
                ),
            )}
          </div>
        )}
        <PlanNotices m={m} />
        <ProcedureTools m={m} />
        <SuggestedRoutes m={m} />
        {!pts.length && (
          <div className="plan-empty">
            <div className="plan-path">
              <MapPin size={23} />
              <div />
              <Plane size={21} />
              <div />
              <MapPin size={23} />
            </div>
            <h3>Choose a departure</h3>
            <p>
              Enter airport IDs or select points on the map. Add a destination to see distance, time and trip
              fuel.
            </p>
            {example.length === 3 && (
              <button
                className="inline-link"
                onClick={() => {
                  add(example.map(toWay))
                  m.setMode('browse')
                }}
              >
                Try a Bay Area route
              </button>
            )}
          </div>
        )}
        <div className="route-list">
          {pts.map((p, i) => {
            const a = i ? pts[i - 1] : null
            const field = p.kind === 'airport' ? m.cat.indexed.get(p.id) : null
            const wx = field ? obs(field, m.wx) : undefined
            const nm = a ? distance(a, p) : 0
            return (
              <div key={i + p.id} className="route-line">
                {a && (
                  <button
                    className="leg"
                    title={'Insert between ' + a.id + ' and ' + p.id}
                    onClick={() => m.insertPoint({ at: i, point: geodesic(a, p, 0.5) })}
                  >
                    <span>{nm < pointGap ? 'Undefined' : deg(bearing(a, p)) + 'T'}</span>
                    <i />
                    <span>{rangeText(nm, m.prefs.metric, nm < 0.1 ? 2 : 1)}</span>
                    <i />
                    <span>{Math.round(calc.rows[i - 1].hours * 60)} min</span>
                    <b>＋</b>
                  </button>
                )}
                <div className="point-line">
                  <span className="pin-number">{i + 1}</span>
                  <button
                    className="grow"
                    data-route-point={i}
                    onClick={() => m.fit([p], true, 10)}
                    title="Center on waypoint"
                  >
                    <b>{nameOfPoint(p, i)}</b>
                    <small>
                      {p.id !== nameOfPoint(p, i) ? p.id + ' · ' : ''}
                      {p.name === p.id && p.visual ? p.type : p.name}
                      {p.st && ' · ' + p.st}
                      {p.via && ' · ' + p.via}
                    </small>
                  </button>
                  {wx && (
                    <button onClick={() => field && m.show(field, 'Weather', true)} title="View weather">
                      <WxBadge small metar={wx} now={m.now} />
                    </button>
                  )}
                  <IconButton
                    icon={Pencil}
                    size={15}
                    title={'Edit waypoint ' + (i + 1) + ' · ' + p.id}
                    click={() => m.insertPoint({ replace: true, at: i, point: p })}
                  />
                  <div className="shuffle">
                    <IconButton
                      icon={ChevronUp}
                      click={() => swap(i, i - 1)}
                      title={'Move ' + p.id + ' up'}
                      size={15}
                      disabled={i === 0}
                    />
                    <IconButton
                      icon={ChevronDown}
                      click={() => swap(i, i + 1)}
                      title={'Move ' + p.id + ' down'}
                      size={15}
                      disabled={i === pts.length - 1}
                    />
                  </div>
                  <IconButton
                    icon={X}
                    size={16}
                    title={'Remove ' + p.id}
                    click={() =>
                      update(
                        pts.filter((_, j) => j !== i),
                        'remove ' + p.id,
                      )
                    }
                  />
                </div>
              </div>
            )
          })}
        </div>
        {pts.length > 1 && (
          <p className="subtle leg-guide">
            Drag a leg to insert. Drag a free point to move it, or use the pencil to edit or replace it.
          </p>
        )}
        <button
          className={'map-add ' + (m.mode === 'add' ? 'active' : '')}
          aria-pressed={m.mode === 'add'}
          onClick={(e) => {
            const focus = m.mode !== 'add' && e.detail === 0
            m.setMode(m.mode === 'add' ? 'browse' : 'add')
            if (focus) requestAnimationFrame(() => m.focusMap())
          }}
        >
          {m.mode === 'add' ? <Check size={17} /> : <MapPinned size={17} />}
          {m.mode === 'add' ? 'Done adding map points' : 'Add points on map'}
        </button>
        {pts.length > 0 && (
          <div className="route-tools">
            {pts.length > 1 && (
              <button onClick={() => update([...pts].reverse(), 'reverse')}>
                <ArrowUpDown size={15} />
                Reverse
              </button>
            )}
            <button onClick={() => confirm(!clear)}>
              <Trash2 size={15} />
              Clear
            </button>
          </div>
        )}
        {clear && (
          <div className="confirm">
            <span>Clear this flight plan?</span>
            <button
              onClick={() => {
                update([], 'clear')
                m.setMode('browse')
              }}
            >
              Clear plan
            </button>
            <button onClick={() => confirm(false)}>Cancel</button>
          </div>
        )}
        {(undo || redo) && (
          <div className="route-tools history-tools">
            {undo && (
              <button onClick={() => m.undo()}>
                <Undo2 size={15} />
                Undo {undo}
              </button>
            )}
            {redo && (
              <button onClick={() => m.undo(true)}>
                <Redo2 size={15} />
                Redo {redo}
              </button>
            )}
          </div>
        )}
        <div className="section-heading divider">
          <h3>Estimates</h3>
        </div>
        {r.profile && (
          <button className="inline-link" onClick={() => (blocked ? m.notice(problem) : tab('Aircraft'))}>
            {profileName(r)} · version {zTime(r.profile.aircraft.ts, true)}
          </button>
        )}
        <div className="params" key={resetKey}>
          <Param
            field="speed"
            key={'speed' + r.speed}
            invalid={invalid('speed')}
            value={r.speed}
            set={(speed) => m.changeRoute({ ...r, speed }, 'groundspeed')}
          />
          <Param
            field="burn"
            key={'burn' + r.burn}
            invalid={invalid('burn')}
            value={r.burn}
            set={(burn) => m.changeRoute({ ...r, burn }, 'fuel burn')}
          />
          <Param
            field="alt"
            key={'alt' + r.alt}
            invalid={invalid('alt')}
            value={r.alt}
            set={(alt) => m.changeRoute({ ...r, alt }, 'altitude')}
          />
        </div>
        <p className="subtle">
          {calc.assumptions} Trip fuel excludes taxi and reserves.{' '}
          {calc.vertical
            ? 'The GS input applies only to the constant-speed fallback.'
            : r.profile && 'Cruise edits apply to this plan only.'}
        </p>
        {pts.length > 1 && <ZoneReview m={m} />}
        {linked && !canUpdate && (
          <p className="warn-inline">
            This saved plan was updated separately. Save a copy to preserve both versions.
          </p>
        )}
        <div className="column-links">
          <External href={notams}>FAA NOTAM search</External>
          <External href="https://www.1800wxbrief.com/">Flight Service briefing</External>
        </div>
      </div>
      {blocked && (
        <div className="invalid-estimates" role="alert">
          <span>
            Invalid {invalidKeys.map((k) => bounds[k].label.toLowerCase()).join(', ')}. Save and export paused.
          </span>
          <button
            className="secondary"
            onClick={() => {
              reset((n) => n + 1)
              flag({})
            }}
          >
            Use {invalidKeys.map((k) => r[k] + ' ' + bounds[k].unit).join(', ')}
          </button>
        </div>
      )}
      {naming && pts.length > 1 ? (
        <form
          className="card-footer"
          onSubmit={(e) => {
            e.preventDefault()
            wk()
          }}
        >
          <input
            className="field"
            aria-label="Plan name"
            autoFocus
            value={name}
            maxLength={65}
            onChange={(e) => title(e.target.value)}
            placeholder={pts[0].id + ' – ' + pts.at(-1)!.id}
          />
          <button type="submit" className="primary" disabled={!!problem}>
            {linked ? 'Save as' : 'Save'}
          </button>
          {canUpdate && (
            <button
              type="button"
              className="secondary"
              disabled={!!problem}
              title={'Update ' + linked.name}
              onClick={() => wk(true)}
            >
              Update
            </button>
          )}
          <Close click={() => setNaming(false)} />
        </form>
      ) : (
        <div className="card-footer">
          <button
            className="primary"
            disabled={!!problem}
            title={problem || undefined}
            onClick={() => setNaming(true)}
          >
            <Bookmark size={17} />
            Save plan
          </button>
          <button className="secondary" onClick={exportGPX} disabled={!!problem} title={problem || undefined}>
            <Download size={16} />
            GPX
          </button>
        </div>
      )}
    </>
  )
}
