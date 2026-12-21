import { type Catalog, type Coord, type Waypoint, validPos } from './core'
export const asUserPoint = (p: Coord): Waypoint | undefined =>
  'uid' in p && typeof p.uid === 'string' && 'kind' in p && p.kind === 'point' ? (p as Waypoint) : undefined
// A route occurrence may carry an earlier copy of a private waypoint.
// Library edits always start from the current record and never mutate p.
export function privateEditSource(p: Coord, points: Waypoint[]) {
  const prior = asUserPoint(p)
  const record = prior && points.find((q) => q.uid === prior.uid)
  const differs =
    !!record &&
    !!prior &&
    (prior.lat !== record.lat ||
      prior.lon !== record.lon ||
      prior.id !== record.id ||
      prior.name !== record.name ||
      (prior.note || '') !== (record.note || ''))
  return { record, position: record || p, fields: record || prior, differs }
}

export function customMatches(points: Waypoint[], query: string) {
  const q = query.trim().toUpperCase()
  if (!q) return []
  return points
    .filter((p) => p.kind === 'point' && (p.id + ' ' + p.name).toUpperCase().includes(q))
    .sort(
      (a, b) => Number(b.id.toUpperCase() === q) - Number(a.id.toUpperCase() === q) || a.id.localeCompare(b.id),
    )
}
export function pointConflict(p: Waypoint, points: Waypoint[], cat: Catalog) {
  if (!validPos(p)) return 'Outside the local WGS84 map bounds.'
  if (!/^[A-Z][A-Z0-9_-]{0,19}$/.test(p.id) || p.id === 'DCT' || /^[VJQT]\d{1,4}$/.test(p.id))
    return 'Use 1–20 letters, numbers, _ or - starting with a letter. Avoid airway IDs and DCT.'
  if (!p.name.trim() || p.name.length > 180 || /[\x00-\x1f]/.test(p.name) || (p.note?.length || 0) > 4000)
    return 'Name or note is missing or too long.'
  if (cat.exact(p.id).length || cat.airways.has(p.id))
    return 'ID also used by a published facility or route. Rename this point.'
  if (points.some((x) => x.id.toUpperCase() === p.id && x.uid !== p.uid)) return 'This ID is in your library.'
  return ''
}
export function parsePoints(raw: string) {
  const file = JSON.parse(raw)
  if (
    file?.type !== 'FeatureCollection' ||
    !Array.isArray(file.features) ||
    !file.features.length ||
    file.features.length > 500
  )
    throw Error('Use a GeoJSON FeatureCollection with 1–500 points.')
  if (file.crs && !/^(?:urn:ogc:def:crs:OGC:1.3:CRS84|EPSG:4326)$/.test(file.crs.properties?.name))
    throw Error('Use WGS84 longitude, latitude. Reproject before importing.')
  return file.features.map((feature: unknown, i: number) => {
    const f = feature as {
      type: string
      crs?: unknown
      geometry?: { type: string; coordinates: number[]; crs?: unknown }
      properties?: Record<string, unknown>
    }
    const xy = f?.geometry?.coordinates,
      properties = f?.properties
    if (
      f?.type !== 'Feature' ||
      f.crs ||
      f.geometry?.crs ||
      f.geometry?.type !== 'Point' ||
      !Array.isArray(xy) ||
      xy.length !== 2 ||
      !xy.every(Number.isFinite)
    )
      throw Error('Expected a 2D WGS84 Point at row ' + (i + 1) + '.')
    const id = typeof properties?.id === 'string' ? properties.id.trim().toUpperCase() : ''
    const name = typeof properties?.name === 'string' ? properties.name.trim() : id
    const note = typeof properties?.note === 'string' ? properties.note : ''
    return {
      uid: crypto.randomUUID(),
      kind: 'point',
      type: 'User waypoint',
      id,
      name,
      note,
      lon: xy[0],
      lat: xy[1],
    } as Waypoint
  }) as Waypoint[]
}
export function geoPoints(points: Waypoint[]) {
  return {
    type: 'FeatureCollection',
    features: points.map(({ lat, lon, id, name, note }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { id, name, note },
    })),
  }
}
