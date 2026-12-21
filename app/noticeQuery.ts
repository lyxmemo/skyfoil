import { type Airport, type Route } from './core'
import { sampleTime } from './trackData'
import { validNotice, type Flight, type ManualNotice } from './flights'
import { navlog } from './performance'
import { feedValidity, queryDescription, scopeKey, type FeedPage, type NoticeScope } from './noticeFeed'
import { noticeFile } from './notamFile'
export type QueryResult = { page: FeedPage; notices: ManualNotice[]; issues: string[] }
export type QueryState = { data?: QueryResult; history?: QueryResult[]; error?: string; busy?: boolean }
export function activeScope(route: Route) {
  if (
    route.pts.length < 2 ||
    route.pts[0].kind !== 'airport' ||
    route.pts.at(-1)?.kind !== 'airport' ||
    !route.departure
  )
    return
  const scope = flightScope({ route, buffer: 20 })
  if (Number.isFinite(scope.from) && Number.isFinite(scope.to) && scope.to > scope.from) return scope
}
export function flightScope(f: Pick<Flight, 'route' | 'alternate' | 'buffer'>): NoticeScope {
  const t = navlog(f.route)
  return {
    from: t.departure!,
    to: Math.ceil(t.eta!),
    departure: f.route.pts[0].id,
    destination: f.route.pts.at(-1)!.id,
    alternate: f.alternate?.id,
    buffer: f.buffer,
    route: f.route.pts.map((p) => [p.lon, p.lat]),
  }
}
export function airportScope(a: Airport, now: number): NoticeScope {
  const from = Math.floor(now / 3600000) * 3600000
  return { from, to: from + 6 * 3600000, departure: a.id, buffer: 1, route: [[a.lon, a.lat]] }
}
export function sameScope(x?: NoticeScope, y?: NoticeScope) {
  if (!x || !y) return false
  try {
    return scopeKey(x) === scopeKey(y)
  } catch {
    return false
  }
}
function stable(id: string) {
  // Stable, reversible key for summary comparison. Uncommon long identifiers
  // are carried verbatim in the source fields.
  return Array.from(new TextEncoder().encode(id))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
export function queryRecords(page: FeedPage, cat: Map<string, Airport>, now: number): QueryResult {
  const issues: string[] = [],
    notices: ManualNotice[] = []
  if (page.kind === 'relay') {
    const time = (raw: unknown) => {
      if (typeof raw !== 'string') return
      const value = sampleTime(raw)
      return Number.isFinite(value) ? value : undefined
    }
    const seen = new Set<string>()
    page.features.forEach((entry, i) => {
      try {
        const { station, raw } = entry as { station: string; raw: Record<string, unknown> }
        if (
          typeof raw.number !== 'string' ||
          typeof raw.text !== 'string' ||
          !['N', 'R', 'C'].includes(String(raw.type))
        )
          throw Error()
        const sourceId = String(raw.id || raw.number)
        const key = 'relay_' + stable(station + '_' + sourceId).slice(0, 90)
        if (seen.has(key)) throw Error()
        const airport = cat.get(station)
        const text = raw.text.toUpperCase()
        const facility: ManualNotice['facility'] = /\b(IAP|PROC|ODP|STAR|SID)\b/.test(text)
          ? 'Procedure'
          : /\bTWY\b/.test(text)
            ? 'Taxiway'
            : /\bRWY\b/.test(text)
              ? 'Runway'
              : /\b(NAV|VOR|ILS)\b/.test(text)
                ? 'Navigation'
                : /\bAIRSPACE\b/.test(text)
                  ? 'Airspace'
                  : 'Other'
        const reference = airport && ['Airport', 'Procedure', 'Taxiway', 'Runway'].includes(facility)
        const issue = time(raw.issued_dt)
        const note: ManualNotice = {
          id: raw.number,
          key,
          source: page.source,
          raw: raw.text,
          pinned: false,
          updated: page.received,
          station,
          facility,
          from: time(raw.effective_dt),
          to: time(raw.effective_end_dt),
          point: reference ? { lat: airport.lat, lon: airport.lon } : undefined,
          file: {
            provider: page.source,
            record: sourceId,
            issued: issue,
            modified: time(raw.updated_dt) ?? issue,
            fields: JSON.stringify(raw, null, 2),
            position: reference ? 'Airport reference' : 'No point',
            stationKnown: !!airport,
            schedule: !!raw.schedule || !!raw.cancelled || raw.cancelled_dt != null,
            disposition: 'Station query · verify original location and changes',
            action: raw.type === 'R' ? 'Replacement' : raw.type === 'C' ? 'Cancellation' : 'New',
            fetched: page.received,
            fetchScope: queryDescription(page.scope),
          },
        }
        if (!validNotice(note)) throw Error()
        seen.add(key)
        notices.push(note)
      } catch {
        issues.push('Airport record ' + (i + 1) + ' · Review original response.')
      }
    })
    return { page, notices, issues }
  }
  if (page.features.length) {
    const rows = noticeFile(
      JSON.stringify({ type: 'FeatureCollection', features: page.features }),
      page.source,
      cat,
      now,
    )
    const ids = new Set<string>()
    for (const r of rows) {
      const n = r.note
      if (r.issue || !n?.file) {
        issues.push('Row ' + r.row + ' · ' + (r.issue || 'Missing record'))
        continue
      }
      const id = stable(n.file.record)
      const key = 'feed_' + id.slice(0, 92)
      if (ids.has(key)) {
        issues.push('Row ' + r.row + ' · ID collision. Review source.')
        continue
      }
      ids.add(key)
      notices.push({
        ...n,
        key,
        file: {
          ...n.file,
          provider: page.source,
          fetched: page.received,
          fetchScope: queryDescription(page.scope),
        },
      })
    }
  }
  return { page, notices, issues }
}
const emptyRecords: ManualNotice[] = []
export function queryState(state: QueryState | undefined, s: NoticeScope, now: number, clockWarning = false) {
  const result = state?.data
  const data = result && sameScope(s, result.page.scope) ? result : undefined
  const records = data?.notices || emptyRecords
  let reason = clockWarning
    ? 'Device time unverified.'
    : state?.busy
      ? 'Waiting for source.'
      : state?.error || ''
  reason = reason.replace(/\s+Coverage unknown\.$/i, '')
  if (!reason && result && !data) reason = 'Route, station or UTC window changed. Refresh.'
  if (!reason && data?.issues.length) reason = 'Records require review. Coverage incomplete.'
  if (!reason)
    try {
      reason = feedValidity(data?.page, s, now)
    } catch {
      reason = 'Invalid scope or time. Check flight details.'
    }
  const complete = !reason
  const label = complete
    ? records.length +
      ' provider ' +
      (records.length === 1 ? 'notice' : 'notices') +
      ' in this scope · provider reports complete'
    : 'Coverage unknown · ' + reason
  return { records, complete, label, reason, data }
}
export function feedChanges(current: QueryResult, prior?: QueryResult) {
  if (!prior || current.page.source !== prior.page.source || !sameScope(current.page.scope, prior.page.scope))
    return []
  const earlier = new Map(prior.notices.map((n) => [n.file!.record, n]))
  const updates: string[] = []
  for (const n of current.notices) {
    const prev = earlier.get(n.file!.record)
    if (!prev) updates.push('New record · ' + n.id)
    else if (n.file!.fields !== prev.file!.fields || n.file!.geometry !== prev.file!.geometry)
      updates.push('Changed · ' + n.id)
    earlier.delete(n.file!.record)
  }
  for (const n of earlier.values()) updates.push('No longer returned · ' + n.id + ' · check source')
  return updates
}
