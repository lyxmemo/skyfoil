import { useMemo, useRef } from 'react'
import { type Model } from './model'
import { cycle, cycleStart, cycleEnd, notams, type Zone } from './core'
import { navlog, routeTime } from './performance'
import { crossings } from './intersections'
import { checkSchedule, reservationStatus, reservationsUrl } from './reservations'
import { External } from './ui'
import { ZoneNotices } from './NoticeEvidence'

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + 'Z'
const fromTo = (from: number, to: number) => utc(from) + ' – ' + utc(to)
import { publication } from './sourceEvidence'
export const suaIndex = publication.sua
import { pages } from './hosting'
export function ScheduleDetails({ m, z }: { m: Model; z: Zone }) {
  const input = useRef<HTMLInputElement>(null)
  const data = m.schedule?.data
  const points = m.route?.pts
  const intervals = useMemo(() => {
    if (!points?.length || points.length < 2) return []
    const log = navlog(m.route)
    return crossings(points, [z]).map((x) => ({
      ...x,
      from: routeTime(log, x.nm)?.time,
      to: routeTime(log, x.exit)?.time,
    }))
  }, [m.route, z])
  const list = intervals.length ? intervals : [{ from: undefined, to: undefined, nm: null, exit: null }]
  const changed = m.clockWarning || m.now < cycleStart || m.now >= cycleEnd
  return (
    <div className="schedule-details">
      <div className="zone-period">
        <b>Published limits</b> · {z.lx ? 'Lower excluded' : 'Lower included'} ·{' '}
        {z.hx ? 'upper excluded' : 'upper included'}
      </div>
      <p>{z.agency || 'Controlling agency unknown'}</p>
      <p>
        {z.hours && /\bUTC\b|\b\d{4}Z\b/.test(z.hours)
          ? 'Published UTC'
          : 'Time zone unconfirmed · verify with using agency'}{' '}
        · {z.ex ? 'Published exclusion. Verify legal description. ' : ''}
        {z.remarks || 'Check for exceptions and temporary changes.'}
      </p>
      <External href={suaIndex}>FAA SUA · Modified {cycle.suaUpdated} · Validity unknown</External>
      {changed && <div className="warn-inline">Check clock and airspace edition before comparing.</div>}
      {list.map(({ from, to, nm, exit }, i) => {
        const check = checkSchedule(z, data, m.now, from, to, changed)
        return (
          <div className="check-interval" key={i}>
            <b>
              {nm == null
                ? 'No route intersection'
                : nm.toFixed(1) + ' – ' + exit!.toFixed(1) + ' NM · horizontal'}
            </b>
            <div>
              {from == null || to == null
                ? (nm == null ? 'Checking current UTC' : 'Set departure UTC for entry time') +
                  ' · ' +
                  utc(m.now)
                : fromTo(from, to)}
            </div>
            <span>{from == null && nm != null ? 'No timed comparison.' : check.reason}</span>
            {data && (
              <details>
                <summary>
                  {check.rows.length} name matches
                  {(from != null || nm == null) && ' · ' + check.overlapping.length + ' intersect this time'}
                </summary>
                {check.rows.map((r) => (
                  <div key={r.id} className="reservation-line">
                    <b>
                      {reservationStatus[r.state]} · ID {r.id}
                    </b>
                    <p>{fromTo(r.from, r.to)}</p>
                    <div className="code-block">{r.raw}</div>
                  </div>
                ))}
                Match by area name and type. The feed does not resolve local subareas or all vertical limits. No
                match cannot establish inactivity.
              </details>
            )}
          </div>
        )
      })}
      {data && (
        <details>
          <summary>
            SUA/GW · {data.source} · {utc(data.generated)}
          </summary>
          Received {utc(data.received)} · {data.records.length} reservations
          {data.notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
          <button className="inline-link" onClick={m.schedule.clear}>
            Remove schedule
          </button>
        </details>
      )}
      <div className="zone-actions">
        {!pages && (
          <button className="inline-link" disabled={m.schedule?.busy} onClick={() => m.schedule.load()}>
            {m.schedule?.busy ? 'Checking…' : 'Check SUA/GW'}
          </button>
        )}
        <button className="inline-link" onClick={() => input.current?.click()}>
          Open schedule file
        </button>
        <input
          ref={input}
          hidden
          type="file"
          accept=".txt,.dat,text/plain"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) m.schedule.load(file)
            e.target.value = ''
          }}
        />
      </div>
      {m.schedule?.issue && (
        <p className="warn-inline" role="status">
          {m.schedule.issue} {data && 'Previous schedule retained.'}
        </p>
      )}
      <small>
        Authorized FAA n24sua only. Verify NOTAM changes and current status with the controlling agency. A
        reservation does not grant clearance.
      </small>
      <ZoneNotices m={m} name={z.n} entry={intervals[0]?.from} />
      <div className="zone-actions">
        <External href={reservationsUrl}>FAA SUA</External>
        <External href={notams}>FAA NOTAM Search</External>
      </div>
    </div>
  )
}
