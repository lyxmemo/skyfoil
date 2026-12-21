import { bearing, distance, earth, RAD, type Coord } from './core'
export function corridor(pts: Coord[], p: Coord) {
  let best = { nm: Infinity, leg: 0 }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      angular = distance(a, p) / earth,
      arc = distance(a, b) / earth
    const delta = RAD * (bearing(a, p) - bearing(a, b))
    const along = Math.atan2(Math.sin(angular) * Math.cos(delta), Math.cos(angular))
    const value =
      along < 0
        ? angular * earth
        : along > arc
          ? distance(p, b)
          : earth * Math.abs(Math.asin(Math.sin(angular) * Math.sin(delta)))
    if (value < best.nm) best = { nm: value, leg: i }
  }
  return best
}

export function routeProximity(pts: Coord[], p: Coord, at?: number) {
  if (pts.length < 2) return ''
  const locked = at != null && at > 0 && at < pts.length
  const nearest = corridor(locked ? pts.slice(at - 1, at + 1) : pts, p)
  return nearest.nm.toFixed(1) + ' NM from leg ' + (locked ? at : nearest.leg)
}
