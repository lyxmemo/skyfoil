import { clockText } from './units'
import { queryState, flightScope, type QueryState } from './noticeQuery'
import { queryDescription } from './noticeFeed'
import { zoneLimits, areaReference } from './airspace'
import { checkSchedule, type Schedule } from './reservations'
import { zoneKey } from './intersections'
import { type Zone } from './core'
import { routeTime, phaseNote, phaseInfo, activeUnits, profileName } from './performance'
import { footprint, includesPoint, spatialMatch } from './noticeGeometry'
import { corridor } from './geodesy'
import { different } from './routeChanges'
export { corridor }
import { cycle, distance, validPos, type Coord, type Route, type Waypoint } from './core'
import { navlog, utcValue, clockAt } from './performance'
import { crossings } from './intersections'
import { feedState, sourceNames, sourceText } from './freshness'
import { noticeGroups, tfrPhase, type TfrStore } from './tfr'
import { stationReports, forecastAt, stale, type Product, type Status, type Weather } from './weather'

export type Flight = {
  key: string
  forkOf?: string
  title: string
  version: string
  cycle: string
  updated: number
  route: Route
  alternate?: Waypoint
  rules: 'VFR' | 'IFR'
  buffer: number
  withdrawn: boolean
  watch: boolean
}
export const facilities = [
  'Runway',
  'Taxiway',
  'Airport',
  'Navigation',
  'Procedure',
  'Airspace',
  'Other',
] as const
export const positions = [
  'Supplied point',
  'Supplied line',
  'Supplied area',
  'Multiple locations',
  'Unverified geometry',
  'Airport reference',
  'No point',
] as const
export const actions = ['New', 'Replacement', 'Cancellation'] as const
export type FileRecord = {
  record: string
  geometry?: string
  disposition?: string
  stationKnown?: boolean
  replaces?: string
  linkKind?: 'record' | 'number'
  provider?: string
  fetchScope?: string
  fetched?: number
  fields: string
  issued?: number
  modified?: number
  action: (typeof actions)[number]
  position: (typeof positions)[number]
  schedule: boolean
}
export type ManualNotice = {
  key: string
  file?: FileRecord
  id: string
  source: string
  raw: string
  station: string
  facility: (typeof facilities)[number]
  point?: Coord
  from?: number
  to?: number
  pinned: boolean
  updated: number
}
export const sections = ['Departure', 'En route', 'Destination', 'Alternate', 'Coverage'] as const
export type Section = (typeof sections)[number]
export type ReportLine = {
  area: Section
  key: string
  label: string
  time: string
  raw: string
  missing?: boolean
  source: string
}
export type StudySummary = {
  key: string
  flight: string
  version: string
  cycle: string
  at: number
  rows: ReportLine[]
  sources: string[]
}
const text = (s: unknown, max = 180) => typeof s === 'string' && s.length <= max
const keyOf = (s: unknown) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s)
const stamp = (s: unknown) => Number.isSafeInteger(s) && Number(s) > 0 && Number(s) < 8640000000000000
export function flightFields(f: Flight) {
  return (
    f &&
    keyOf(f.key) &&
    (f.forkOf === undefined || (keyOf(f.forkOf) && f.forkOf !== f.key)) &&
    text(f.title, 120) &&
    !!f.title.trim() &&
    keyOf(f.version) &&
    text(f.cycle, 4) &&
    /^\d{4}$/.test(f.cycle) &&
    stamp(f.updated) &&
    ['VFR', 'IFR'].includes(f.rules) &&
    typeof f.watch === 'boolean' &&
    typeof f.withdrawn === 'boolean' &&
    !(f.withdrawn && f.watch) &&
    Number.isFinite(f.buffer) &&
    f.buffer >= 1 &&
    f.buffer <= 100 &&
    f.route?.pts[0]?.kind === 'airport' &&
    f.route.pts.at(-1)?.kind === 'airport' &&
    utcValue(f.route.departure || '') != null &&
    (!f.alternate || (f.alternate.kind === 'airport' && f.alternate.id !== f.route.pts.at(-1)?.id))
  )
}
function validRecord(r: FileRecord) {
  return (
    !!r &&
    text(r.record, 120) &&
    !!r.record.trim() &&
    (r.geometry === undefined || text(r.geometry, 2097152)) &&
    (r.disposition === undefined || text(r.disposition, 250)) &&
    (r.stationKnown === undefined || typeof r.stationKnown === 'boolean') &&
    (r.replaces === undefined || text(r.replaces, 120)) &&
    (r.linkKind === undefined || r.linkKind === 'record' || r.linkKind === 'number') &&
    (r.provider === undefined || text(r.provider, 120)) &&
    (r.fetchScope === undefined || text(r.fetchScope, 200)) &&
    (r.fetched === undefined || stamp(r.fetched)) &&
    text(r.fields, 63000) &&
    !!r.fields.trim() &&
    (stamp(r.issued) || (r.provider === 'ATIS Relay' && r.issued === undefined)) &&
    (stamp(r.modified) || (r.provider === 'ATIS Relay' && r.modified === undefined)) &&
    actions.includes(r.action) &&
    positions.includes(r.position) &&
    typeof r.schedule === 'boolean'
  )
}
export function validNotice(n: ManualNotice) {
  return (
    !!n &&
    (n.file === undefined || validRecord(n.file)) &&
    keyOf(n.key) &&
    text(n.id, 80) &&
    !!n.id.trim() &&
    text(n.source, 180) &&
    !!n.source.trim() &&
    text(n.raw, 30000) &&
    !!n.raw.trim() &&
    text(n.station, 10) &&
    /^[A-Z0-9]{0,10}$/.test(n.station) &&
    facilities.includes(n.facility) &&
    typeof n.pinned === 'boolean' &&
    stamp(n.updated) &&
    (!n.point || validPos(n.point)) &&
    (n.from == null || stamp(n.from)) &&
    (n.to == null || stamp(n.to)) &&
    (n.from == null || n.to == null || n.to > n.from)
  )
}
export function validSummary(s: StudySummary) {
  return (
    !!s &&
    keyOf(s.key) &&
    keyOf(s.flight) &&
    keyOf(s.version) &&
    typeof s.cycle === 'string' &&
    /^\d{4}$/.test(s.cycle) &&
    stamp(s.at) &&
    Array.isArray(s.rows) &&
    s.rows.length <= 2000 &&
    s.rows.every(
      (r) =>
        r &&
        sections.includes(r.area) &&
        text(r.key, 512) &&
        text(r.label, 512) &&
        text(r.time, 500) &&
        text(r.raw, 65000) &&
        text(r.source, 220) &&
        (r.missing === undefined || typeof r.missing === 'boolean'),
    ) &&
    Array.isArray(s.sources) &&
    s.sources.length <= 40 &&
    s.sources.every((x) => text(x, 500))
  )
}
export function changed(f: Flight, r: Route) {
  const fields = different(f.route, r)
  return [
    fields.some((k) => k !== 'departure') && 'route or parameters',
    fields.includes('departure') && 'departure time',
    f.cycle !== cycle.plateCycle && 'data cycle',
  ]
    .filter(Boolean)
    .join(', ')
}
export function noticeTiming(n: ManualNotice, start: number, end: number) {
  if (n.file?.action === 'Cancellation') return 'Cancellation · review affected notice'
  if (n.file?.action === 'Replacement') return 'Replacement · review affected notice'
  if (n.file?.schedule) return 'Schedule · check source'
  if (n.to != null && n.to <= start) return 'Ends before trip'
  if (n.from != null && n.from > end) return 'Starts after trip'
  return n.from == null || n.to == null ? 'Time incomplete' : 'Overlaps trip'
}
export function matchNotice(n: ManualNotice, f: Flight) {
  const pts = f.route.pts
  const shape = footprint(n.file)
  const result = shape ? spatialMatch(shape, pts, f.buffer) : undefined
  const leg = result?.leg ?? (n.point ? corridor(pts, n.point) : undefined)
  const station = (p?: Waypoint) => !!(p?.kind === 'airport' && n.station && p.id === n.station)
  const covers = (p?: Waypoint) =>
    !!(p && ((n.point && distance(p, n.point) < 1) || (shape && includesPoint(shape, p))))
  const locate = (test: (p?: Waypoint) => boolean): Section | undefined =>
    test(pts[0])
      ? 'Departure'
      : test(pts.at(-1))
        ? 'Destination'
        : test(f.alternate)
          ? 'Alternate'
          : pts.some(test)
            ? 'En route'
            : undefined
  const area = locate(station) || locate(covers) || (leg && leg.nm <= f.buffer ? 'En route' : undefined)
  const issue =
    result?.issue ||
    (!area && !leg
      ? n.station
        ? 'Location ' + n.station + ' has no verified route position.'
        : 'Location missing.'
      : !area && n.station && n.file?.stationKnown === false
        ? 'Unresolved location ' + n.station + '. Review the geometry.'
        : '')
  return { area, leg, issue, first: result?.first }
}

export function supersessions(records: ManualNotice[], at: number) {
  const affected = new Map<ManualNotice, ManualNotice>()
  for (const n of [...records].sort((a, b) => (a.file?.modified ?? 0) - (b.file?.modified ?? 0))) {
    const file = n.file
    if (
      !file?.replaces ||
      file.action === 'New' ||
      file.issued == null ||
      file.issued > at ||
      (n.from != null && n.from > at) ||
      file.schedule
    )
      continue
    const targets = records.filter(
      (q) =>
        q !== n &&
        q.file &&
        q.file.action !== 'Cancellation' &&
        q.file.issued != null &&
        q.file.issued <= file.issued! &&
        (q.file.provider || q.source) === (file.provider || n.source) &&
        (!n.station || !q.station || q.station === n.station) &&
        (file.linkKind === 'record'
          ? q.file.record === file.replaces
          : n.station && q.station === n.station && q.id === file.replaces!.toUpperCase()),
    )
    if (targets.length === 1) affected.set(targets[0], n)
  }
  return affected
}
export function assessNotices(records: ManualNotice[], f: Flight, start: number, end: number) {
  const replaced = supersessions(records, start)
  const affected = new Set(replaced.values())
  const assessments = records.map((n) => {
    const match = matchNotice(n, f)
    const timing = noticeTiming(n, start, end)
    const change = replaced.get(n)
    let group: 'Matched' | 'Excluded' | 'Review' = 'Matched'
    let reason = match.first ? 'Boundary at ' + match.first.nm.toFixed(1) + ' NM' : match.area || ''
    if (change) {
      group = 'Excluded'
      reason = (change.file?.action === 'Replacement' ? 'Replaced' : 'Cancelled') + ' by ' + change.id
    } else if (n.file?.action === 'Cancellation') {
      group = 'Review'
      reason = affected.has(n) ? 'Cancellation linked' : 'Cancellation target unverified'
    } else if (!n.file?.schedule && ((n.to != null && n.to <= start) || (n.from != null && n.from > end))) {
      group = 'Excluded'
      reason = n.to != null && n.to <= start ? 'Ends before trip' : 'Starts after trip'
    } else if (match.issue) {
      group = 'Review'
      reason = match.issue
    } else if (n.file?.action === 'Replacement' && !affected.has(n)) {
      group = 'Review'
      reason = 'Replacement target unverified'
    } else if (!match.area) {
      group = 'Excluded'
      reason = 'Outside ' + f.buffer + ' NM route buffer and named airports'
    } else if (n.file?.schedule || n.from == null || n.to == null) {
      group = 'Review'
      reason = timing
    }
    return { n, match, timing, group, reason }
  })
  const counts = (group: string) => assessments.filter((e) => e.group === group).length
  const matched = counts('Matched'),
    excluded = counts('Excluded'),
    review = counts('Review')
  const imported = records.filter((n) => n.file && !n.file.provider).length
  const fetched = records.filter((n) => n.file?.provider).length
  const text = [
    imported + ' imported',
    fetched ? fetched + ' fetched' : '',
    records.length - imported - fetched + ' manual',
    matched + ' matched',
    excluded + ' excluded',
    review + ' to review',
  ]
    .filter(Boolean)
    .join(' · ')
  return { assessments, imported, matched, excluded, review, text }
}
const reporting: Product[] = ['metar', 'taf', 'pirep', 'sigmet', 'airmet', 'tfr', 'notices']
const labelPeriod = (a?: number, b?: number) => [clockAt(a), clockAt(b)].join(' – ')
export type Sources = {
  cat?: { zones: Zone[]; extensions: Set<string> }
  schedule?: { data?: Schedule }
  noticeFeed?: QueryState
  clockWarning?: boolean
  currentWx: Weather
  rawWx: Weather
  status: Status
  now: number
  tfrDetails: TfrStore
}
export function study(
  f: Flight,
  { currentWx: wx, rawWx, status, now, tfrDetails, cat, schedule, noticeFeed, clockWarning }: Sources,
  manual: ManualNotice[],
): StudySummary {
  const log = navlog(f.route),
    pts = f.route.pts,
    start = log.departure!,
    end = log.eta!,
    rows: ReportLine[] = []
  const source = (k: Product) => sourceNames[k] + ' · ' + feedState(status[k], now)
  const gap = (area: Section, key: string, label: string, source: string) =>
    rows.push({ area, key, label, source, missing: true, time: '', raw: '' })
  const assigned = new Set<string>()
  function station(p: Waypoint, area: Section, target?: number) {
    const id = p.id,
      reports = stationReports(p, wx, now),
      m = reports[0],
      t = forecastAt(p, rawWx, now)
    for (const report of reports) assigned.add(report.id)
    if (m)
      rows.push({
        area,
        key: 'metar/' + m.id,
        label: (m.id === id ? id : id + ' · Station ' + m.id) + ' · ' + m.cat + ' · observation',
        time: clockAt(m.ms),
        raw: m.raw,
        source: source('metar'),
      })
    else gap(area, 'metar/' + id, id + ' · Current observation unavailable', source('metar'))
    if (
      t &&
      ['Ready', 'Cached'].includes(feedState(status.taf, now)) &&
      t.ms <= now &&
      t.to > now &&
      t.from < t.to
    ) {
      const covered = target == null ? undefined : target >= t.from && target < t.to
      rows.push({
        area,
        key: 'taf/' + t.id,
        label:
          (t.id === id ? id : id + ' · Station ' + t.id) +
          ' · TAF' +
          (covered == null
            ? ' · arrival time unknown'
            : covered
              ? ' · covers ' + clockAt(target)
              : ' · outside planned time'),
        source: source('taf'),
        time: 'Issued ' + clockAt(t.ms) + ' · ' + labelPeriod(t.from, t.to),
        raw: t.raw,
        missing: covered !== true,
      })
    } else gap(area, 'taf/' + id, id + ' · Forecast unavailable', source('taf'))
  }
  station(pts[0], 'Departure', start)
  station(pts.at(-1)!, 'Destination', end)
  if (f.alternate) station(f.alternate, 'Alternate')
  else gap('Alternate', 'alt', 'Alternate airport unspecified', 'Draft')
  const done = new Set([pts[0].id, pts.at(-1)!.id, f.alternate?.id])
  for (const [i, p] of pts.entries())
    if (p.kind === 'airport' && !done.has(p.id)) {
      station(p, 'En route', log.rows[i - 1]?.eta)
      done.add(p.id)
    }
  const legLabel = (i: number) => pts[i - 1].id + ' → ' + pts[i].id
  // Narrow using a conservative latitude bound before computing cross-track distances.
  const low = Math.min(...pts.map((x) => x.lat)) - f.buffer / 58
  const near = (p: Coord) => (p.lat >= low ? corridor(pts, p) : { nm: Infinity, leg: 0 })
  const stations = Object.values(wx.metar)
    .filter((p) => !assigned.has(p.id) && !done.has(p.id) && !stale(p, now) && p.lat >= low)
    .map((p) => ({ p, ...near(p) }))
    .filter((r) => r.nm <= f.buffer)
    .sort((a, b) => a.nm - b.nm)
  for (const { p, leg, nm } of stations.slice(0, 12)) {
    rows.push({
      area: 'En route',
      key: 'metar/' + p.id,
      label: p.id + ' · ' + legLabel(leg) + ' · ' + nm.toFixed(1) + ' NM · ' + p.cat,
      time: clockAt(p.ms),
      raw: p.raw,
      source: source('metar'),
    })
  }
  if (stations.length > 12)
    gap(
      'Coverage',
      'more-metar',
      stations.length -
        12 +
        ' additional ' +
        (stations.length === 13 ? 'observation' : 'observations') +
        ' omitted. Showing the 12 closest to the track.',
      source('metar'),
    )
  for (const p of wx.pirep) {
    const { leg, nm } = near(p)
    if (nm <= f.buffer)
      rows.push({
        area: 'En route',
        key: 'pirep/' + p.id + '/' + p.time + '/' + p.lat + '/' + p.lon,
        label: legLabel(leg) + ' · ' + p.kind + ' · ' + nm.toFixed(1) + ' NM',
        time: clockAt(p.time),
        raw: p.raw,
        source: source('pirep'),
      })
  }
  const hits = crossings(pts, [...wx.tfr, ...wx.sigmet, ...wx.airmet])
  for (const { z, leg, lastLeg, nm } of hits) {
    const k = z.type === 'tfr' ? 'tfr' : z.type === 'sigmet' ? 'sigmet' : 'airmet'
    let raw = z.raw || '',
      time = labelPeriod(z.from, z.to)
    if (k === 'tfr') {
      const item = tfrDetails[z.id],
        d = item?.data,
        n = wx.notices.find((x) => x.notam_id === z.id)
      if (
        d &&
        !item.error &&
        d.mod === n?.mod_abs_time &&
        now >= d.fetched - 60000 &&
        now - d.fetched < 1200000
      ) {
        time = tfrPhase(d.windows, start) + ' at departure · issued ' + clockAt(d.issued)
        raw = d.raw
      } else {
        time = 'Schedule unknown · see FAA TFR list'
        raw = n?.description || z.remarks || ''
      }
    } else
      time = 'Issued ' + clockAt(z.issued) + ' · ' + (z.forecast ? 'Forecast ' + clockAt(z.forecast) : time)
    rows.push({
      area: 'En route',
      key: k + '/' + z.id + '/' + (z.forecast || 0) + '/' + leg + '/' + nm.toFixed(1),
      label:
        pts[leg - 1].id + ' → ' + pts[lastLeg].id + ' · ' + z.id + ' ' + z.n + ' · ' + z.lo + ' to ' + z.hi,
      time,
      raw,
      source: source(k),
      missing: !raw || !!(k === 'tfr' && time.startsWith('Schedule')),
    })
  }
  const unmatched = noticeGroups(wx.notices, wx.tfr).filter((g) => !g.areas.length).length
  if (unmatched)
    gap(
      'Coverage',
      'missing-tfr',
      unmatched +
        ' TFR ' +
        (unmatched === 1 ? 'notice has' : 'notices have') +
        ' no matched geometry. Check the full list.',
      source('notices'),
    )
  const scope = flightScope(f),
    query = queryState(noticeFeed, scope, now, clockWarning)
  const records = manual.concat(query.data?.page.kind === 'relay' ? [] : query.records)
  const assessment = assessNotices(records, f, start, end)
  if (records.length)
    rows.push({
      area: 'Coverage',
      key: 'notice-tally',
      label: assessment.text,
      time: clockAt(start) + ' – ' + clockText(end, false, true),
      source: 'NOTAM records',
      raw: assessment.assessments
        .map((r) => r.n.id + ' · ' + r.group + ' · ' + r.reason)
        .join('\n')
        .slice(0, 65000),
      missing: !!assessment.review,
    })
  for (const { n, match, group, reason, timing } of assessment.assessments) {
    const { area, leg } = match
    const related = area && group !== 'Excluded'
    const status = [
      n.pinned ? 'Pinned' : '',
      n.id,
      n.station,
      n.facility,
      n.file?.position,
      group,
      reason,
      timing,
      leg && area === 'En route' ? legLabel(leg.leg) : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const row: ReportLine = {
      area: related ? area : 'Coverage',
      key: 'manual/' + n.key,
      source: (n.file?.provider ? 'Provider · ' : n.file ? 'Imported · ' : 'Manual · ') + n.source,
      label: status.slice(0, 512),
      time: (n.file ? 'Issued ' + clockAt(n.file.issued) + ' · ' : '') + labelPeriod(n.from, n.to),
      raw: group === 'Excluded' && !n.pinned && !n.file ? '' : n.raw,
      missing: group === 'Review',
    }
    rows.push(row)
    if (group === 'Review' && related) rows.push({ ...row, area: 'Coverage', key: 'review/' + n.key })
  }
  if (!rows.some((r) => r.area === 'En route'))
    gap(
      'En route',
      'none',
      'No matching items from the available feeds. Review coverage below.',
      'Study summary',
    )
  for (const k of reporting)
    if (feedState(status[k], now) !== 'Ready') gap('Coverage', 'feed/' + k, source(k), sourceNames[k])
  if (cat?.extensions.has('sua')) {
    for (const x of crossings(
      pts,
      cat.zones.filter((z) => z.type === 'sua'),
    )) {
      const z = x.z,
        enter = routeTime(log, x.nm)?.time,
        leave = routeTime(log, x.exit)?.time
      const check = checkSchedule(z, schedule?.data, now, enter, leave, clockWarning)
      const mentions = areaReference(z.n)
      const references = records.filter((n) => mentions(n.raw))
      rows.push({
        area: 'En route',
        key: 'sua/' + zoneKey(z) + '/' + x.leg + '/' + x.nm.toFixed(2),
        label: [
          z.n,
          z.s,
          zoneLimits(z),
          x.nm.toFixed(1) + ' – ' + x.exit.toFixed(1) + ' NM',
          'Activity unknown',
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 512),
        time: labelPeriod(enter, leave) + ' · ' + check.reason,
        source:
          'FAA SUA modified ' +
          cycle.suaUpdated +
          (schedule?.data ? ' · SUA/GW ' + clockAt(schedule.data.generated) : ''),
        raw: [
          z.hours,
          z.agency,
          z.remarks,
          z.ex ? 'Published exclusion' : '',
          ...check.overlapping.map((r) => r.raw),
          ...references.map((n) => n.id + ' · ' + n.raw),
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 65000),
        missing: true,
      })
    }
  } else gap('Coverage', 'missing-sua', 'Special use airspace unavailable. Activity unknown.', 'FAA SUA')
  if (f.route.profile)
    rows.push({
      area: 'Coverage',
      key: 'performance',
      label: (log.model + ' · ' + profileName(f.route) + (log.warning ? ' · ' + log.warning : '')).slice(
        0,
        512,
      ),
      time: clockAt(start) + ' – ' + clockText(end, false, true),
      source: 'Plan aircraft snapshot · ' + clockAt(f.route.profile.aircraft.ts),
      raw: [phaseNote(log), ...log.markers.map((p) => phaseInfo(p, activeUnits(f.route)))].join('\n'),
      missing: !!log.warning,
    })
  const page = query.data?.page
  rows.push({
    area: 'Coverage',
    key: 'manual',
    label:
      (page?.kind === 'relay'
        ? 'Coverage unknown · Station query only. See temporary provider results.'
        : query.label.slice(0, 450)) + ' · Verify changes, cancellations and schedules.',
    time: queryDescription(scope),
    source: page
      ? page.source +
        (page.kind === 'relay'
          ? ' · Station check only · See temporary results'
          : ' · Generated ' + clockAt(page.generated)) +
        ' · Fetched ' +
        clockAt(page.received)
      : 'NOTAM',
    missing: !query.complete,
    raw: (page?.kind === 'relay' ? [] : query.data?.issues || []).join('\n').slice(0, 65000),
  })
  if (rows.length > 2000) {
    rows.sort((a, b) => Number(b.area === 'Coverage') - Number(a.area === 'Coverage'))
    rows.splice(1999, rows.length, {
      area: 'Coverage',
      key: 'limit',
      label: 'Summary truncated at 2,000 items. Review original sources and the NOTAM notebook.',
      source: 'Local limit',
      time: '',
      raw: '',
      missing: true,
    })
  }
  return {
    key: crypto.randomUUID(),
    flight: f.key,
    version: f.version,
    at: now,
    cycle: cycle.plateCycle,
    rows,
    sources: reporting.map((k) => sourceText(k, status[k], now)),
  }
}
export function changes(a: StudySummary | undefined, b: StudySummary) {
  if (!a) return []
  if (a.flight !== b.flight || a.version !== b.version || a.cycle !== b.cycle)
    return ['Draft or edition changed. Save a new summary.']
  // Several boundaries can cross the same leg at the same distance and
  // several aircraft can report in one minute. Compare rows as multisets.
  const groups = new Map<string, { before: ReportLine[]; after: ReportLine[] }>()
  for (const [summary, side] of [
    [a, 'before'],
    [b, 'after'],
  ] as const)
    for (const row of summary.rows) {
      const key = row.area + '/' + row.key
      const pair = groups.get(key) || { before: [] as ReportLine[], after: [] as ReportLine[] }
      pair[side].push(row)
      groups.set(key, pair)
    }
  const diff = new Set<string>()
  const name = (r: ReportLine) => [r.area, r.source, r.label].join(' · ')
  for (const { before, after } of groups.values()) {
    const pending = after.filter((r) => {
      const same = before.findIndex(
        (old) =>
          old.raw === r.raw &&
          old.label === r.label &&
          old.time === r.time &&
          old.source === r.source &&
          old.missing === r.missing,
      )
      if (same === -1) return true
      before.splice(same, 1)
      return false
    })
    for (const r of pending) diff.add((before.shift() ? 'Updated · ' : 'Added · ') + name(r))
    for (const r of before) diff.add('No longer listed · ' + name(r))
  }
  return [...diff]
}
