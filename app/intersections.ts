import { contains, distance, geodesic, rings, type Coord, type Zone } from './core'

export type Crossing = {
  z: Zone
  p: Coord
  nm: number
  exit: number
  leg: number
  lastLeg: number
  touch: boolean
}
const eps = 1e-9
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const cross = (x: number, y: number, u: number, v: number) => x * v - y * u
// Segment/segment intersection in chart coordinates. Include vertex contacts
// and both endpoints of collinear overlaps. A hole has the same boundary rules.
function cuts(
  a: Coord,
  b: Coord,
  paths: number[][],
  closed: boolean,
  emit: (start: number, end: number) => void,
) {
  const dx = b.lon - a.lon,
    dy = b.lat - a.lat,
    len2 = dx * dx + dy * dy
  if (!len2) return
  const lx = Math.min(a.lon, b.lon) - eps,
    hx = Math.max(a.lon, b.lon) + eps,
    ly = Math.min(a.lat, b.lat) - eps,
    hy = Math.max(a.lat, b.lat) + eps
  for (const path of paths) {
    for (let i = closed ? 0 : 2, j = closed ? path.length - 2 : 0; i < path.length; j = i, i += 2) {
      if (
        (path[i] < lx && path[j] < lx) ||
        (path[i] > hx && path[j] > hx) ||
        (path[i + 1] < ly && path[j + 1] < ly) ||
        (path[i + 1] > hy && path[j + 1] > hy)
      )
        continue
      const x = path[j] - a.lon,
        y = path[j + 1] - a.lat,
        ux = path[i] - path[j],
        uy = path[i + 1] - path[j + 1]
      const den = cross(dx, dy, ux, uy)
      if (Math.abs(den) < 1e-14) {
        if (Math.abs(cross(x, y, dx, dy)) > 1e-13) continue
        const s = (x * dx + y * dy) / len2,
          t = s + (ux * dx + uy * dy) / len2
        const lo = Math.max(0, Math.min(s, t)),
          hi = Math.min(1, Math.max(s, t))
        if (lo <= hi + eps) emit(clamp(lo), clamp(hi))
      } else {
        const t = cross(x, y, ux, uy) / den,
          u = cross(x, y, dx, dy) / den
        if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) emit(clamp(t), clamp(t))
      }
    }
  }
}
function overlap(b: number[], x: number, y: number, X: number, Y: number) {
  return b[0] <= X + eps && b[1] <= Y + eps && b[2] >= x - eps && b[3] >= y - eps
}
// Approximate the geodesic with short chords. Intersect *every* edge with
// those chords, then classify intervals between crossings by even-odd fill.
export function crossings(pts: Coord[], zones: Zone[]): Crossing[] {
  const byZone = new Map<Zone, Crossing[]>()
  let offset = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      len = distance(a, b)
    if (!Number.isFinite(len) || len < 1e-8) continue
    const n = Math.max(1, Math.ceil(len / 2))
    const path = Array.from({ length: n + 1 }, (_, j) => geodesic(a, b, j / n))
    const x = Math.min(a.lon, b.lon),
      X = Math.max(a.lon, b.lon),
      y = Math.min(...path.map((p) => p.lat)),
      Y = Math.max(...path.map((p) => p.lat))
    function at(t: number) {
      const j = Math.min(n - 1, Math.floor(t * n)),
        u = t * n - j,
        p = path[j],
        q = path[j + 1]
      return { lat: p.lat + (q.lat - p.lat) * u, lon: p.lon + (q.lon - p.lon) * u }
    }
    for (const z of zones) {
      if (!overlap(z.b, x, y, X, Y)) continue
      const hits: [number, number][] = []
      const rs = rings(z)
      for (let j = 0; j < n; j++) {
        const p = path[j],
          q = path[j + 1]
        if (
          !overlap(
            z.b,
            Math.min(p.lon, q.lon),
            Math.min(p.lat, q.lat),
            Math.max(p.lon, q.lon),
            Math.max(p.lat, q.lat),
          )
        )
          continue
        cuts(p, q, rs, !z.lineOnly, (s, t) => hits.push([(j + s) / n, (j + t) / n]))
      }
      if (!z.lineOnly) {
        const ordered = [0, ...hits.flat(), 1].sort((u, v) => u - v)
        for (let k = 1; k < ordered.length; k++) {
          const lo = ordered[k - 1],
            hi = ordered[k]
          if (hi - lo > eps && contains(z, at((lo + hi) / 2))) hits.push([lo, hi])
        }
      }
      if (!hits.length) continue
      const list = byZone.get(z) || []
      for (const [lo, hi] of hits.sort(([u], [v]) => u - v)) {
        const start = offset + lo * len,
          end = offset + hi * len,
          last = list.at(-1)
        if (last && start <= last.exit + 1e-6) {
          last.exit = Math.max(end, last.exit)
          last.lastLeg = i
          last.touch = last.exit - last.nm < 1e-6
        } else {
          list.push({ z, nm: start, exit: end, p: at(lo), leg: i, lastLeg: i, touch: end - start < 1e-6 })
        }
      }
      byZone.set(z, list)
    }
    offset += len
  }
  return [...byZone.values()].flat().sort((a, b) => a.nm - b.nm || a.exit - b.exit)
}
export const zoneKey = (z: Zone) =>
  [z.type, z.k, z.id, z.n, z.s, z.forecast, z.from, z.to, z.lo, z.lx, z.hi, z.hx, z.ex, ...z.b].join('|')
export function sameZone(z: Zone, other?: Zone | null) {
  return (
    !!other &&
    (z === other ||
      (z.type === other.type &&
        z.id === other.id &&
        z.n === other.n &&
        z.s === other.s &&
        zoneKey(z) === zoneKey(other)))
  )
}
