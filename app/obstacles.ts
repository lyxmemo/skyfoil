import { RAD, bearing, geodesic, distance, earth, validPos, type Coord } from './earth.js'
export const obstacleSource = 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/'
export const obstacleSpec =
  'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/DailyDOF/media/DDOF_README_05-21-2026.pdf'
export type Obstacle = {
  id: string
  kind: string
  ft: number
  agl: number
  verified: boolean
  accuracy: string
  horizontal?: number
  vertical?: number
  point: Coord
  nm: number
  offset: number
  leg: number
  edge: boolean
  raw: string
}
export type ObstacleSet = {
  modified?: number
  read: number
  records: number
  ignored: number
  matches: number
  unverified: number
  uncertain: number
  items: Obstacle[]
}
export function dofState(s: ObstacleSet, now: number, badClock = false) {
  if (badClock || now < s.read - 60000 || (s.modified && s.modified > now + 60000)) return 'Check clock'
  if (!s.modified) return 'File date unknown'
  if (now - s.modified > 36 * 3600000) return 'Older than 36 h'
  return 'Within 36 h of file update'
}
// DDOF README, horizontal codes in ft except 7–8 (NM), vertical in ft.
// Report code 9 / I as unknown. An unverified location cannot establish
// a bounded area even when an accuracy code is present in the file.
const ftPerNM = 1852 / 0.3048
const lateral = [0, 20, 50, 100, 250, 500, 1000, 0.5 * ftPerNM, ftPerNM]
const vertical = [3, 10, 20, 50, 125, 250, 500, 1000]
export function tolerance(code: string, verified: boolean) {
  if (!verified || !/^[1-9][A-I]$/.test(code)) return {}
  const h = lateral[+code[0]]
  return { horizontal: h ? h / ftPerNM : undefined, vertical: vertical[code.charCodeAt(1) - 65] }
}
export const dofHeader =
  'OAS,VERIFIED STATUS,COUNTRY,STATE,CITY,LATDEC,LONDEC,DMSLAT,DMSLON,TYPE,QUANTITY,AGL,AMSL,LIGHTING,ACCURACY,MARKING,FAA STUDY,ACTION,JDATE'
export function readObstacleScope(body: { points: Coord[]; width: number }) {
  const { points, width } = body
  if (
    !Number.isFinite(width) ||
    width < 0 ||
    width > 5 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > 75 ||
    points.some((p, i) => !validPos(p) || (i && distance(points[i - 1], p) < 0.01))
  )
    throw Error('Invalid obstacle study area')
  return { points, width }
}
export type ObstacleScope = ReturnType<typeof readObstacleScope>
export function obstacleScan(input: ObstacleScope) {
  const { points, width } = readObstacleScope(input)
  const cell = (lat: number, lon: number) => Math.floor(lat) * 360 + Math.floor(lon)
  // Each 10 NM subarc and its possible position tolerance fits well inside a
  // 1 degree expansion in the 48-state domain. Classify on the great circle.
  const region = new Map<number, Set<number>>()
  const cells: Coord[] = []
  let start = 0
  const legs = points.slice(1).map((b, leg) => {
    const a = points[leg],
      len = distance(a, b),
      steps = Math.ceil(len / 10)
    for (let k = 0; k <= steps; k++) {
      const p = geodesic(a, b, k / steps)
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          const key = cell(p.lat + y, p.lon + x)
          if (!region.has(key)) {
            region.set(key, new Set())
            cells.push({ lat: Math.floor(p.lat + y), lon: Math.floor(p.lon + x) })
          }
          region.get(key)!.add(leg)
        }
    }
    const l = { a, b, start, len, bearing: bearing(a, b) }
    start += len
    return l
  })
  let header = false,
    records = 0,
    ignored = 0,
    matches = 0,
    unverified = 0,
    uncertain = 0
  const items: Obstacle[] = []
  const byHeight = (a: Obstacle, b: Obstacle) => b.ft - a.ft || a.nm - b.nm
  function line(raw: string) {
    if (!raw.trim()) return
    if (!header) {
      if (raw.replace(/^\uFEFF/, '').trim() !== dofHeader) throw Error('Unrecognized DDOF heading')
      header = true
      return
    }
    records++
    const f = raw.split(',')
    if (
      f.length !== 19 ||
      !f[0] ||
      !['O', 'U'].includes(f[1]) ||
      !['A', 'C'].includes(f[17]) ||
      !f[5]?.trim() ||
      !f[6]?.trim() ||
      !/^-?\d+$/.test(f[12]) ||
      !/^\d+$/.test(f[11])
    ) {
      ignored++
      return
    }
    const point = { lat: +f[5], lon: +f[6] }
    if (
      !Number.isFinite(point.lat) ||
      !Number.isFinite(point.lon) ||
      Math.abs(point.lat) > 90 ||
      Math.abs(point.lon) > 180
    ) {
      ignored++
      return
    }
    check({
      id: f[0].trim(),
      kind: f[9].trim(),
      ft: +f[12],
      agl: +f[11],
      verified: f[1] === 'O',
      accuracy: f[14].trim(),
      point,
      raw,
    })
  }
  type Row = Pick<Obstacle, 'id' | 'kind' | 'ft' | 'agl' | 'verified' | 'accuracy' | 'point' | 'raw'>
  // The static index has validated, normalized fields, not a daily CSV.
  // Keep both data paths on the same spherical corridor and tolerance test.
  function record(row: Row) {
    header = true
    records++
    if (
      !row.id ||
      !validPos(row.point) ||
      !Number.isInteger(row.ft) ||
      !Number.isInteger(row.agl) ||
      row.agl < 0
    ) {
      ignored++
      return
    }
    check(row)
  }
  function check(row: Row) {
    const { point, verified, accuracy } = row
    const indices = region.get(cell(point.lat, point.lon))
    if (!indices) return
    const error = tolerance(accuracy, verified)
    for (const leg of indices) {
      const l = legs[leg],
        arc = distance(l.a, point) / earth,
        delta = RAD * (bearing(l.a, point) - l.bearing)
      const along = earth * Math.atan2(Math.sin(arc) * Math.cos(delta), Math.cos(arc))
      const offset =
        along < 0
          ? arc * earth
          : along > l.len
            ? distance(l.b, point)
            : earth * Math.abs(Math.asin(Math.sin(arc) * Math.sin(delta)))
      if (offset > width + (error.horizontal ?? 0) + 1e-7) continue
      const nm = l.start + Math.max(0, Math.min(l.len, along))
      const item: Obstacle = {
        ...row,
        ...error,
        offset,
        nm,
        leg,
        edge: offset > width + 1e-7,
      }
      matches++
      if (!verified) unverified++
      if (error.horizontal == null || error.vertical == null) uncertain++
      items.push(item)
      if (items.length > 2000) {
        items.sort(byHeight)
        items.length = 1000
      }
    }
  }
  function finish() {
    if (!header || records === 0 || ignored === records) throw Error('Empty or unusable DDOF')
    return { records, ignored, matches, unverified, uncertain, items: items.sort(byHeight).slice(0, 1000) }
  }
  return { line, record, cells, finish }
}
