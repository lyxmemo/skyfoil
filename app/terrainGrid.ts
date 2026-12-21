import { earth, geodesic, RAD, type Coord } from './core'
import { unY, worldX, worldY } from './basemap'
import { sampleRoute, profileTiles, terrariumHeight } from './profile'

export const demSize = 512
export type DemBuffer = Uint8Array | Uint8ClampedArray
export const tileId = (x: number, y: number) => x + '/' + y
type Edge = { x: number; y: number; dx: number; dy: number; from: number; to: number; r: number }
export type Tile = { x: number; y: number }
export type Peak = { ft: number; nm: number; point: Coord; offsetNM?: number }
export type ProfileSlice = { from: number; to: number; missing: boolean; peak?: Peak }
export type TerrainGrid = {
  z: number
  width: number
  cells: number
  valid: number
  tiles: number
  missingTiles: string[]
  samples: (Peak | undefined)[]
  slices: ProfileSlice[]
  length: number
  limited: boolean
}
export type TerrainPlan = ReturnType<typeof planTerrain>
const clamp = (n: number) => Math.max(0, Math.min(1, n))
// Clip the chord to each closed raster cell. The margin accounts for the
// spherical geodesic between endpoints, including exact grid-edge contacts.
// Within the US extent a 1 NM chord at z11 deviates by <0.01 pixel. At lower
// zoom levels scale the step by the square root of pixel size.
const margin = 0.025
function touches(
  a: number,
  b: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  size: number,
  pad: number,
) {
  let lo = 0,
    hi = 1
  if (!dx) {
    if (a < x - pad || a > x + size + pad) return false
  } else {
    const p = (x - pad - a) / dx,
      q = (x + size + pad - a) / dx
    lo = Math.max(lo, Math.min(p, q))
    hi = Math.min(hi, Math.max(p, q))
    if (lo > hi) return false
  }
  if (!dy) return b >= y - pad && b <= y + size + pad
  const p = (y - pad - b) / dy,
    q = (y + size + pad - b) / dy
  return Math.max(lo, Math.min(p, q)) <= Math.min(hi, Math.max(p, q))
}
const range = (e: Edge, size: number) => {
  const r = e.r + margin
  return [
    Math.floor((Math.min(e.x, e.x + e.dx) - r) / size),
    Math.floor((Math.min(e.y, e.y + e.dy) - r) / size),
    Math.floor((Math.max(e.x, e.x + e.dx) + r) / size),
    Math.floor((Math.max(e.y, e.y + e.dy) + r) / size),
  ]
}
function prepare(pts: Coord[], base: ReturnType<typeof sampleRoute>, z: number, width: number) {
  const scale = demSize * 2 ** z,
    tiles = new Map<string, Tile>(),
    edges: Edge[] = []
  const maxStep = 2 ** ((11 - z) / 2)
  // Small local routes get a slice roughly one cell long. The corridor uses
  // longer display bins but checks every cell in each bin before reduction.
  const step = Math.min(maxStep, Math.max(base.len / (width ? 384 : 8192), (2 * Math.PI * earth * 0.6) / scale))
  const xy = (p: Coord) => ({ x: worldX(p.lon) * scale, y: worldY(p.lat) * scale })
  for (let i = 1; i < pts.length; i++) {
    const len = base.nm[i] - base.nm[i - 1],
      count = Math.ceil(len / step)
    let prev = pts[i - 1],
      p = xy(prev)
    for (let j = 1; j <= count; j++) {
      const next = geodesic(pts[i - 1], pts[i], j / count),
        q = xy(next)
      // Use the largest possible Mercator scale across this corridor.
      const lat = Math.max(Math.abs(prev.lat), Math.abs(next.lat)) * RAD + (width + len / count) / earth
      const r = (width * scale) / (2 * Math.PI * earth * Math.cos(lat))
      const e: Edge = {
        x: p.x,
        y: p.y,
        dx: q.x - p.x,
        dy: q.y - p.y,
        r,
        from: base.nm[i - 1] + ((j - 1) * len) / count,
        to: base.nm[i - 1] + (j * len) / count,
      }
      edges.push(e)
      const [x0, y0, x1, y1] = range(e, demSize)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          if (touches(e.x, e.y, x * demSize, y * demSize, e.dx, e.dy, demSize, r + margin))
            tiles.set(tileId(x, y), { x, y })
        }
      if (tiles.size > 42) return
      p = q
      prev = next
    }
  }
  return { z, tiles: [...tiles.values()], edges }
}
export function planTerrain(pts: Coord[], width = 0, fine = false) {
  if (!Number.isFinite(width) || width < 0 || width > 5) throw Error('Invalid terrain corridor')
  const base = sampleRoute(pts),
    initial = fine ? 11 : profileTiles(base.points).z
  for (let z = initial; z >= 3; z--) {
    const plan = prepare(pts, base, z, width)
    if (plan) return { ...plan, width, samples: base.points, length: base.len, limited: z !== initial }
  }
  throw Error('Route exceeds the local terrain budget.')
}
export function readHeight(data: DemBuffer | undefined, x: number, y: number) {
  if (!data || data.length !== demSize * demSize * 4) return
  const i = ((y % demSize) * demSize + (x % demSize)) * 4
  if (data[i + 3] !== 255) return
  const h = terrariumHeight(data[i], data[i + 1], data[i + 2])
  if (h >= -500 && h < 9000) return Math.round(h / 0.3048)
}
export function readTerrain(plan: TerrainPlan, tiles: Map<string, DemBuffer>) {
  const { z, width, length, limited } = plan
  const scale = demSize * 2 ** z
  const missingTiles = plan.tiles
    .map((t) => tileId(t.x, t.y))
    .filter((k) => tiles.get(k)?.length !== demSize * demSize * 4)
  const lookup = (x: number, y: number) => tiles.get(tileId(Math.floor(x / demSize), Math.floor(y / demSize)))
  const samples = plan.samples.map((point, i) => {
    const x = Math.floor(worldX(point.lon) * scale),
      y = Math.floor(worldY(point.lat) * scale)
    const ft = readHeight(lookup(x, y), x, y)
    return ft == null ? undefined : { ft, point, nm: (length * i) / (plan.samples.length - 1) }
  })
  const result: TerrainGrid = {
    z,
    width,
    tiles: plan.tiles.length,
    missingTiles,
    length,
    limited,
    cells: 0,
    valid: 0,
    samples,
    slices: [],
  }
  const seen = new Map<number, Uint8Array>()
  // The worker consumes the complete iterator. The main-thread fallback
  // advances in batches and can abort between them on a route change.
  function* walk() {
    for (const e of plan.edges) {
      const [x0, y0, x1, y1] = range(e, 1),
        squared = e.dx * e.dx + e.dy * e.dy
      let high = -Infinity,
        at = 0,
        bx = 0,
        by = 0,
        missing = false,
        offset = Infinity
      const slice: ProfileSlice = { from: e.from, to: e.to, missing: true }
      const reach = (e.r + Math.SQRT1_2 + margin) ** 2
      for (let y = y0; y <= y1; y++) {
        const v = y + 0.5 - e.y
        let last = -1,
          data: DemBuffer | undefined,
          used: Uint8Array | undefined
        for (let x = x0; x <= x1; x++) {
          const u = x + 0.5 - e.x,
            t = squared ? clamp((u * e.dx + v * e.dy) / squared) : 0
          if (width > 0) {
            // Include the half-diagonal: every touched cell is covered.
            if ((u - t * e.dx) ** 2 + (v - t * e.dy) ** 2 > reach) continue
          }
          if (!touches(e.x, e.y, x, y, e.dx, e.dy, 1, e.r + margin)) continue
          const key = Math.floor(y / demSize) * 2 ** z + Math.floor(x / demSize)
          if (last !== key) {
            last = key
            data = lookup(x, y)
            used = seen.get(key)
            if (!used) seen.set(key, (used = new Uint8Array(demSize ** 2)))
          }
          const index = (y % demSize) * demSize + (x % demSize)
          const ft = readHeight(data, x, y)
          if (used && !used[index]) {
            used[index] = 1
            result.cells++
            if (ft != null) result.valid++
          }
          if (ft == null) {
            missing = true
            continue
          }
          if (ft >= high) {
            const diff = (u - t * e.dx) ** 2 + (v - t * e.dy) ** 2
            if (ft > high || diff < offset) {
              high = ft
              at = t
              bx = x
              by = y
              offset = diff
            }
          }
        }
      }
      if (Number.isFinite(high)) {
        const lat = unY((by + 0.5) / scale)
        slice.peak = {
          ft: high,
          nm: e.from + (e.to - e.from) * at,
          point: { lat, lon: ((bx + 0.5) * 360) / scale - 180 },
          offsetNM: (Math.sqrt(offset) * 2 * Math.PI * earth * Math.cos(lat * RAD)) / scale,
        }
        slice.missing = missing
      }
      result.slices.push(slice)
      yield slice
    }
    return result
  }
  return walk()
}
export function traverseTerrain(plan: TerrainPlan, tiles: Map<string, DemBuffer>) {
  const scan = readTerrain(plan, tiles)
  let step = scan.next()
  while (!step.done) step = scan.next()
  return step.value
}
export type Interval = { from: number; to: number }
export function regions(slices: ProfileSlice[], test: (s: ProfileSlice) => boolean) {
  const spans: Interval[] = []
  for (const slice of slices) {
    if (!test(slice)) continue
    const last = spans.at(-1)
    if (last && Math.abs(last.to - slice.from) < 1e-7) last.to = slice.to
    else spans.push({ from: slice.from, to: slice.to })
  }
  return spans
}
export function surfaceFacts(data: TerrainGrid, alt: number) {
  let highest: Peak | undefined, legacy: Peak | undefined
  const matches = (p?: Peak) => !!p && p.ft >= alt
  for (const p of data.samples) if (p && (!legacy || p.ft > legacy.ft)) legacy = p
  for (const { peak: p } of data.slices)
    if (
      p &&
      (!highest ||
        p.ft > highest.ft ||
        (p.ft === highest.ft && (p.offsetNM ?? Infinity) < (highest.offsetNM ?? Infinity)))
    )
      highest = p
  return {
    highest,
    legacy,
    firstSample: data.samples.find(matches),
    first: data.slices.find((s) => matches(s.peak))?.peak,
    gaps: regions(data.slices, (s) => s.missing),
    affected: regions(data.slices, (s) => matches(s.peak)),
  }
}

// One maximum per covered display column. A missing part of a column
// invalidates that column instead of bridging a short gap with a line.
export function columnPeaks(slices: ProfileSlice[], length: number, width: number) {
  const columns = Array<number | undefined>(width)
  if (!(length > 0) || !width) return columns
  const missing = new Uint8Array(width)
  for (const { from, to, peak, missing: gap } of slices) {
    const left = Math.max(0, Math.floor((width * from) / length))
    const right = Math.min(width, Math.max(left + 1, Math.ceil((width * to) / length)))
    for (let i = left; i < right; i++) {
      if (gap || !peak) {
        missing[i] = 1
        columns[i] = undefined
      } else if (!missing[i]) columns[i] = Math.max(columns[i] ?? -Infinity, peak.ft)
    }
  }
  return columns
}
