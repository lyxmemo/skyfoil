import { localFeed,pages } from './hosting'
import { type Chart, type Airport, charts, cycle, notams, tfrLink } from './core'
import { chartState, type Health } from './chartState'
import { sectional } from './SectionalOverview'
import { clockAt } from './units'
import { feedState, period, sourceNames } from './freshness'
import { awcLink, obs, forecastAt, stale, type Weather, type Status } from './weather'
import type { PlateEntry } from './plateIndex'
import type { Schedule } from './reservations'
import cycles from './cycles.json'
import { maxAge, queryDescription, type NoticeScope } from './noticeFeed'
import { queryState, type QueryState } from './noticeQuery'

export type SourceLine = {
  id: string
  name: string
  href: string
  status: string
  detail: string
  issue?: boolean
  service?: Chart
}
const faa = 'https://www.faa.gov/air_traffic/flight_info/aeronav/'
export const publication = {
  vfr: faa + 'digital_products/vfr/',
  ifr: faa + 'digital_products/ifr/',
  directory: faa + 'aero_data/NASR_Subscription/',
  dtpp: faa + 'digital_products/dtpp/',
  sua: 'https://www.arcgis.com/home/item.html?id=dd0d1b726e504137ab3c41b21835d05b',
  wx: 'https://aviationweather.gov/',
  street: 'https://openfreemap.org/',
  terrain: 'https://mapterhorn.com/attribution',
  aerial: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer',
}
export const metadataURL = (chart: Chart) =>
  'https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/' +
  charts[chart].server +
  '/MapServer?f=pjson'
// A MapServer subject describes the service. It is never a tile identifier.
export function serviceSubject(chart: Chart, data: unknown) {
  const response = data as { documentInfo?: { title?: unknown; subject?: unknown } }
  const note = response?.documentInfo
  if (
    !charts[chart].server ||
    note?.title !== charts[chart].server ||
    typeof note.subject !== 'string' ||
    note.subject.length > 180
  )
    return
  const text = note.subject.trim()
  if (text && !/[\u0000-\u001f<>]/.test(text)) return text
}
type Edition = { effective: string; next: string }
const dateRange = (ed: Edition) => ed.effective + ' – ' + ed.next + ' · 0901Z'
export function editionState(ed: Edition, now: number, clock = false) {
  if (clock) return 'Check clock'
  const p = period({ from: Date.parse(ed.effective + 'T09:01Z'), to: Date.parse(ed.next + 'T09:01Z') }, now)
  return p === 'Current' ? 'Within dates' : p
}
export function mapEvidence(
  selected: Chart,
  zoom: number,
  health: Health,
  now: number,
  online: boolean,
  clock = false,
  lens = false,
) {
  const m = chartState(selected, zoom, health, now)
  const rows: SourceLine[] = []
  const local = m.local || m.mixed
  const vfr = selected === 'terminal' || selected === 'sectional'
  const link = vfr ? publication.vfr : selected === 'aerial' ? publication.aerial : publication.ifr
  const reason =
    m.reason || (!online ? 'Browser offline' : health.primary === 'loading' ? 'Loading coverage' : '')
  if (m.shown !== selected || m.reason || (health.primary === 'loading' && charts[selected].server))
    rows.push({
      id: 'chosen',
      name: charts[selected].name + ' selected',
      href: link,
      status: reason || 'Fallback',
      detail: 'Displayed · ' + charts[m.shown].name + (m.mixed ? ' · multiple sources' : ''),
      issue: true,
    })
  if (local) {
    const state = editionState(sectional, now, clock)
    rows.push({
      id: 'local',
      name: pages?(health.native?'FAA VFR · web copy':'VFR mosaic'):health.native ? 'Local FAA VFR charts' : 'Local VFR mosaic',
      href: publication.vfr,
      status: state + (m.mixed ? ' · mixed' : ''),
      detail:
        'FAA edition · ' +
        dateRange(sectional) +
        (pages?'. 37 sectionals and 31 terminal area charts. Web compression can affect fine print. Check the FAA source.':health.native ? '. 37 sectionals and 31 terminal area charts. Local GeoTIFFs and scaled previews.' : '. Local crop of 37 sectionals. Publication time unavailable.'),
      issue: state !== 'Within dates' || m.mixed,
    })
  }
  const addOnline = (chart: Chart, reading = false) => {
    const aero = chart === 'aerial'
    rows.push({
      id: reading ? 'lens' : 'online',
      name: (reading ? 'Lens · ' : 'Online · ') + charts[chart].name,
      href: aero
        ? publication.aerial
        : chart === 'terminal' || chart === 'sectional'
          ? publication.vfr
          : publication.ifr,
      status: (online ? '' : 'Offline · ') + (aero ? 'Mixed dates' : 'Edition unknown'),
      detail: aero
        ? 'USGS service refresh · Jun 2024. Capture dates vary. No per-image validity.'
        : 'Tile responses carry no verified chart date or validity window.' +
          (reading ? ' Lens requests use separate online tiles.' : ''),
      issue: true,
      service: aero ? undefined : chart,
    })
  }
  if (charts[m.shown].server && !m.local) addOnline(m.shown)
  if (lens && vfr && health.native) {
    const state = editionState(sectional, now, clock)
    rows.push({ id: 'lens', name: pages?'Lens · FAA VFR web copy':'Lens · local FAA VFR', href: publication.vfr, status: state,
      detail: (pages?'Compressed chart · ':'Native chart pixels · ') + dateRange(sectional), issue: state !== 'Within dates' })
  } else if (lens && charts[selected].server)
    addOnline(
      m.shown === 'aero' ? (selected === 'terminal' && zoom < 9.5 ? 'sectional' : selected) : m.shown,
      true,
    )
  if (!charts[m.shown].server) {
    const street = m.shown === 'street'
    rows.push({
      id: 'base',
      name: charts[m.shown].name + ' base',
      href: street ? publication.street : publication.terrain,
      status: 'Survey dates unknown',
      detail:
        (street ? 'OpenFreeMap streets' : 'Mapterhorn relief') +
        ' · context only. No chart validity.' +
        (online ? '' : ' Browser offline.'),
      issue: true,
    })
  }
  return rows
}

export function staticEvidence(
  now: number,
  clock: boolean,
  s?: Schedule,
  err = '',
  overlay?: PlateEntry,
  hidden = false,
): SourceLine[] {
  const state = editionState(cycle, now, clock)
  const index = overlay?.cycle ?? cycle.plateCycle
  const d = cycles.find((c) => c.plateCycle === index)
  const plateState =
    overlay && index !== cycle.plateCycle
      ? 'Different cycle'
      : d
        ? editionState(d, now, clock)
        : 'Dates unknown'
  const stale =
    !!s &&
    (clock || now < Math.max(s.requested, s.generated, s.received) - 60000 || now - s.generated >= 5 * 60000)
  return [
    {
      id: 'directory',
      name: 'Airport directory · ' + cycle.plateCycle,
      href: publication.directory,
      status: state,
      detail: 'NASR · ' + dateRange(cycle) + '. Cycle dates only.',
      issue: state !== 'Within dates',
    },
    {
      id: 'sua',
      name: 'SUA boundaries',
      href: publication.sua,
      status: 'Activity unknown',
      issue: true,
      detail:
        'FAA export dated ' + cycle.suaUpdated + '. No end date or activation status in the boundary file.',
    },
    {
      id: 'schedule',
      name: 'SUA reservations',
      href: 'https://sua.faa.gov/',
      issue: true,
      status: err ? 'Refresh failed' : !s ? 'No schedule' : stale ? 'Stale / check clock' : 'Check changes',
      detail: [
        err,
        s
          ? 'Generated ' +
            clockAt(s.generated) +
            ' · received ' +
            clockAt(s.received) +
            ' · 24 h from generation. Check entry time and NOTAMs.'
          : 'No reservation issue time or coverage available.',
      ]
        .filter(Boolean)
        .join(' '),
    },
    {
      id: 'plate',
      name: 'FAA d-TPP · ' + index,
      href: publication.dtpp,
      status: plateState,
      issue: plateState !== 'Within dates',
      detail:
        (d ? dateRange(d) + '. ' : 'No matching index. ') +
        (overlay
          ? (hidden ? 'Hidden · ' : 'Overlay · ') + overlay.airport + ' ' + overlay.plate[1] + '. '
          : 'Index only. ') +
        'Verify amendments and NOTAMs separately.',
    },
  ]
}
type Station = Pick<Airport, 'id' | 'lat' | 'lon'> & { lid?: string }
export function weatherEvidence(
  wx: Weather,
  feeds: Status,
  at: Station | undefined,
  now: number,
  online: boolean,
  clock = false,
): SourceLine[] {
  const m = at && (obs(at, wx, now) || obs(at, wx)),
    t = at && (forecastAt(at, wx, now) || forecastAt(at, wx))
  return (['metar', 'taf', 'notices', 'tfr'] as const).map((k) => {
    const weather = k === 'metar' || k === 'taf'
    if(localFeed(k))return { id:k, name:sourceNames[k], href:tfrLink, status:'Unchecked',detail:'Open the FAA map and verify current notices.', issue:true }
    const station = k === 'metar' ? m?.stationReceived : k === 'taf' && t?.provider === 'NWS' && t.received
    const feed = station ? {time:station,busy:false,error:false} : feeds[k]
    const state = feedState(feed, now)
    const origin = feed?.time ? 'Retrieved ' + clockAt(feed.time) + '. ' : 'No successful retrieval. '
    const provider = station ? (k === 'metar' ? 'NOAA AWC ' : 'NWS ') : ''
    const head = provider + sourceNames[k] + (weather && at ? ' · ' + at.id : '')
    const record = k === 'metar' ? m : t
    const src = weather ? (at ? awcLink(record?.id || at.id) : publication.wx) : tfrLink
    let status = state === 'Ready' ? 'Check each issue' : (state as string)
    let detail = weather
      ? 'Issue and validity vary by report. Select an airport to check its station.'
      : 'List and geometry are independent. Check each effective interval and the original restriction.'
    if (at && weather) {
      if (!record) {
        detail = 'No verified station match in this feed.'
        if (state === 'Ready') status = 'No coverage'
      } else if (k === 'metar' && m) {
        status = stale(m, now) ? 'Old / future observation' : 'Observation'
        detail = m.id + ' · observed ' + clockAt(m.ms) + '. No published expiry. Local age limit · 90 min.'
      } else if (t) {
        status = period({ ...t, issued: t.ms }, now)
        detail =
          t.id + ' · issued ' + clockAt(t.ms) + ' · valid ' + clockAt(t.from) + ' – ' + clockAt(t.to) + '.'
      }
    }
    if (state !== 'Ready') status = state
    if (!online) status = 'Offline · ' + (feed?.time ? 'cached ' + status : 'no feed')
    if (clock) status = 'Check clock'
    return {
      id: k,
      name: head,
      href: src,
      status,
      detail: origin + detail,
      issue: !['Current', 'Observation', 'Check each issue'].includes(status),
    }
  })
}
export function noticeEvidence(
  state: QueryState,
  scope: NoticeScope | undefined,
  now: number,
  online: boolean,
  clock = false,
): SourceLine {
  const p = state.data?.page
  const v = scope && queryState(state, scope, now, clock)
  const source = p
    ? (!v?.data ? 'Other query · ' : '') +
      p.source +
      ' · ' +
      queryDescription(p.scope) +
      '. ' +
      (p.generated
        ? 'Generated ' + clockAt(p.generated) + ' · local refresh due ' + clockAt(p.generated + maxAge)
        : 'Generation time unknown') +
      ' · received ' +
      clockAt(p.received) +
      '. '
    : ''
  const reason = !online
    ? 'Offline. Verify the original notices.'
    : v
      ? v.complete
        ? v.label
        : v.reason
      : 'Select a field or set an airport route and UTC departure to check a specific scope.'
  const issue = clock || !online || !v?.complete
  return {
    id: 'notams',
    name: 'Airport & route NOTAMs',
    href: notams,
    status: issue ? 'Coverage unknown' : 'Scoped result',
    detail: source + reason,
    issue,
  }
}
