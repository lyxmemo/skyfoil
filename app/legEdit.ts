import { bearing, distance, earth, geodesic, RAD, type Coord, type Waypoint } from './core'
import { project, type Pixel, type View } from './basemap'
export type Drop = { at: number; point: Coord; replace?: boolean; dragged?: boolean }
export function canRelocate(p: Waypoint) {
  return p.kind === 'point' && !p.visual && !p.sourceCycle
}
export function legAt(v: View, pts: Coord[], cursor: Pixel, tolerance = 11, skipEndpoints = true) {
  let best = tolerance,
    index = -1
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      n = Math.max(1, Math.ceil(distance(a, b) / 15))
    let p = project(v, a)
    if (
      skipEndpoints &&
      Math.min(
        Math.hypot(cursor.x - p.x, cursor.y - p.y),
        Math.hypot(cursor.x - project(v, b).x, cursor.y - project(v, b).y),
      ) < 16
    )
      continue
    for (let j = 1; j <= n; j++) {
      const q = project(v, geodesic(a, b, j / n))
      const dx = q.x - p.x,
        dy = q.y - p.y
      const t = Math.max(
        0,
        Math.min(1, ((cursor.x - p.x) * dx + (cursor.y - p.y) * dy) / (dx * dx + dy * dy || 1)),
      )
      const d = Math.hypot(cursor.x - p.x - t * dx, cursor.y - p.y - t * dy)
      if (d < best) {
        best = d
        index = i
      }
      p = q
    }
  }
  return index
}

// Use the nearest displayed segment to disambiguate crossings. Clamp the
// spherical along-track distance to that leg, including waypoints.
export function profileDistance(v: View, pts: Coord[], p: Coord, tolerance = 10) {
  const leg = legAt(v, pts, project(v, p), tolerance, false)
  if (leg < 1) return
  let base = 0
  for (let i = 1; i < leg; i++) base += distance(pts[i - 1], pts[i])
  const a = pts[leg - 1],
    b = pts[leg],
    arc = distance(a, p) / earth
  const delta = (bearing(a, p) - bearing(a, b)) * RAD
  const along = earth * Math.atan2(Math.sin(arc) * Math.cos(delta), Math.cos(arc))
  return base + Math.min(distance(a, b), Math.max(0, along))
}

export function routeHit(v: View, pts: Waypoint[], cursor: Pixel, touch = false) {
  const radius = touch ? 22 : 15
  const locations = pts
    .map((p, i) => {
      const xy = project(v, p)
      return { i, d: Math.hypot(cursor.x - xy.x, cursor.y - xy.y) }
    })
    .sort((a, b) => a.d - b.d)
  const closest = locations[0]
  if (closest && closest.d <= radius) {
    // Don't let a nearby endpoint turn a move or a pan into a new leg.
    if (!canRelocate(pts[closest.i]) || locations[1]?.d - closest.d < 3) return
    return { at: closest.i, replace: true }
  }
  const at = legAt(v, pts, cursor, touch ? 16 : 10)
  if (at > 0) return { at, replace: false }
}
