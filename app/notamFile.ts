import { readFootprint, suppliedPoint } from './noticeGeometry'
import { type Coord, type Airport } from './core'
import { validNotice, type ManualNotice, type FileRecord } from './flights'
import { sampleTime } from './trackData'
import { type Projection } from './library'

type Fields = Record<string, unknown>
export type FilePreview = {
  row: number
  note?: ManualNotice
  previous?: ManualNotice
  issue?: string
  warnings: string[]
}
const parsedObject = (v: unknown): v is Fields => v !== null && typeof v === 'object' && !Array.isArray(v)
const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
function required(v: unknown, name: string) {
  const s = clean(v)
  if (!s || /[\x00-\x1f]/.test(s)) throw Error('Missing or malformed ' + name + '.')
  return s
}
function when(v: unknown, name: string) {
  const t = sampleTime(required(v, name))
  if (!Number.isFinite(t)) throw Error('Invalid ' + name + '. Expected an ISO timestamp with a zone.')
  return t
}
const hints: Record<string, ManualNotice['facility']> = {
  RWY: 'Runway',
  TWY: 'Taxiway',
  AD: 'Airport',
  APRON: 'Airport',
  NAV: 'Navigation',
  IAP: 'Procedure',
  ODP: 'Procedure',
  SID: 'Procedure',
  STAR: 'Procedure',
  VFP: 'Procedure',
  AIRSPACE: 'Airspace',
  'AIR SPACE': 'Airspace',
  AIR: 'Airspace',
  DME: 'Navigation',
  VOR: 'Navigation',
  ILS: 'Navigation',
  FDC: 'Procedure',
  DP: 'Procedure',
}
function readRow(
  row: unknown,
  source: string,
  index: Map<string, Airport>,
  now: number,
  warnings: string[],
): ManualNotice {
  if (
    !parsedObject(row) ||
    row.type !== 'Feature' ||
    !parsedObject(row.properties) ||
    !parsedObject(row.properties.coreNOTAMData) ||
    !parsedObject(row.properties.coreNOTAMData.notam)
  )
    throw Error('Expected a GeoJSON Feature with properties.coreNOTAMData.notam.')
  const fields = row.properties.coreNOTAMData.notam
  const id = required(fields.number, 'notice number').toUpperCase()
  const record = required(fields.id, 'source record ID')
  const byRecord = [fields.replacesId, fields.cancelsId, fields.replacedNotamId, fields.cancelledNotamId]
    .map(clean)
    .find(Boolean)
  const byNumber = [
    fields.cancelledNotamNumber,
    fields.replacedNotamNumber,
    fields.cancelledNumber,
    fields.previousNumber,
    fields.replaces,
    fields.cancels,
  ]
    .map(clean)
    .find(Boolean)
  const action = ({ N: 'New', R: 'Replacement', C: 'Cancellation' } as const)[
    clean(fields.type).toUpperCase() as 'N' | 'R' | 'C'
  ]
  if (!action || typeof action !== 'string') throw Error('Unknown notice type. Check the original file.')
  const issued = when(fields.issued, 'issue time'),
    modified = fields.lastUpdated ? when(fields.lastUpdated, 'last update') : issued
  if (modified < issued) throw Error('The source update predates the issue time.')
  if (issued > now || modified > now) throw Error('Future issue or update. Check the file and device clock.')
  const raw = fields.text
  if (typeof raw !== 'string' || !raw.trim()) throw Error('The original notice text is missing.')
  const stationId = (clean(fields.icaoLocation) || clean(fields.location)).toUpperCase()
  if (stationId && !/^[A-Z0-9]{1,10}$/.test(stationId)) throw Error('Invalid location identifier.')
  const airport = index.get(stationId),
    station = airport?.id || stationId
  const start = fields.effectiveStart,
    end = fields.effectiveEnd
  const from = start == null || start === '' ? undefined : when(start, 'start time')
  const to = end == null || end === '' || end === 'PERM' || end === 'UFN' ? undefined : when(end, 'end time')
  if (from !== undefined && to !== undefined && to <= from) throw Error('The end must follow the start.')
  if (!from || !to) warnings.push('Time incomplete. Inspect the original fields.')
  const schedule = [
    'schedule',
    'scheduleAndInterval',
    'effectiveEndIsEstimated',
    'estEnd',
    'dailySchedule',
  ].some((k) => !!fields[k] && fields[k] !== 'false')
  const replaces = action === 'New' ? undefined : byRecord || byNumber
  if (action !== 'New')
    warnings.push(
      action +
        (replaces
          ? ' · Verify reference ' + replaces + '.'
          : ' · Affected record not identified. Review source.'),
    )
  if (schedule) warnings.push('Schedule or estimated end. Verify all periods in the source.')
  const word = clean(fields.keyword).toUpperCase() || raw.trim().toUpperCase().split(/\s+/)[0]
  const facility = Object.hasOwn(hints, word) ? hints[word] : 'Other'
  const geometry = row.geometry
  let point: Coord | undefined
  let position: FileRecord['position'] = 'No point'
  let disposition = ''
  if (geometry != null) {
    const f = readFootprint(geometry)
    if (f.type === 'Point') {
      point = suppliedPoint(f)
      if (!point) throw Error('Point is invalid or outside map coverage.')
      position = 'Supplied point'
    } else if (f.issue) position = 'Unverified geometry'
    else if (f.type === 'Polygon' || f.type === 'MultiPolygon') position = 'Supplied area'
    else if (f.type === 'LineString' || f.type === 'MultiLineString') position = 'Supplied line'
    else position = 'Multiple locations'
    disposition = f.issue || f.type + ' · WGS84'
    if (f.issue) warnings.push(f.issue + ' Original retained for review.')
  } else if (airport && ['Airport', 'Runway', 'Taxiway', 'Procedure'].includes(facility)) {
    point = { lat: airport.lat, lon: airport.lon }
    position = 'Airport reference'
  }
  if (station && !airport) warnings.push('Unresolved identifier ' + station + '. Review location and source.')
  if (position === 'No point') warnings.push('No geometry. Only explicit station matches can be assigned.')
  const note: ManualNotice = {
    key: crypto.randomUUID(),
    id,
    station,
    raw,
    source,
    facility,
    from,
    to,
    point,
    pinned: false,
    updated: now,
    file: {
      record,
      issued,
      modified,
      position,
      action,
      schedule,
      fields: JSON.stringify(fields, null, 2),
      geometry: geometry != null ? JSON.stringify(geometry) : undefined,
      disposition,
      stationKnown: !!airport,
      replaces,
      linkKind: replaces ? (byRecord ? 'record' : 'number') : undefined,
    },
  }
  if (!validNotice(note)) throw Error('Original or metadata is too long or invalid.')
  return note
}
export function noticeFile(
  text: string,
  source: string,
  index: Map<string, Airport>,
  now: number,
): FilePreview[] {
  if (text.length > 2 * 1024 * 1024) throw Error('File exceeds 2 MB.')
  if (!source.trim() || source.trim().length > 160)
    throw Error('Enter a source and edition to review this file.')
  let doc: unknown
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw Error('Unreadable JSON. Check the full original file.')
  }
  if (!parsedObject(doc)) throw Error('Expected a GeoJSON Feature, FeatureCollection or items list.')
  if (doc.crs != null) throw Error('Only WGS84 GeoJSON without a custom coordinate system is supported.')
  const rows = doc.type === 'Feature' ? [doc] : doc.type === 'FeatureCollection' ? doc.features : doc.items
  if (!Array.isArray(rows) || !rows.length)
    throw Error('No notice features to review. Check the original source.')
  if (rows.length > 300) throw Error('Select 300 or fewer records per file.')
  const ids = new Map<string, FilePreview>()
  return rows.map((r, i) => {
    const preview: FilePreview = { row: i + 1, warnings: [] }
    try {
      if (parsedObject(r) && r.crs != null) throw Error('Custom coordinate system. Use WGS84.')
      const n = readRow(r, source.trim(), index, now, preview.warnings)
      preview.note = n
      for (const id of ['id/' + n.file!.record, 'loc/' + n.station + '/' + n.id]) {
        const repeated = ids.get(id)
        if (repeated)
          preview.issue = repeated.issue = 'Repeated ID in file. Choose the correct version separately.'
        ids.set(id, preview)
      }
    } catch (e) {
      preview.issue = e instanceof Error ? e.message : 'Unreadable feature.'
    }
    return preview
  })
}
export function compareNotices(file: FilePreview[], view: Projection) {
  const known = view.latest
    .filter((r) => r.key.startsWith('notice/'))
    .map((r) => ({
      active: !!r.value,
      conflict: view.conflicts.has(r.key),
      n: (r.value || view.groups.get(r.key)?.find((x) => x.value)?.value) as ManualNotice | undefined,
    }))
  return file.map<FilePreview>((row) => {
    const n = row.note
    if (!n?.file || row.issue) return row
    const prior = known.filter(
      ({ n: p }) => p && (p.file?.record === n.file?.record || (p.station === n.station && p.id === n.id)),
    )
    if (!prior.length) return row
    const { active, conflict, n: p } = prior[0]
    if (!active) return { ...row, issue: 'Archived locally. Review the library first.' }
    if (
      prior.length !== 1 ||
      conflict ||
      !p?.file ||
      p.file.record !== n.file.record ||
      p.station !== n.station ||
      p.id !== n.id
    )
      return { ...row, issue: 'Conflicting ID or location. Review the existing notice first.' }
    if (
      p.file.modified === n.file.modified &&
      p.file.fields === n.file.fields &&
      p.file.geometry === n.file.geometry &&
      p.point?.lat === n.point?.lat &&
      p.point?.lon === n.point?.lon
    )
      return { ...row, issue: 'Already saved.' }
    if (p.file.modified == null || n.file.modified == null || p.file.modified >= n.file.modified)
      return { ...row, issue: 'Same or older update time. Compare sources manually.' }
    return { ...row, previous: p, note: { ...n, key: p.key, pinned: p.pinned } }
  })
}
