import { useMemo, useState, type FormEvent } from 'react'
import NoticeImport, { NoticeSource } from './NoticeImport'
import { notams } from './core'
import { coordinate } from './coordinates'
import { facilities, assessNotices, noticeTiming, validNotice, type Flight, type ManualNotice } from './flights'
import { clockAt, navlog, utcValue } from './performance'
import type { Model } from './model'

const dateText = (v?: number) => (v == null ? '' : new Date(v).toISOString().slice(0, 16))
function NoteForm({ m, item, done }: { m: Model; item?: ManualNotice; done: () => void }) {
  const [error, warn] = useState(''),
    [preview, review] = useState<ManualNotice>()
  const [base] = useState(item && m.library.version('notice/' + item.key))
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const get = (k: string) => String(data.get(k) || '').trim()
    const pos = coordinate(get('point'))
    if (get('point') && !pos?.point) {
      warn(pos?.error || 'Check the coordinates.')
      return
    }
    const station = get('station').toUpperCase(),
      apt = m.cat.indexed.get(station)
    const n: ManualNotice = {
      key: item?.key || crypto.randomUUID(),
      station: apt?.id || station,
      id: get('id').toUpperCase(),
      source: get('source'),
      facility: get('facility') as ManualNotice['facility'],
      pinned: data.has('pin'),
      raw: get('raw'),
      point: pos?.point
        ? { lat: pos.point.lat, lon: pos.point.lon }
        : apt
          ? { lat: apt.lat, lon: apt.lon }
          : undefined,
      from: utcValue(get('from')),
      to: utcValue(get('to')),
      updated: Date.now(),
    }
    if (!validNotice(n)) {
      warn('Check the ID, source, text, location and UTC range. End must follow start.')
      return
    }
    const dupe = m.library
      .all<ManualNotice>('notice/')
      .find((x) => x.id === n.id && x.station === n.station && x.key !== n.key)
    if (dupe) {
      warn('Already in this notebook. Edit the existing entry to retain revisions.')
      return
    }
    warn('')
    review(n)
  }
  return (
    <form
      className="aircraft-form notebook"
      onSubmit={submit}
      onChange={() => {
        review(undefined)
        warn('')
      }}
    >
      <div className="number-grid">
        <label>
          Notice ID
          <input className="field" name="id" required defaultValue={item?.id} maxLength={80} />
        </label>
        <label>
          Location ID
          <input
            className="field"
            name="station"
            maxLength={10}
            defaultValue={item?.station}
            placeholder="e.g. KSFO"
          />
        </label>
      </div>
      <label>
        Source and edition
        <input className="field" name="source" required defaultValue={item?.source} maxLength={180} />
      </label>
      <label className="pair-label">
        Facility
        <select name="facility" defaultValue={item?.facility}>
          {facilities.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Original text
        <textarea name="raw" className="field" required maxLength={30000} defaultValue={item?.raw} />
      </label>
      <label>
        Position · optional WGS84
        <input
          className="field"
          name="point"
          placeholder="37.62, -122.38"
          defaultValue={item?.point ? item.point.lat + ', ' + item.point.lon : ''}
        />
      </label>
      <small>
        Leave blank to use the named airport reference point when available. Enter the exact position for an
        off-airport notice.
      </small>
      <label>
        Starts · UTC
        <input className="field" type="datetime-local" name="from" defaultValue={dateText(item?.from)} />
      </label>
      <label>
        Ends · UTC
        <input className="field" type="datetime-local" name="to" defaultValue={dateText(item?.to)} />
      </label>
      <label>
        <input type="checkbox" name="pin" defaultChecked={item?.pinned} /> Pin to all draft reviews
      </label>
      {error && (
        <p className="warn-inline" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <div className="study-item" role="status">
          <b>
            {preview.id} · {preview.station || 'Unknown location'} · {preview.facility}
          </b>
          <p>
            {preview.point ? [preview.point.lat, preview.point.lon].join(', ') : 'No position'} ·{' '}
            {clockAt(preview.from)} – {clockAt(preview.to)}
          </p>
          <pre className="study-legs">{preview.raw}</pre>
          <p>{preview.source}</p>
        </div>
      )}
      <div className="row-actions">
        {preview ? (
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (item && m.library.version('notice/' + item.key) !== base) {
                warn('This notice changed in another window. Check its current version.')
                return
              }
              if (m.library.put('notice/' + preview.key, preview)) m.notice('Added to local notebook')
              done()
            }}
          >
            Confirm entry
          </button>
        ) : (
          <button className="primary">Review</button>
        )}
        <button type="button" className="secondary" onClick={done}>
          Cancel
        </button>
      </div>
    </form>
  )
}
export function NoticeTools({ m, flight }: { m: Model; flight?: Flight }) {
  const [item, edit] = useState<ManualNotice | null>(),
    [q, filter] = useState(''),
    [facility, pick] = useState(''),
    [scope, show] = useState('All')
  const [upload, importing] = useState(false),
    [byTime, times] = useState('All')
  const records = useMemo(
    () => m.library.all<ManualNotice>('notice/').sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    [m.library.heads],
  )
  const log = flight && navlog(flight.route)
  const totals = useMemo(
    () => (flight && log ? assessNotices(records, flight, log.departure!, log.eta!) : undefined),
    [records, flight, log?.departure, log?.eta],
  )
  const list = records
    .map((n, i) => ({
      n,
      assessment: totals?.assessments[i],
      match: totals?.assessments[i].match,
      timing: log ? noticeTiming(n, log.departure!, log.eta!) : noticeTiming(n, m.now, m.now),
    }))
    .filter(
      ({ n, match, timing, assessment }) =>
        (!q || [n.id, n.station, n.source, n.raw].join(' ').toLowerCase().includes(q.toLowerCase())) &&
        (!facility || n.facility === facility) &&
        (scope === 'All' ||
          (scope === 'Pinned' && n.pinned) ||
          scope === assessment?.group ||
          (scope === 'Route' && match?.area) ||
          scope === match?.area) &&
        (byTime === 'All' ||
          (byTime === 'Time' && timing === 'Overlaps trip') ||
          (byTime === 'Review' &&
            !['Overlaps trip', 'Ends before trip', 'Starts after trip'].includes(timing)) ||
          byTime === timing),
    )
  return (
    <details className="transfer">
      <summary>NOTAM notebook · {records.length} local</summary>
      <p className="warn-inline">
        Local files and manual excerpts only. No live coverage. Verify schedules, amendments and cancellations.
        Verify with{' '}
        <a className="inline-link" href={notams} rel="noreferrer" target="_blank">
          FAA NOTAM Search
        </a>
        .
      </p>
      {totals && (
        <div className="notice-coverage">
          <b>{totals.text}</b>
          <div className="chips">
            {['All', 'Matched', 'Excluded', 'Review'].map((k) => (
              <button
                key={k}
                aria-pressed={scope === k}
                onClick={() => {
                  show(k)
                  times('All')
                  filter('')
                  pick('')
                }}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      )}
      {upload ? (
        <NoticeImport m={m} close={() => importing(false)} />
      ) : item !== undefined ? (
        <NoteForm m={m} item={item || undefined} done={() => edit(undefined)} />
      ) : (
        <div className="row-actions">
          <button className="secondary" onClick={() => edit(null)}>
            Enter a notice
          </button>
          <button className="secondary" onClick={() => importing(true)}>
            Import GeoJSON
          </button>
        </div>
      )}
      {records.length > 0 && (
        <>
          <input
            type="search"
            className="field"
            value={q}
            aria-label="Filter notices"
            placeholder="Location, ID or text"
            onChange={(e) => filter(e.target.value)}
          />
          <label className="pair-label">
            Facility
            <select value={facility} onChange={(e) => pick(e.target.value)}>
              <option value="">All</option>
              {facilities.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="pair-label">
            Show
            <select value={scope} onChange={(e) => show(e.target.value)}>
              <option>All</option>
              <option>Pinned</option>
              {flight && (
                <>
                  <option value="Route">Draft · {flight.buffer} NM</option>
                  <option>Departure</option>
                  <option>En route</option>
                  <option>Destination</option>
                  <option>Alternate</option>
                  <option>Matched</option>
                  <option>Excluded</option>
                  <option>Review</option>
                </>
              )}
            </select>
          </label>
          <label className="pair-label">
            Time
            <select aria-label="Notice timing" value={byTime} onChange={(e) => times(e.target.value)}>
              <option>All</option>
              <option value="Time">{flight ? 'Overlaps trip' : 'Within window'}</option>
              <option value="Review">Review timing or action</option>
              <option value="Ends before trip">{flight ? 'Ends before trip' : 'Before now'}</option>
              <option value="Starts after trip">{flight ? 'Starts after trip' : 'After now'}</option>
            </select>
          </label>
          {!list.length && <p>No matching local excerpts. Adjust the filters.</p>}
          {list.map(({ n, match, timing, assessment }) => {
            const key = 'notice/' + n.key,
              revisions = m.library.groups.get(key) || []
            return (
              <details key={key} className="study-item">
                <summary>
                  {n.pinned ? '★ ' : ''}
                  {n.id} · {n.station} · {n.facility} {assessment && ' · ' + assessment.group}
                </summary>
                <p>
                  {match?.area || (flight ? 'Location not matched' : n.station || 'No station')}{' '}
                  {match?.leg ? ' · ' + match.leg.nm.toFixed(1) + ' NM from route' : ''} ·{' '}
                  {flight
                    ? timing
                    : timing === 'Overlaps trip'
                      ? 'Within window'
                      : ['Starts after trip', 'Ends before trip'].includes(timing)
                        ? 'Outside current window'
                        : timing}
                </p>
                <small>
                  {clockAt(n.from)} – {clockAt(n.to)}
                </small>
                {assessment && <p>{assessment.reason}</p>}
                <NoticeSource n={n} />
                <div className="row-actions">
                  <button className="secondary" onClick={() => m.library.put(key, { ...n, pinned: !n.pinned })}>
                    {n.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  {!n.file && !upload && (
                    <button className="secondary" onClick={() => edit(n)}>
                      Edit
                    </button>
                  )}
                  {n.point && (
                    <button className="secondary" onClick={() => m.go(n.point!, 10)}>
                      Locate
                    </button>
                  )}
                </div>
                {revisions.length > 1 && (
                  <details>
                    <summary>Revision history · {revisions.length}</summary>
                    {revisions.map((r) => {
                      const v = r.value as ManualNotice
                      return (
                        v && (
                          <div key={r.rev} className="revision">
                            <small>
                              {clockAt(r.at)} · {v.id} {v.station} · {v.source} {v.pinned ? '· pinned' : ''}
                            </small>
                            <p>
                              {clockAt(v.from)} – {clockAt(v.to)}
                            </p>
                            <pre className="study-legs">{v.raw}</pre>
                          </div>
                        )
                      )
                    })}
                  </details>
                )}
                <button className="inline-link" onClick={() => m.library.put(key, null)}>
                  Archive
                </button>
              </details>
            )
          })}
        </>
      )}
      {m.library.latest
        .filter((r) => r.key.startsWith('notice/') && !r.value)
        .map((r) => {
          const previous = m.library.groups.get(r.key)?.find((x) => x.value)?.value as ManualNotice | undefined
          return previous ? (
            <button key={r.key} className="inline-link" onClick={() => m.library.put(r.key, previous)}>
              Restore {previous.id}
            </button>
          ) : null
        })}
    </details>
  )
}
