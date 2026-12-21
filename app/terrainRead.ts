import type { Coord } from './core'
import { terrainURL } from './basemap'
import { demSize, planTerrain, readTerrain, tileId, type DemBuffer, type TerrainGrid } from './terrainGrid'

export type TerrainJob = { points: Coord[]; width: number; fine: boolean }
export type TerrainResult = TerrainGrid & { read: number }
async function tile(url: string, abort: AbortSignal) {
  const res = await fetch(url, {
    signal: AbortSignal.any([abort, AbortSignal.timeout(13000)]),
    credentials: 'omit',
  })
  if (!res.ok) return
  const image = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  try {
    if (image.width !== demSize || image.height !== demSize) return
    const canvas =
      typeof OffscreenCanvas === 'undefined'
        ? document.createElement('canvas')
        : new OffscreenCanvas(demSize, demSize)
    canvas.width = canvas.height = demSize
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx && 'drawImage' in ctx) {
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0, 0, demSize, demSize).data
    }
  } finally {
    image.close()
  }
}
export async function loadTerrain(
  { points, width, fine }: TerrainJob,
  signal: AbortSignal,
  inWorker = false,
): Promise<TerrainResult> {
  const plan = planTerrain(points, width, fine)
  const buffers = new Map<string, DemBuffer>()
  const requests = [...plan.tiles]
  async function next() {
    while (requests.length) {
      signal.throwIfAborted()
      const { x, y } = requests.shift()!
      const url = terrainURL(plan.z, x, y)
      if (!url) continue
      try {
        const data = await tile(url, signal)
        if (data) buffers.set(tileId(x, y), data)
      } catch {
        /* Absent tiles remain unknown over the full intersecting range. */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, requests.length) }, next))
  signal.throwIfAborted()
  const scan = readTerrain(plan, buffers)
  let t = performance.now()
  for (;;) {
    const value = scan.next()
    if (value.done) return { ...value.value, read: Date.now() }
    if (!inWorker && performance.now() - t > 10) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
      t = performance.now()
    }
  }
}
