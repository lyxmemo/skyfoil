import { project, type View, type Pixel } from './basemap'
import { rings, type Zone } from './core'
// Keep all rings, including holes. Label symbols and placed airports are
// resolved first. Only edges currently drawn are passed to this fallback.
export function boundaryHit(zones: Zone[], v: View, p: Pixel, tolerance = 6) {
  let target: Zone | undefined,
    closest = tolerance
  for (const z of zones) {
    const a = project(v, { lon: z.b[0], lat: z.b[3] })
    const b = project(v, { lon: z.b[2], lat: z.b[1] })
    if (p.x < a.x - tolerance || p.y < a.y - tolerance || p.x > b.x + tolerance || p.y > b.y + tolerance)
      continue
    for (const arr of rings(z)) {
      let prev = project(v, { lon: arr[arr.length - 2], lat: arr[arr.length - 1] })
      for (let i = 0; i < arr.length; i += 2) {
        const end = project(v, { lon: arr[i], lat: arr[i + 1] })
        if (i || !z.lineOnly) {
          const dx = end.x - prev.x,
            dy = end.y - prev.y
          const t = Math.max(
            0,
            Math.min(1, ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / (dx * dx + dy * dy || 1)),
          )
          const d = Math.hypot(p.x - prev.x - t * dx, p.y - prev.y - t * dy)
          if (d < closest) {
            closest = d
            target = z
          }
        }
        prev = end
      }
    }
  }
  return target
}
