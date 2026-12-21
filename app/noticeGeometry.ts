import { contains, distance, validPos, RAD, type Coord, type Zone } from './core'
import { corridor } from './geodesy'
import { crossings } from './intersections'

type Path = Coord[]
export type Footprint = { points: Coord[]; polygons: Zone[]; lines: Zone[]; type: string; issue?: string }
const fail = (reason: string): never => {
  throw Error(reason)
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const array = (v: unknown): unknown[] =>
  Array.isArray(v) && v.length ? v : fail('Empty or malformed coordinates.')
const tuple = (v: unknown) => {
  const a = array(v)
  if (a.length < 2 || a.length > 3 || !a.every((x) => typeof x === 'number' && Number.isFinite(x)))
    return fail('Invalid WGS84 coordinate.')
  const [lon, lat] = a as number[]
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return fail('Outside WGS84 bounds.')
  return { lon, lat }
}
const orient = (a: Coord, b: Coord, c: Coord) =>
  (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon)
function contact(a: Coord, b: Coord, c: Coord, d: Coord) {
  if (
    Math.max(a.lon, b.lon) < Math.min(c.lon, d.lon) ||
    Math.min(a.lon, b.lon) > Math.max(c.lon, d.lon) ||
    Math.max(a.lat, b.lat) < Math.min(c.lat, d.lat) ||
    Math.min(a.lat, b.lat) > Math.max(c.lat, d.lat)
  )
    return false
  return orient(a, b, c) * orient(a, b, d) <= 0 && orient(c, d, a) * orient(c, d, b) <= 0
}
function shape(paths: Path[], lineOnly: boolean) {
  const pts = paths.flat()
  const xs = pts.map((p) => p.lon),
    ys = pts.map((p) => p.lat)
  const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  if (b[2] - b[0] >= 180) fail('Antimeridian or global shape. Check origin.')
  const z = {
    paths: paths.map((p) => p.flatMap((q) => [q.lon, q.lat])),
    rings: [],
    lineOnly,
    b,
  } as unknown as Zone
  if (!lineOnly) {
    const shell = { ...z, paths: z.paths!.slice(0, 1) }
    let checks = 0
    for (let j = 0; j < paths.length; j++) {
      const p = paths[j]
      if (j && !contains(shell, p[0])) fail('Hole outside the exterior ring.')
      for (let k = 0; k <= j; k++) {
        const q = paths[k]
        const ring = (k: number) => ({ ...z, paths: [z.paths![k]] })
        if (k && k !== j && (contains(ring(k), p[0]) || contains(ring(j), q[0]))) fail('Overlapping holes.')
        for (let i = 1; i < p.length; i++)
          for (let h = 1; h < (j === k ? i - 1 : q.length); h++) {
            if (j === k && h === 1 && i === p.length - 1) continue
            if (++checks > 1500000) fail('Complex polygon. Verify geometry manually.')
            if (contact(p[i - 1], p[i], q[h - 1], q[h])) fail('Intersecting polygon rings.')
          }
      }
    }
  }
  return z
}
export function readFootprint(geometry: unknown): Footprint {
  const points: Coord[] = [],
    polygons: Zone[] = [],
    lines: Zone[] = []
  const type = object(geometry) && typeof geometry.type === 'string' ? geometry.type : 'Unknown'
  let size = 0
  function read(obj: unknown, depth = 0) {
    if (depth > 4 || !object(obj) || obj.crs != null) return fail('Unsupported geometry or coordinate system.')
    const v = obj.coordinates
    function point(a: unknown) {
      if (++size > 18000) fail('Geometry exceeds the local processing limit.')
      return tuple(a)
    }
    function path(coords: unknown, closed = false) {
      const ps = array(coords).map(point)
      if (ps.length < (closed ? 4 : 2)) return fail('Too few positions.')
      if (ps.some((p, i) => i && p.lon === ps[i - 1].lon && p.lat === ps[i - 1].lat))
        return fail('Coincident vertices.')
      if (closed) {
        const a = ps[0],
          b = ps.at(-1)!
        if (a.lat !== b.lat || a.lon !== b.lon) return fail('Unclosed ring.')
        if (!ps.slice(2).some((p) => Math.abs(orient(ps[0], ps[1], p)) > 1e-14)) return fail('Zero area ring.')
      }
      return ps
    }
    const line = (a: unknown) => lines.push(shape([path(a)], true))
    const poly = (a: unknown) =>
      polygons.push(
        shape(
          array(a).map((p) => path(p, true)),
          false,
        ),
      )
    switch (obj.type) {
      case 'Point':
        points.push(point(v))
        break
      case 'MultiPoint':
        array(v).forEach((a) => points.push(point(a)))
        break
      case 'LineString':
        line(v)
        break
      case 'MultiLineString':
        array(v).forEach(line)
        break
      case 'Polygon':
        poly(v)
        break
      case 'MultiPolygon':
        array(v).forEach(poly)
        break
      case 'GeometryCollection':
        array(obj.geometries).forEach((x) => read(x, depth + 1))
        break
      default:
        fail('Unsupported geometry.')
    }
  }
  try {
    read(geometry)
    return { type, points, polygons, lines }
  } catch (e) {
    return {
      type,
      points: [],
      polygons: [],
      lines: [],
      issue: e instanceof Error ? e.message : 'Shape unavailable.',
    }
  }
}
const memo = new WeakMap<object, Footprint>()
export function footprint(file?: { geometry?: string }) {
  if (!file?.geometry) return
  const previous = memo.get(file)
  if (previous) return previous
  let parsed: unknown
  try {
    parsed = JSON.parse(file.geometry)
  } catch {
    parsed = null
  }
  const shape = readFootprint(parsed)
  memo.set(file, shape)
  return shape
}
export const suppliedPoint = (f: Footprint) =>
  f.type === 'Point' && f.points[0] && validPos(f.points[0]) ? f.points[0] : undefined
// A separate alternate can be far from every leg. Check the airport
// reference itself against GeoJSON edges, including long straight lines
// whose endpoints both lie outside the reference area. Treat polygon
// boundaries as candidates without filling in their holes.
function nearEdge(z: Zone, p: Coord, nm: number) {
  const [w, s, e, n] = z.b
  const scale = Math.cos(p.lat * RAD)
  const margin = nm / 59
  if (p.lat < s - margin || p.lat > n + margin || p.lon < w - margin / scale || p.lon > e + margin / scale)
    return false
  for (const a of z.paths!) {
    for (let i = 2; i < a.length; i += 2) {
      const x = a[i - 2],
        y = a[i - 1]
      const dx = (a[i] - x) * scale,
        dy = a[i + 1] - y
      const u = ((p.lon - x) * scale * dx + (p.lat - y) * dy) / (dx * dx + dy * dy)
      const t = Math.max(0, Math.min(1, u))
      if (distance(p, { lon: x + (a[i] - x) * t, lat: y + dy * t }) <= nm) return true
    }
  }
  return false
}
export function includesPoint(f: Footprint, p: Coord) {
  return (
    f.polygons.some((z) => contains(z, p) || nearEdge(z, p, 1e-6)) ||
    f.points.some((q) => distance(p, q) < 1) ||
    f.lines.some((z) => nearEdge(z, p, 1))
  )
}
const far = { nm: Infinity, leg: 0 }
export function spatialMatch(f: Footprint, pts: Coord[], buffer: number) {
  if (f.issue || pts.length < 2) return { issue: f.issue || 'Route incomplete.' }
  const shapes = [...f.lines, ...f.polygons]
  const size = shapes.reduce((k, z) => k + z.paths!.reduce((count, q) => count + q.length / 2, 0), 0)
  const len = pts.reduce((v, p, i) => v + (i ? distance(pts[i - 1], p) : 0), 0)
  if (size * (len / 2 + pts.length) > 4500000)
    return { issue: 'Complex corridor. Review the retained geometry.' }
  const first = crossings(pts, shapes)[0]
  if (first) return { leg: { leg: first.leg, nm: 0 }, first }
  let nearest = far
  function consider(p: Coord) {
    const leg = corridor(pts, p)
    if (leg.nm < nearest.nm) nearest = leg
  }
  for (const p of f.points) consider(p)
  // A line may run beside a short route with both endpoints far away. Compare
  // both directions. GeoJSON edges interpolate longitude/latitude, so break
  // long edges into short chords for the spherical distance calculation.
  let count = 0
  for (const z of shapes)
    for (const arr of z.paths!) {
      const path: Path = []
      for (let i = 0; i < arr.length; i += 2) {
        const p = { lon: arr[i], lat: arr[i + 1] }
        const prev = path.at(-1)
        if (prev) {
          const n = Math.max(1, Math.ceil(distance(prev, p) / 2))
          if ((count += n) * pts.length > 500000)
            return { issue: 'Long or complex geometry. Verify corridor distance.' }
          for (let j = 1; j < n; j++)
            path.push({
              lat: prev.lat + ((p.lat - prev.lat) * j) / n,
              lon: prev.lon + ((p.lon - prev.lon) * j) / n,
            })
        }
        path.push(p)
      }
      for (const p of path) consider(p)
      pts.forEach((p, i) => {
        const d = corridor(path, p).nm
        if (d < nearest.nm) nearest = { leg: Math.max(1, i), nm: d }
      })
    }
  if (!Number.isFinite(nearest.nm)) return { issue: 'Unable to evaluate geometry.' }
  if (shapes.length && nearest.nm > buffer && nearest.nm < buffer + 0.02)
    return { leg: nearest, issue: 'Close to buffer boundary. Verify geometry.' }
  return { leg: nearest }
}
