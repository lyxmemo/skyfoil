import { useEffect, useState } from 'react'
import { type Chart, cycle } from './core'
import { RelayCredit } from './RelayCredit'
import { sectional } from './SectionalOverview'
import type { Model } from './model'
import { clockAt } from './units'
import { airportScope, activeScope, flightScope } from './noticeQuery'
import type { Flight } from './flights'
import { queryDescription } from './noticeFeed'
import {
  type SourceLine,
  mapEvidence,
  metadataURL,
  noticeEvidence,
  serviceSubject,
  staticEvidence,
  weatherEvidence,
} from './sourceEvidence'

function ServiceNote({ chart, online }: { chart: Chart; online: boolean }) {
  const [note, setNote] = useState('')
  useEffect(() => {
    setNote('')
    if (!online) return
    const controller = new AbortController()
    const { signal } = controller
    const uri = metadataURL(chart)
    fetch(uri, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => {
        if (signal.aborted) return
        const label = serviceSubject(chart, data)
        setNote(label ? label + ' Checked ' + clockAt(Date.now()) : 'No service update note available.')
      })
      .catch(() => {
        if (!signal.aborted) setNote('Service update note unavailable.')
      })
    return () => controller.abort()
  }, [online, chart])
  return (
    <small>
      <a href={metadataURL(chart)} target="_blank" rel="noreferrer">
        Service metadata ↗
      </a>{' '}
      {online ? note || 'Checking…' : 'Unavailable offline.'}
    </small>
  )
}
function rowsForMap(m: Model) {
  return mapEvidence(m.chart, m.view?.zoom ?? 4, m.health, m.now, m.online, m.clockWarning, m.lensActive)
}
function Rows({ items, online }: { items: SourceLine[]; online: boolean }) {
  return (
    <div className="source-lines">
      {items.map((r) => (
        <div className="source-line" key={r.id}>
          <div>
            <a href={r.href} target="_blank" rel="noreferrer">
              {r.name} ↗
            </a>
            <b className={r.issue ? 'source-alert' : ''}>{r.status}</b>
          </div>
          <span>{r.detail}</span>
          {r.service && <ServiceNote key={r.service} chart={r.service} online={online} />}
        </div>
      ))}
    </div>
  )
}
export function MapSources({ m }: { m: Model }) {
  return <Rows items={rowsForMap(m)} online={m.online} />
}
function Conditions({ m, draft }: { m: Model; draft?: Flight }) {
  const { now, online, clockWarning, noticeFeed } = m
  const route = draft?.route || m.route
  const selected = !draft && m.selection?.type === 'airport' ? m.selection.p : undefined
  const fields = route.pts.filter((p, i) => p.kind === 'airport' && (i === 0 || i === route.pts.length - 1))
  if (draft?.alternate) fields.push(draft.alternate)
  const available = selected
    ? [selected]
    : fields.filter((p, i) => fields.findIndex((a) => a.id === p.id) === i)
  const [id, pick] = useState('')
  const at = available.find((a) => id === a.id) || available[0]
  const scope = draft ? flightScope(draft) : selected ? airportScope(selected, now) : activeScope(route)
  const wx = weatherEvidence(m.rawWx, m.status, at, now, online, clockWarning)
  const notices = noticeEvidence(noticeFeed, scope, now, online, clockWarning)
  return (
    <>
      <div className="source-context">
        <b>
          {draft
            ? 'Draft · ' + draft.version.slice(0, 8)
            : selected
              ? 'Selected airport'
              : fields.length
                ? 'Active plan'
                : 'Weather & notices'}
        </b>
        {available.length > 1 && (
          <select value={at.id} aria-label="Weather source at" onChange={(e) => pick(e.target.value)}>
            {available.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id}
                {draft?.alternate?.id === a.id ? ' · alternate' : ''}
              </option>
            ))}
          </select>
        )}
      </div>
      {scope && <small>{queryDescription(scope)}</small>}
      <Rows items={[...wx.slice(0, 2), notices, ...wx.slice(2)]} online={online} />
      {noticeFeed.data?.page.kind === 'relay' && <RelayCredit />}
    </>
  )
}
export function DraftSources({ m, draft }: { m: Model; draft: Flight }) {
  const [open, show] = useState(false)
  return (
    <details className="transfer draft-sources" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Draft weather & notice sources</summary>
      {open && <Conditions m={m} draft={draft} />}
    </details>
  )
}
export function SourceReview({ m }: { m: Model }) {
  const { now, online, clockWarning, route, placement, schedule } = m
  const layers = rowsForMap(m)
  const items = staticEvidence(
    now,
    clockWarning,
    schedule.data,
    schedule.issue,
    placement?.entry,
    placement?.hidden,
  )
  const mixed = layers.some((l) => l.id === 'local') && sectional.effective !== cycle.effective
  const from = route.sourceCycle
  return (
    <div className="source-review">
      <h3>Sources in this view</h3>
      <p>
        {online ? 'Each source has its own dates.' : 'Offline · online sources cannot be refreshed.'}{' '}
        {mixed && 'The local chart and directory have different start dates. '}
        {from && from !== cycle.plateCycle && 'Active plan uses directory ' + from + '. '}
        Times in UTC.
      </p>
      <Rows items={[...layers, ...items]} online={online} />
      <Conditions m={m} />
    </div>
  )
}
