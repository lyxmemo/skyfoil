import { pages } from './hosting'
import { memo, useMemo, useState, type ReactNode } from 'react'
import { type Airport, type Plate, notams } from './core'
import { type Model } from './model'
import { clockAt, navlog } from './performance'
import { NoticeSource } from './NoticeImport'
import { RelayCredit } from './RelayCredit'
import {
  type QueryResult,
  activeScope,
  airportScope,
  feedChanges,
  flightScope,
  queryState,
  sameScope,
} from './noticeQuery'
import { queryDescription, type NoticeScope } from './noticeFeed'
import { facilityUse, linkedNotices } from './noticeLinks'
import { assessNotices, type Flight, type ManualNotice } from './flights'

// Do not serialize the (up to 2 MB) response for every map movement or
// every closed history row. Retain the exact features in memory.
const QueryDocument = memo(function QueryDocument({ result }: { result: QueryResult }) {
  return (
    <>
      <p>{queryDescription(result.page.scope)}</p>
      {result.issues.map((r, j) => (
        <p key={j} className="warn-inline">
          {r}
        </p>
      ))}
      <pre className="study-legs">{JSON.stringify(result.page, null, 2)}</pre>
    </>
  )
})
function OnDemand({
  heading,
  children,
  className,
}: {
  heading: ReactNode
  children: ReactNode
  className?: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <details
      className={className}
      onToggle={(e) => {
        if (e.target === e.currentTarget) setVisible(e.currentTarget.open)
      }}
    >
      <summary>{heading}</summary>
      {visible && children}
    </details>
  )
}
export function NoticeQuery({ m, scope }: { m: Model; scope: NoticeScope }) {
  const state = m.noticeFeed
  const { data: match, complete, label } = queryState(state, scope, m.now, m.clockWarning)
  const data = state.data
  const current = !!match
  const history = state.history
  const updates = useMemo(
    () =>
      data && current
        ? feedChanges(
            data,
            history?.find((q) => sameScope(q.page.scope, data.page.scope)),
          )
        : [],
    [data, current, history],
  )
  if (pages)
    return (
      <div className="notice-query">
        <p className="warn-inline">
          Live NOTAMs unchecked · Use the FAA search for the full route and time window.
        </p>
        <p>{queryDescription(scope)}</p>
        <a className="inline-link" href={notams} target="_blank" rel="noreferrer">
          FAA NOTAM Search ↗
        </a>
        <p>Only your own notebook entries appear here. Provider connections require the local server.</p>
      </div>
    )
  return (
    <div className="notice-query">
      <p role="status" className={complete ? '' : 'warn-inline'}>
        {label}
      </p>
      <p>{queryDescription(scope)}</p>
      <div className="zone-actions">
        <button
          className="inline-link"
          disabled={!!state.busy || m.clockWarning}
          onClick={() => state.load(scope)}
        >
          {state.busy ? 'Checking…' : 'Check configured source'}
        </button>
        {data && (
          <button className="inline-link" onClick={state.clear}>
            Clear query history
          </button>
        )}
        <a className="inline-link" href={notams} target="_blank" rel="noreferrer">
          FAA NOTAM Search
        </a>
      </div>
      <small>
        On request, the local server checks your authorized feed. A configured route adapter receives station
        IDs, coordinates, buffer and UTC window. Optional ATIS Relay airport checks use up to three metered
        requests for airport IDs only. Verify against current official notices.
      </small>
      <OnDemand heading="Query details · UTC and coordinates">
        <small>
          UTC milliseconds · longitude, latitude · buffer in NM. Share only with an authorized provider.
        </small>
        <pre className="study-legs">{JSON.stringify(scope, null, 2)}</pre>
      </OnDemand>
      {data && (
        <div className="feed-page">
          <b>
            {current ? 'Last result' : 'Other scope'} · {data.page.source}
          </b>
          {data.page.kind === 'relay' && (
            <p>
              <a href="https://atisrelay.com" target="_blank" rel="noreferrer">
                Data: ATIS Relay
              </a>{' '}
              · NOT FOR OPERATIONAL USE. Unofficial. Airport records may be stale or incomplete. Verify on
              frequency. Results are temporary and excluded from saved snapshots.
            </p>
          )}
          <div>
            Generated {clockAt(data.page.generated)} · fetched {clockAt(data.page.received)}
          </div>
          {current && updates.length > 0 && (
            <OnDemand heading={updates.length + ' changes since the previous query'}>
              {updates.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </OnDemand>
          )}
          {[data, ...(history || [])].map((v, i) => (
            <OnDemand
              key={v.page.received + '-' + i}
              heading={(i ? 'Previous query' : 'Original response') + ' · ' + clockAt(v.page.received)}
            >
              <QueryDocument result={v} />
            </OnDemand>
          ))}
        </div>
      )}
    </div>
  )
}
const notebook = (m: Model) => m.library.all<ManualNotice>('notice/')
export const combinedNotices = (m: Model) => notebook(m).concat(m.noticeFeed?.data?.notices || [])
export function fieldAlerts(m: Model, a: Airport, plate?: Plate, ends?: string[]) {
  return linkedNotices(combinedNotices(m), { airport: a, plate, ends }, m.now)
}
export function FieldNotices({
  m,
  a,
  plate,
  ends,
  brief = false,
}: {
  m: Model
  a: Airport
  plate?: Plate
  ends?: string[]
  brief?: boolean
}) {
  const scope = airportScope(a, m.now)
  const checked = queryState(m.noticeFeed, scope, m.now, m.clockWarning)
  const alerts = useMemo(
    () => fieldAlerts(m, a, plate, ends),
    [m.library.heads, m.noticeFeed.data, m.now, a, plate, ends?.join('/')],
  )
  const last = checked.data?.page
  const current = alerts.filter((n) => n.current)
  const lead = current.find((n) => n.stop) || current[0]
  if (brief && !alerts.length) return null
  return (
    <OnDemand
      className={'notice-impact' + (lead?.stop ? ' caution' : '')}
      heading={
        <>
          {brief && plate ? 'Chart notices' : ends ? 'Runway notices' : 'NOTAMs'} ·{' '}
          {checked.complete ? 'Query on file' : 'Coverage unknown'}
          {!brief && last && <span> · fetched {clockAt(last.received).slice(-6)}</span>}
          {lead && (
            <b>
              {lead.label} · {lead.n.id}
              {current.length > 1 ? ' +' + (current.length - 1) : ''}
            </b>
          )}
          {!lead && !!alerts.length && <b>History · {alerts.length}</b>}
          {alerts.some((x) => x.n.file?.provider === 'ATIS Relay') && <RelayCredit />}
        </>
      }
    >
      <small>
        At {clockAt(m.now)} · possible matches by location, facility or text. Verify restrictions and
        applicability.
      </small>
      {!brief && <NoticeQuery m={m} scope={scope} />}
      {alerts.map(({ n, label, state }) => (
        <OnDemand key={n.key} className="source-note" heading={label + ' · ' + n.id + ' · ' + state}>
          <p>
            {clockAt(n.from)} – {clockAt(n.to)}
          </p>
          <NoticeSource n={n} />
        </OnDemand>
      ))}
    </OnDemand>
  )
}
export function ZoneNotices({ m, name, entry }: { m: Model; name: string; entry?: number }) {
  const at = entry ?? m.now
  const scope = useMemo(() => activeScope(m.route), [m.route])
  const links = useMemo(
    () => linkedNotices(combinedNotices(m), { sua: name }, at),
    [m.library.heads, m.noticeFeed?.data, at, name],
  )
  return (
    <OnDemand
      className="notice-impact"
      heading={
        <>
          NOTAM references · {links.length ? links.length + ' to check' : 'Verify separately'}
          {links.length > 0 && (
            <b>
              {links[0].n.id} · {links[0].state}
            </b>
          )}
          {links.some((r) => r.n.file?.provider === 'ATIS Relay') && <RelayCredit />}
        </>
      }
    >
      <small>
        Text references to {name} in local notes and the last query.{' '}
        {entry ? 'First route entry' : 'Current time'} · {clockAt(at)}. Check the full window, area and
        exceptions. Other records may apply.
      </small>
      {links.map(({ n, state }) => (
        <OnDemand key={n.key} className="source-note" heading={n.id + ' · ' + state}>
          <p>
            {clockAt(n.from)} – {clockAt(n.to)}
          </p>
          <NoticeSource n={n} />
        </OnDemand>
      ))}
      {scope ? (
        <>
          <b>Active route query</b>
          <NoticeQuery m={m} scope={scope} />
        </>
      ) : (
        <small>
          Route coverage unknown. Set airport endpoints and departure UTC in FPL to check a route source.
        </small>
      )}
    </OnDemand>
  )
}
export function TripNotices({ m, f }: { m: Model; f: Flight }) {
  const scope = useMemo(() => flightScope(f), [f.route, f.alternate, f.buffer])
  const state = queryState(m.noticeFeed, scope, m.now, m.clockWarning)
  const review = useMemo(
    () => assessNotices(notebook(m).concat(state.records), f, scope.from, scope.to),
    [scope, m.library.heads, state.records],
  )
  const attention = useMemo(
    () =>
      review.assessments.filter(
        (x) =>
          x.group !== 'Excluded' &&
          x.match.area &&
          x.n.file?.action !== 'Cancellation' &&
          facilityUse(x.n).stop,
      ),
    [review],
  )
  const lead = attention[0]?.n
  return (
    <OnDemand
      className={'notice-impact trip-check' + (lead ? ' caution' : '')}
      heading={
        <>
          Route NOTAMs · {state.complete ? 'Query on file' : 'Coverage unknown'}
          {state.data?.page && <span> · fetched {clockAt(state.data.page.received)}</span>}
          {lead && (
            <b>
              {lead.station && lead.station + ' · '}
              {facilityUse(lead).label} · {lead.id}
              {attention.length > 1 ? ' +' + (attention.length - 1) : ''}
            </b>
          )}
          {!lead && !!review.review && <b>{review.review} to review · verify coverage</b>}
          {state.data?.page.kind === 'relay' && <RelayCredit />}
        </>
      }
    >
      <b>{review.text}</b>
      <NoticeQuery m={m} scope={scope} />
      {[...attention, ...review.assessments.filter((x) => !attention.includes(x))].map(
        ({ n, match, group, reason }) => (
          <OnDemand
            className="source-note"
            key={n.key}
            heading={n.id + ' · ' + group + ' · ' + (match.area || 'Coverage')}
          >
            <p>
              {reason} · {clockAt(n.from)} – {clockAt(n.to)}
            </p>
            <NoticeSource n={n} />
          </OnDemand>
        ),
      )}
    </OnDemand>
  )
}
export function PlanNotices({ m }: { m: Model }) {
  const r = m.route
  const log = navlog(r)
  if (r.pts.length < 2) return null
  if (r.pts[0].kind !== 'airport' || r.pts.at(-1)?.kind !== 'airport')
    return (
      <details className="notice-impact">
        <summary>Route NOTAMs · Coverage unknown</summary>
        <p>The route query needs an airport at each end. Verify all applicable notices.</p>
        <a className="inline-link" href={notams} target="_blank" rel="noreferrer">
          FAA NOTAM Search
        </a>
      </details>
    )
  const f: Flight = {
    key: 'active',
    title: 'Active route',
    cycle: r.sourceCycle || '',
    version: 'active',
    updated: m.now,
    rules: 'VFR',
    buffer: 20,
    withdrawn: false,
    watch: false,
    route: r,
  }
  if (!log.departure || !log.eta) {
    const a = m.cat.indexed.get(r.pts[0].id),
      b = m.cat.indexed.get(r.pts.at(-1)!.id)
    return (
      <details className="notice-impact">
        <summary>Route NOTAMs · Coverage unknown</summary>
        <p>Set departure UTC in Navlog to query the route. Airport checks below use the current UTC window.</p>
        {a && (
          <>
            <b>{a.id}</b>
            <FieldNotices m={m} a={a} />
          </>
        )}
        {b && (
          <>
            <b>{b.id}</b>
            <FieldNotices m={m} a={b} />
          </>
        )}
      </details>
    )
  }
  return <TripNotices m={m} f={f} />
}
