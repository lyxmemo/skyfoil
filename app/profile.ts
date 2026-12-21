import { distance, geodesic, type Coord } from './core'
import { worldX, worldY, dem, tileInBundle } from './basemap'

export function sampleRoute(pts: Coord[], intervals = 256) {
  const nm = pts.reduce<number[]>((p, c, i) => {
    p.push(i ? p[i - 1] + distance(pts[i - 1], c) : 0)
    return p
  }, [])
  const len = nm.at(-1) || 0
  if (pts.length < 2 || !len || !intervals) return { nm, len, points: [] as Coord[] }
  let leg = 1
  const points = Array.from({ length: intervals + 1 }, (_, i) => {
    const d = (i / intervals) * len
    while (leg < pts.length - 1 && d > nm[leg]) leg++
    const t = (d - nm[leg - 1]) / (nm[leg] - nm[leg - 1] || 1)
    return geodesic(pts[leg - 1], pts[leg], Math.max(0, Math.min(1, t)))
  })
  return { nm, len, points }
}

type TileRead = { x: number; y: number; samples: { i: number; u: number; v: number }[] }
export function profileTiles(points: Coord[]) {
  // Local flights get higher resolution. Bound requests for long/complex routes.
  for (let z = 11; z >= 3; z--) {
    const group = new Map<string, TileRead>()
    for (let i = 0; i < points.length; i++) {
      const pt = points[i],
        tx = worldX(pt.lon) * 2 ** z,
        ty = worldY(pt.lat) * 2 ** z
      const x = Math.floor(tx),
        y = Math.floor(ty)
      const key = x + '-' + y
      let tile = group.get(key)
      if (!tile) {
        tile = { x, y, samples: [] }
        group.set(key, tile)
      }
      tile.samples.push({ i, u: tx - x, v: ty - y })
      if (group.size > 11) break
    }
    if (group.size <= 11) return { z, tiles: [...group.values()] }
  }
  return { z: 3, tiles: [] as TileRead[] }
}
export const terrariumHeight = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768
export async function terrainSamples(points: Coord[], signal: AbortSignal) {
  const { z, tiles } = profileTiles(points)
  const pixelsPerTile = Array<number | null>(points.length).fill(null)
  const data = Array<number | null>(points.length).fill(null)
  // Each state is local to this request. Never fill a missing tile with sea level.
  async function read(t: TileRead) {
    const { x, y } = t
    const img = await dem(z, x, y, tileInBundle(z, x, y))
    if (!img || signal.aborted) return
    const canvas = document.createElement('canvas')
    const n = (canvas.width = canvas.height = img.naturalWidth)
    const g = canvas.getContext('2d', { willReadFrequently: true })
    if (!g) return
    try {
      g.drawImage(img, 0, 0)
      const pixels = g.getImageData(0, 0, n, n).data
      for (const { i, u, v } of t.samples) {
        const j = (Math.floor(u * n) + Math.floor(v * n) * n) * 4
        const h = terrariumHeight(pixels[j], pixels[j + 1], pixels[j + 2])
        if (pixels[j + 3] && h >= -500 && h < 9000) {
          data[i] = Math.round(h / 0.3048)
          pixelsPerTile[i] = n
        }
      }
    } finally {
      canvas.width = canvas.height = 1
    }
  }
  await Promise.allSettled(tiles.map(read))
  return { heights: data, pixelsPerTile, z, tiles: tiles.length, read: Date.now() }
}
export async function elevation(points: Coord[], signal: AbortSignal) {
  return (await terrainSamples(points, signal)).heights
}
export const pixelSpacingM = (lat: number, z: number, width: number | null) =>
  width ? (40075016.68557849 * Math.cos((lat * Math.PI) / 180)) / (2 ** z * width) : undefined
export function terrainStats(h: (number | null)[]) {
  let hi: number | undefined,
    at: number | undefined,
    gaps = 0,
    missing = 0
  h.forEach((v, i) => {
    if (v == null) {
      missing++
      if (!i || h[i - 1] != null) gaps++
      return
    }
    if (hi == null || v > hi) {
      hi = v
      at = i
    }
  })
  return { hi, at, gaps, missing }
}
