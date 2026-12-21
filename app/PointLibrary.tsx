import { quantity } from './units'
import { useState, type FormEvent } from 'react'
import { coords, distance, type Coord, type Waypoint } from './core'
import { movementNM } from './waypointEdit'
import { PointCoordinates } from './PointCoordinates'
import { coordinateText, readDecimalPair } from './coordinates'
import { privateEditSource, customMatches, pointConflict, parsePoints, geoPoints } from './myPoints'
import { download } from './transfer'
import type { Model } from './model'
const ready = (m: Model) =>
  m.cat.extensions.has('fixes') && m.cat.extensions.has('navaids') && m.cat.extensions.has('airways')

export function SavePoint({ m, p }: { m: Model; p: Coord }) {
  const [error, warn] = useState('')
  const [source, follow] = useState(() => privateEditSource(p, m.library.custom))
  const { record: current, position, fields } = source
  const [base, remember] = useState(() => current && m.library.version('point/' + current.uid))
  const [raw, change] = useState(() => coordinateText(position))
  const { point } = readDecimalPair(raw)
  const moved = !!point && (point.lat !== position.lat || point.lon !== position.lon)
  const key = 'point/' + current?.uid
  const stale = current && (m.library.version(key) !== base || m.library.conflicts.has(key))
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!point || !ready(m) || stale) return
    const get = (k: string) => String(new FormData(e.currentTarget).get(k) || '').trim()
    const wp: Waypoint = {
      lat: point.lat,
      lon: point.lon,
      id: get('id').toUpperCase(),
      kind: 'point',
      type: 'User waypoint',
      uid: current?.uid || crypto.randomUUID(),
      note: get('note'),
      name: get('name'),
    }
    const issue = pointConflict(wp, m.library.custom, m.cat)
    if (issue) {
      warn(issue)
      return
    }
    const target = 'point/' + wp.uid
    if (!m.library.matches({ [target]: base })) {
      warn('The library entry changed. Reopen it from Saved to review.')
      return
    }
    const stored = m.library.put(target, wp)
    if (stored) m.notice('Saved ' + wp.id + ' · User waypoint')
    warn('')
    remember(m.library.version(target))
    follow(privateEditSource(wp, [wp]))
    m.choose({ type: 'point', p: wp })
    if (wp.lat !== p.lat || wp.lon !== p.lon) m.go(wp)
  }
  return (
    <details className="transfer">
      <summary>{current ? 'Edit user waypoint · ' + current.id : 'Save as user waypoint'}</summary>
      <form className="aircraft-form notebook" onSubmit={save}>
        {source.differs && (
          <p className="warn-inline">
            This selection differs from the library. The fields below use the library version.
          </p>
        )}
        <label>
          Waypoint ID
          <input className="field" name="id" maxLength={20} defaultValue={fields?.id} required />
        </label>
        <label>
          Name
          <input className="field" name="name" maxLength={180} defaultValue={fields?.name} required />
        </label>
        <label>
          Note
          <textarea name="note" className="field" maxLength={4000} defaultValue={fields?.note} />
        </label>
        <PointCoordinates
          value={raw}
          onChange={(value) => {
            change(value)
            warn('')
          }}
        />
        <div className="private-move" role="status">
          <div>
            {current ? 'Library' : 'Selected'} · {coords(position, 6, m.prefs.dms)}
          </div>
          {moved && (
            <b>
              New · {coords(point, 6, m.prefs.dms)} · {movementNM(distance(position, point))}
            </b>
          )}
          <small>Library only. Active routes, saved plans and drafts keep their original points.</small>
        </div>
        {(moved || !point) && (
          <button
            type="button"
            className="inline-link"
            onClick={() => {
              change(coordinateText(position))
              warn('')
            }}
          >
            Reset coordinates
          </button>
        )}
        {stale && (
          <p className="warn-inline" role="alert">
            This library point changed. Reopen it from Saved before editing.
          </p>
        )}
        {error && (
          <p className="warn-inline" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="secondary" disabled={!ready(m) || !point || !!stale}>
          {!ready(m)
            ? 'Waiting for directory'
            : current
              ? 'Update ' + current.id + ' in Library'
              : 'Save waypoint'}
        </button>
      </form>
    </details>
  )
}
export function MyPoints({ m }: { m: Model }) {
  const [query, set] = useState(''),
    [error, warn] = useState(''),
    [staging, stage] = useState<Waypoint[]>([]),
    [last, undo] = useState<{ key: string; rev?: string }[]>([])
  const l = m.library,
    all = l.custom,
    shown = query ? customMatches(all, query) : all
  const [take, more] = useState(25)
  const [archived, view] = useState(false)
  const removed = l.latest
    .filter((v) => !v.value && v.key.startsWith('point/'))
    .map((v) => l.groups.get(v.key)?.find((x) => x.value)?.value as Waypoint)
    .filter(Boolean)
  const report = staging.map((p, i) => ({
    p,
    error: pointConflict(p, [...all, ...staging.slice(0, i)], m.cat),
  }))
  async function read(file?: File) {
    if (!file) return
    warn('')
    stage([])
    try {
      if (file.size > 3 * 1024 * 1024) throw Error('File exceeds 3 MB.')
      stage(parsePoints(await file.text()))
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Check the coordinate file.')
    }
  }
  function apply() {
    const refs = report.map(({ p }) => {
      const key = 'point/' + p.uid
      l.put(key, p)
      return { key, rev: l.version(key) }
    })
    undo(refs)
    stage([])
  }
  return (
    <details className="transfer">
      <summary>User waypoints · {all.length}</summary>
      <p>
        Select a map location or enter coordinates, then save a named point. Amber diamonds are personal
        markers. Choose View to edit a point’s coordinates in its library entry.
      </p>
      <div className="row-actions">
        <button className="secondary" aria-pressed={m.layers.points} onClick={() => m.layer('points')}>
          {m.layers.points ? 'Hide' : 'Show'} on map
        </button>
        <button
          className="secondary"
          disabled={!all.length}
          onClick={() =>
            download('User-waypoints.geojson', JSON.stringify(geoPoints(all)), 'application/geo+json')
          }
        >
          Export GeoJSON
        </button>
      </div>
      <details className="study-item">
        <summary>Import WGS84 points</summary>
        <small>
          GeoJSON Point features in longitude, latitude order. Use id, name and optional note properties. Map
          bounds 20–53°N and 59–132°W.
        </small>
        <input
          className="field"
          type="file"
          aria-label="Open GeoJSON waypoints"
          accept=".geojson,.json"
          onChange={(e) => {
            void read(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {error && <p role="alert">{error}</p>}
        {staging.length > 0 && (
          <>
            <p>
              WGS84 · {quantity(report.length, 'point')} · {report.filter((x) => x.error).length} blocked
            </p>
            <div className="study-legs">
              {report.map(({ p, error }) => (
                <div key={p.uid}>
                  {p.id} · {p.name} · {coords(p, 6, m.prefs.dms)}
                  {error && <p className="warn-inline">{error}</p>}
                </div>
              ))}
            </div>
            <div className="row-actions">
              <button className="secondary" disabled={!ready(m) || report.some((r) => r.error)} onClick={apply}>
                Import points
              </button>
              <button className="secondary" onClick={() => stage([])}>
                Cancel
              </button>
            </div>
          </>
        )}
      </details>
      {last.length > 0 && (
        <button
          className="inline-link"
          onClick={() => {
            const same = last.filter((x) => x.rev && l.version(x.key) === x.rev)
            same.forEach((x) => l.put(x.key, null))
            undo([])
            if (last.length > same.length) m.notice('Kept points edited after import.')
          }}
        >
          Undo import · keep later edits
        </button>
      )}
      <input
        className="field"
        aria-label="Search user waypoints"
        value={query}
        placeholder="Name or ID"
        onChange={(e) => set(e.target.value)}
      />
      {shown.slice(0, take).map((p) => (
        <section key={p.uid} className="study-item">
          <strong>
            ◆ {p.id} · {p.name}
          </strong>
          <small>{coords(p, 6, m.prefs.dms)}</small>
          {p.note && <p>{p.note}</p>}
          <div className="row-actions">
            <button
              className="secondary"
              onClick={() => {
                m.choose({ type: 'point', p })
                m.go(p, 11)
              }}
            >
              View
            </button>
            <button className="secondary" onClick={() => m.add(p)}>
              Add to FPL
            </button>
            <button className="inline-link" onClick={() => l.put('point/' + p.uid, null)}>
              Archive
            </button>
          </div>
        </section>
      ))}
      {shown.length > take && (
        <button className="inline-link" onClick={() => more((t) => t + 25)}>
          Show more
        </button>
      )}
      {!!removed.length && (
        <button className="inline-link" aria-expanded={archived} onClick={() => view(!archived)}>
          Archived · {removed.length}
        </button>
      )}
      {archived &&
        removed.map((p) => (
          <div className="study-item" key={p.uid}>
            <button
              className="inline-link"
              onClick={() => {
                const issue = pointConflict(p, all, m.cat)
                if (issue) m.notice(issue)
                else l.put('point/' + p.uid, p)
              }}
            >
              Restore {p.id} · {p.name}
            </button>
          </div>
        ))}
    </details>
  )
}
