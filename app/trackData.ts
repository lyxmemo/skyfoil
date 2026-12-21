import { validPos, distance, type Coord } from './core'
export type TrackPoint = Coord & {
  meters: number | null
  time: number
  speed: number | null
  breakBefore: boolean
  nm: number
}
export type TrackIssue = { row: number; index: number; reason: string }
export type Track = { name: string; points: TrackPoint[]; issues: TrackIssue[]; skipped: number }
const child = (e: Element, k: string) =>
  Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1 && (n as Element).localName === k)
const field = (e: Element, k: string) => child(e, k)[0]?.textContent?.trim() || ''
function numeric(s: string | undefined | null) {
  return s && /^[+-]?\d+(?:\.\d+)?$/.test(s.trim()) ? Number(s) : NaN
}
export function sampleTime(value: string) {
  const iso =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    )
  if (!iso) return NaN
  const calendar = Date.parse(iso[1] + 'T00:00:00Z')
  if (!Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== iso[1]) return NaN
  return Date.parse(value)
}
export function trackFile(raw: string, parser: Pick<DOMParser, 'parseFromString'> = new DOMParser()) {
  if (raw.length > 16 * 1024 * 1024) throw Error('GPX exceeds 16 MB.')
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error('External XML data is not supported.')
  const doc = parser.parseFromString(raw, 'application/xml')
  const root = doc.documentElement
  if (root?.localName !== 'gpx' || doc.getElementsByTagName('parsererror').length)
    throw Error('Select a readable GPX file.')
  const source = child(root, 'trk')
  if (!source.length) throw Error('No GPX tracks. For planned routes, use Library → Backup & import.')
  const tracks: Track[] = []
  let total = 0
  for (const trk of source) {
    const points: TrackPoint[] = [],
      issues: TrackIssue[] = []
    let skipped = 0,
      row = 0
    for (const part of child(trk, 'trkseg')) {
      let split = true
      for (const el of child(part, 'trkpt')) {
        if (++total > 80000) throw Error('The file exceeds 80,000 samples. Select a shorter recording.')
        row++
        const lat = numeric(el.getAttribute('lat')),
          lon = numeric(el.getAttribute('lon')),
          time = sampleTime(field(el, 'time'))
        const ele = field(el, 'ele'),
          altitude = numeric(ele)
        const prev = points.at(-1)
        const reason = !validPos({ lat, lon })
          ? 'Invalid position or outside map extent'
          : !Number.isFinite(time)
            ? 'Missing or invalid timestamp with time zone'
            : prev && time <= prev.time
              ? 'Duplicate or reversed timestamp'
              : ''
        if (reason) {
          skipped++
          split = true
          issues.push({ row, index: points.length, reason })
          continue
        }
        const meters = Number.isFinite(altitude) && altitude >= -1500 && altitude <= 40000 ? altitude : null
        if (ele && meters === null)
          issues.push({ row, index: points.length, reason: 'Elevation out of display range' })
        const seconds = prev ? (time - prev.time) / 1000 : 0
        const nm = prev ? distance(prev, { lat, lon }) : 0
        const speed = seconds > 0 ? (nm * 3600) / seconds : null
        if (!split && (seconds > 300 || (speed !== null && speed > 900))) {
          split = true
          issues.push({
            row,
            index: points.length,
            reason: seconds > 300 ? 'Gap over 5 min' : 'Jump over 900 kt',
          })
        }
        points.push({
          lat,
          lon,
          time,
          meters,
          breakBefore: split,
          speed: split ? null : speed,
          nm: (prev?.nm || 0) + (split ? 0 : nm),
        })
        split = false
      }
    }
    for (const issue of issues) issue.index = Math.min(issue.index, points.length - 1)
    tracks.push({
      name: field(trk, 'name').slice(0, 120) || 'Track ' + (tracks.length + 1),
      points,
      issues,
      skipped,
    })
  }
  if (!tracks.some((t) => t.points.length >= 2))
    throw Error(
      'Need at least two valid, increasing, time-stamped track points in the map area. Check the file and time zones.',
    )
  return tracks
}
// A gap never becomes a straight line or an invented position.
export function cursorAt(points: TrackPoint[], time: number) {
  let low = 0,
    high = points.length
  while (low + 1 < high) {
    const i = (low + high) >> 1
    if (points[i].time <= time) low = i
    else high = i
  }
  const pt = points[low],
    next = points[low + 1]
  return { index: low, point: pt, gap: !!(next?.breakBefore && time > pt.time && time < next.time) }
}
const escapeXml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
export function trackGPX(track: Track, first = 0, last = track.points.length - 1) {
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    last >= track.points.length ||
    first >= last
  )
    throw Error('Select at least two samples.')
  let body = ''
  for (let i = first; i <= last; i++) {
    const p = track.points[i]
    if (i === first || p.breakBefore) body += (i === first ? '' : '</trkseg>') + '<trkseg>\n'
    body +=
      '<trkpt lat="' +
      p.lat +
      '" lon="' +
      p.lon +
      '">' +
      (p.meters === null ? '' : '<ele>' + p.meters + '</ele>') +
      '<time>' +
      new Date(p.time).toISOString() +
      '</time></trkpt>\n'
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Skyfoil" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>' +
    escapeXml(track.name) +
    '</name>\n' +
    body +
    '</trkseg></trk></gpx>'
  )
}
export const formatSample = (time: number) =>
  new Date(time).toISOString().replace('T', ' ').replace('.000Z', 'Z')
export function trackBounds(points: Coord[]) {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const p of points) {
    north = Math.max(north, p.lat)
    south = Math.min(south, p.lat)
    west = Math.min(west, p.lon)
    east = Math.max(east, p.lon)
  }
  return { west, south, east, north }
}
