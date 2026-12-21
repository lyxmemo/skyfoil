import { useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Model } from './model'
import { near, pointWay, toWay, coords, distance, type Waypoint } from './core'
import { pointConflict } from './myPoints'
import { pointId } from './planning'
import type { Drop } from './legEdit'
import { pointRestriction, chartHint } from './checkpoints'
import {
  editAnchor,
  editChoice,
  legDelta,
  movementNM,
  nameOfPoint,
  openEdit,
  pointPreview,
  signedNM,
  type PointEdit,
} from './waypointEdit'
import { RouteSearch } from './RouteEntry'
import { PanelHead } from './ui'
import { coordinateText, readDecimalPair, type DecimalPair } from './coordinates'
import { PointCoordinates } from './PointCoordinates'
import { canRelocate } from './legEdit'

type Input = { m: Model; edit: PointEdit; close: () => void; preview: (v: Drop | null) => void }
export function InsertPoint({ m, edit, close, preview }: Input) {
  const ref = useRef<HTMLDialogElement>(null),
    guard = useRef(false)
  const [s, dispatch] = useReducer(editChoice, edit, openEdit)
  const { at, generation, selected } = s
  const pts = edit.base.pts,
    replace = !!edit.replace,
    old = replace ? pts[edit.at] : undefined
  const [view, mode] = useState<'find' | 'adjust'>(old && canRelocate(old) && !edit.dragged ? 'adjust' : 'find')
  const [query, typing] = useState('')
  const [serial, restart] = useState(0)
  const [scope, saveTo] = useState('route')
  const [uid] = useState(() => crypto.randomUUID())
  const [origVersion] = useState(() => (old?.uid ? m.library.version('point/' + old.uid) : undefined))
  const [code, setCode] = useState(''),
    [title, setTitle] = useState('')
  const source = old?.uid ? m.library.custom.find((p) => p.uid === old.uid) : undefined
  const [raw, text] = useState(() => coordinateText(edit.point))
  const target = useMemo(() => editAnchor(edit, at), [edit, at])
  const choices = useMemo(
    () => [
      pointWay(target),
      ...near(m.cat.airports, target, 4, (v) => v.kind === 'A').map((x) => toWay(x.a)),
      ...near(m.cat.navs, target, 3).map((x) => toWay(x.a)),
      ...near(m.cat.fixes, target, 4).map((x) => toWay(x.a)),
    ],
    [target, m.cat, m.rev],
  )
  const prior = pts[at - 1],
    after = pts[at + Number(replace)]
  const selectedFree = selected && canRelocate(selected) && !selected.uid
  const writing = selectedFree && scope !== 'route'
  const saved = useMemo<Waypoint | undefined>(
    () =>
      !writing
        ? undefined
        : {
            ...(scope === 'update' ? source : {}),
            kind: 'point',
            type: 'User waypoint',
            id: scope === 'update' ? source?.id || '' : code.toUpperCase().trim(),
            name: scope === 'update' ? source?.name || '' : title.trim(),
            uid: scope === 'update' ? source?.uid : uid,
            lat: selected!.lat,
            lon: selected!.lon,
          },
    [scope, source, writing, selected, code, title, uid],
  )
  const privateError =
    saved &&
    (scope === 'update' &&
    (!source ||
      m.library.version('point/' + source.uid) !== origVersion ||
      m.library.conflicts.has('point/' + source.uid))
      ? 'The user waypoint changed. Close and review the library.'
      : pointConflict(saved, m.library.custom, m.cat) ||
        (!m.cat.extensions.has('airways') ? 'Waiting for the full directory.' : ''))
  const selectedGone =
    selected?.uid &&
    !m.library.custom.some(
      (p) => p.uid === selected.uid && pointId(p) === pointId(selected) && p.name === selected.name,
    )
  const { plan, error } = pointPreview(
    edit,
    saved ? { ...s, selected: saved } : s,
    m.route,
    m.library.version('active'),
  )
  const problem =
    error ||
    (m.library.conflicts.has('active') ? 'Resolve the active plan conflict in Saved first.' : '') ||
    (selected ? pointRestriction(selected, m.now) : '') ||
    privateError ||
    (selectedGone ? 'The selected user waypoint changed. Select it again.' : '')
  const ready = plan && !problem
  const p = ready ? plan.point : undefined
  useLayoutEffect(() => {
    preview(p ? { at, replace, point: p } : null)
  }, [preview, p, replace, at])
  useLayoutEffect(() => {
    const dlg = ref.current!
    const prior = document.activeElement
    dlg.showModal()
    return () => {
      dlg.close()
      if (prior instanceof HTMLElement && prior.isConnected && !guard.current)
        prior.focus({ preventScroll: true })
    }
  }, [])
  function clear(q = '') {
    dispatch({ type: 'input' })
    typing(q)
    saveTo('route')
  }
  function choose(point: Waypoint) {
    dispatch({ type: 'pick', generation, at, point })
    typing('')
    saveTo('route')
  }
  function pickNearby(wp: Waypoint) {
    choose(wp)
    restart((n) => n + 1)
  }
  function selectMode(next: typeof view) {
    if (next === view) return
    text(coordinateText(selected || target))
    clear()
    mode(next)
  }
  function adjust(next: DecimalPair) {
    text(next)
    saveTo('route')
    dispatch({ type: 'adjust', point: readDecimalPair(next).point })
  }
  function apply() {
    if (!plan || !ready || guard.current) return
    const expected: Record<string, string | undefined> = { active: edit.revision }
    if (saved?.uid) expected['point/' + saved.uid] = scope === 'update' ? origVersion : undefined
    if (selected?.uid) expected['point/' + selected.uid] = m.library.version('point/' + selected.uid)
    if (!m.library.matches(expected)) {
      m.notice('The plan or user point changed. Review the latest version.')
      return
    }
    guard.current = true
    if (
      !m.changeRoute(
        { ...m.route, pts: plan.next },
        plan.label.toLowerCase().split(' ')[0] + plan.label.slice(plan.verb.length),
        saved,
      )
    ) {
      guard.current = false
      return
    }
    close()
    m.activate('route')
    m.fit(plan.next, true, undefined, plan.at)
  }
  const titleText = old
    ? (canRelocate(old) ? 'Move or replace' : 'Replace') + ' #' + (at + 1) + ' · ' + nameOfPoint(old, at)
    : 'Insert waypoint'
  return (
    <dialog
      ref={ref}
      className={'insert-dialog point-edit' + (query ? ' querying' : '')}
      aria-label={titleText}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <PanelHead title={titleText} close={close} />
      <div className="insert-overview">
        {old ? (
          <div className="row-actions edit-kind">
            <button className="secondary" aria-pressed={view === 'find'} onClick={() => selectMode('find')}>
              Replace point
            </button>
            <button className="secondary" aria-pressed={view === 'adjust'} onClick={() => selectMode('adjust')}>
              {canRelocate(old) ? 'Edit coordinates' : 'New free point'}
            </button>
          </div>
        ) : (
          <select
            value={at}
            aria-label="Choose insertion leg"
            onChange={(e) => {
              dispatch({ type: 'leg', at: +e.target.value })
              typing('')
              saveTo('route')
            }}
          >
            {pts.slice(1).map((wp, i) => (
              <option key={i} value={i + 1}>
                Leg {i + 1} · {nameOfPoint(pts[i], i)} → {nameOfPoint(wp, i + 1)}
              </option>
            ))}
          </select>
        )}
        <div className="point-state" role="status" aria-live="polite">
          {problem ? (
            <strong className="warn-inline">{problem}</strong>
          ) : ready ? (
            <>
              <b>
                {nameOfPoint(plan.point, at)}
                {plan.point.id !== plan.point.name && ' · ' + plan.point.name}
              </b>
              <div>
                {coords(plan.point, 6, m.prefs.dms)} · {plan.point.type || 'Coordinate'}
              </div>
              <strong>
                {signedNM(plan.delta)} · {plan.nm.toFixed(1)} NM total
              </strong>
            </>
          ) : (
            <span>
              {view === 'adjust'
                ? 'Enter new coordinates to preview.'
                : 'No point selected · Choose a result to preview.'}
            </span>
          )}
        </div>
      </div>
      <div className="scroll-pane detail-body edit-body">
        {view === 'find' ? (
          <RouteSearch
            key={at + '-' + serial}
            position={at}
            replacing={replace}
            m={m}
            onQuery={clear}
            onPick={(list) => {
              if (list.length !== 1) return false
              choose(list[0])
            }}
            placeholder={replace ? 'Find a replacement' : 'Search for an insertion point'}
          />
        ) : (
          <PointCoordinates value={raw} onChange={adjust} />
        )}
        {old && (
          <p className="point-origin">
            <b>
              Original #{at + 1} · {nameOfPoint(old, at)}
            </b>
            <br />
            {coords(old, 6, m.prefs.dms)}
            {ready ? ' · ' + movementNM(plan.movement) + ' from original' : ''}
            {!canRelocate(old) && (
              <small>Replaces this occurrence only. Published positions stay unchanged.</small>
            )}
          </p>
        )}
        {ready && (
          <div className="edit-legs">
            {prior && (
              <span>
                {nameOfPoint(prior, at - 1)} → #{at + 1} <b>{distance(prior, plan.point).toFixed(1)} NM</b>
              </span>
            )}
            {after && (
              <span>
                #{at + 1} → {nameOfPoint(after, at + 1)} <b>{distance(plan.point, after).toFixed(1)} NM</b>
              </span>
            )}
          </div>
        )}
        {selected?.visual && (
          <small className="result-track">
            {chartHint(selected)} · {selected.st}
          </small>
        )}
        {selectedFree && (
          <div className="edit-scope">
            <label>
              Apply to
              <select className="field" value={scope} onChange={(e) => saveTo(e.target.value)}>
                <option value="route">This route only · free point</option>
                <option value="copy">Route + new user waypoint</option>
                {source && <option value="update">Route + update {source.id} in Library</option>}
              </select>
            </label>
            {scope === 'copy' && (
              <>
                <input
                  className="field"
                  aria-label="New user waypoint ID"
                  placeholder="New ID"
                  value={code}
                  maxLength={20}
                  onChange={(e) => setCode(e.target.value)}
                />
                <input
                  className="field"
                  aria-label="New user waypoint name"
                  placeholder="Name"
                  value={title}
                  maxLength={180}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </>
            )}
            {scope === 'update' && source && old && (
              <small className={source.lat !== old.lat || source.lon !== old.lon ? 'warn-inline' : ''}>
                Current library position · {coords(source, 6, m.prefs.dms)}.{' '}
                {(source.lat !== old.lat || source.lon !== old.lon) &&
                  'This route contains an earlier position.'}
              </small>
            )}
            {writing && (
              <small>
                Saved plans and flight drafts keep their coordinates. Route undo only changes the route.
              </small>
            )}
          </div>
        )}
        {view === 'find' && !query && (
          <>
            <p className="muted">Near {coords(target, 6, m.prefs.dms)}</p>
            {choices.map((wp, i) => (
              <button
                type="button"
                key={pointId(wp) + '-' + i}
                className="near-choice"
                aria-pressed={!!selected && pointId(wp) === pointId(selected)}
                onClick={() => pickNearby(wp)}
              >
                <span className="grow">
                  <b>{!i && !old && (!edit.dragged || at !== edit.at) ? 'Use leg midpoint' : wp.id}</b>{' '}
                  {wp.type || 'Coordinate'} {wp.st}
                  <small>{!i ? coords(wp, 6, m.prefs.dms) : wp.name}</small>
                </span>
                <span>
                  {distance(target, wp).toFixed(1)} NM
                  <small>{signedNM(legDelta(pts, { point: wp, at, replace }))} trip</small>
                </span>
              </button>
            ))}
          </>
        )}
      </div>
      <div className="card-footer">
        <button className="primary" onClick={apply} disabled={!ready}>
          {ready ? plan.label : replace ? 'Replace point' : 'Insert point'}
        </button>
        <button className="secondary" onClick={close}>
          Cancel
        </button>
      </div>
    </dialog>
  )
}
