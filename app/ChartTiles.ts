import { pages } from './hosting'
import { AtlasTiles } from './AtlasTiles'
import { charts, type Chart } from './core'
import { hasSectionalTile, isOverview, overviewLevel, overviewUrl } from './SectionalOverview'
import type { View } from './basemap'

export function chartUrl(chart: Chart, z: number, x: number, y: number) {
  if (chart === 'aerial')
    return (
      'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/' +
      [z, y, x].join('/')
    )
  if (isOverview(chart, z)) return overviewUrl(z, x, y)
  return (
    'https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/' +
    charts[chart].server +
    '/MapServer/tile/' +
    [z, y, x].join('/')
  )
}
const bound = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const hasChart = (chart: Chart, zoom: number) =>
  chart === 'sectional' || (Boolean(charts[chart].server) && zoom >= charts[chart].min - 0.5)

// Terminal area charts cover individual cities. Show the sectional on the way
// out and return to the selected terminal chart as the pilot zooms back in.
export const chartForScale = (chart: Chart, zoom: number): Chart =>
  chart === 'terminal' && !hasChart(chart, zoom) ? 'sectional' : chart

// Zoom is in CSS pixels. ArcGIS serves fixed 256 px tiles even on Retina
// screens. Sample enough native detail before reducing to the display grid.
export function chartLevel(chart: Chart, v: View, ratio: number) {
  if (isOverview(chart, v.zoom)) return overviewLevel(v.zoom, ratio)
  const ch = charts[chart]
  const wanted = Math.ceil(v.zoom + Math.log2(Math.max(1.65, ratio)) - 0.2)
  const floor = chart === 'sectional' ? 10 : ch.min
  let z = bound(Math.max(wanted, floor), ch.min, ch.max)
  const count = (level: number) => {
    const d = v.scale / 2 ** level
    // A one-pixel pan must never flip the entire viewport to a different level.
    return (Math.ceil(v.width / d) + 1) * (Math.ceil(v.height / d) + 1)
  }
  // Avoid an unbounded queue on large screens or while zooming across states.
  const twoExtraLevels = (Math.ceil(v.width / 64) + 1) * (Math.ceil(v.height / 64) + 1)
  const limit = v.width <= 720 ? 192 : Math.min(384, Math.max(192, twoExtraLevels))
  while (z > ch.min && count(z) > limit) z--
  return z
}
export type TileHealth = 'loading' | 'outside' | 'error' | 'partial' | 'ok'
export function tileResponse(status: number) {
  if (status === 404 || status === 204 || status === 410) return 'outside'
  return status === 200 ? 'image' : 'error'
}
export function tileHealth(count: number, ready: number, blank: number, missing: number): TileHealth {
  if (!count) return 'outside'
  if (ready + blank + missing < count) return 'loading'
  if (!ready) return missing ? 'error' : 'outside'
  return missing || blank ? 'partial' : 'ok'
}
let sample: CanvasRenderingContext2D | null = null
// The FAA service returns transparent PNGs with a successful HTTP status outside TAC coverage.
export function blankChart(img: HTMLImageElement) {
  if (typeof document === 'undefined') return false
  if (!sample) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    sample = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!sample) return false
  try {
    sample.clearRect(0, 0, 16, 16)
    sample.drawImage(img, 0, 0, 16, 16)
    const { data } = sample.getImageData(0, 0, 16, 16)
    for (let i = 3; i < data.length; i += 4) if (data[i]) return false
    return true
  } catch {
    sample = null
    return false
  }
}
type CachedImage = {
  blank?: boolean
  img?: HTMLImageElement
  pending?: HTMLImageElement
  failedAt?: number
  frame: number
}
type Cell = {
  key: string
  x: number
  y: number
  z: number
  left: number
  top: number
  width: number
  height: number
  rank: number
}

// Keep a separate chart cache. A large chart mosaic must not evict itself or the
// terrain used as a fallback. Only requests for the latest viewport are queued.
class TileGrid {
  private images = new Map<string, CachedImage>()
  private queue: Cell[] = []
  private frame = 0
  private busy = 0
  private style: Chart = 'sectional'
  private disposed = false
  private scheduled: ReturnType<typeof setTimeout> | null = null
  private lastView = ''
  private nextRedraw: ReturnType<typeof setTimeout> | null = null
  private update() {
    // Coalesce bursts of tile decodes. Panning and zooming still redraw on
    // the very next animation frame, regardless of this timer.
    if (this.nextRedraw === null)
      this.nextRedraw = setTimeout(
        () => {
          this.nextRedraw = null
          if (!this.disposed) this.refresh()
        },
        this.local ? 8 : 36,
      )
  }
  health: TileHealth = 'ok'
  retry() {
    for (const [k, v] of this.images) if (v.failedAt || v.blank) this.images.delete(k)
    this.lastView = ''
  }
  private refresh: () => void
  loading = false
  constructor(
    refresh: () => void,
    private readonly local: boolean,
  ) {
    this.refresh = refresh
  }
  cancel() {
    if (this.scheduled !== null) clearTimeout(this.scheduled)
    this.scheduled = null
    if (this.nextRedraw !== null) clearTimeout(this.nextRedraw)
    this.nextRedraw = null
    this.queue = []
    this.loading = false
    this.lastView = ''
  }
  destroy() {
    this.disposed = true
    this.cancel()
    this.images.clear()
  }
  private start() {
    if (this.disposed || this.scheduled !== null) return
    while (this.busy < 10 && this.queue.length) {
      const cell = this.queue.shift()!
      let tile = this.images.get(cell.key)
      if (tile?.img || tile?.pending) continue
      if (!tile) {
        tile = { frame: this.frame }
        this.images.set(cell.key, tile)
      }
      const checked = this.style === 'terminal' || this.style === 'aerial'
      const img = new Image()
      if (checked) img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      tile.pending = img
      this.busy++
      let objectUrl = ''
      const done = (success: boolean, empty = false) => {
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        this.busy--
        img.onload = null
        img.onerror = null
        if (this.disposed) return
        tile.pending = undefined
        if (success) {
          tile.blank = empty || (checked && blankChart(img))
          tile.img = img
          tile.failedAt = undefined
        } else tile.failedAt = Date.now()
        if (tile.frame === this.frame && this.lastView) this.update()
        this.start()
      }
      img.onload = () => done(true)
      img.onerror = () => done(false)
      const url = chartUrl(this.style, cell.z, cell.x, cell.y)
      if (!checked) {
        img.src = url
        continue
      }
      // Missing terminal and imagery cells can be outside the footprint. Distinguish a
      // published absence from a transport failure without probing other URLs.
      fetch(url, { signal: AbortSignal.timeout(14000) })
        .then(async (r) => {
          const result = tileResponse(r.status)
          if (result === 'outside') {
            done(true, true)
            return
          }
          if (result === 'error') {
            done(false)
            return
          }
          const blob = await r.blob()
          if (this.disposed) {
            done(false)
            return
          }
          objectUrl = URL.createObjectURL(blob)
          img.src = objectUrl
        })
        .catch(() => done(false))
    }
  }
  private cached(z: number, x: number, y: number) {
    const t = this.images.get([this.style, z, x, y].join('-'))
    return t?.blank ? undefined : t?.img
  }
  private preview(ctx: CanvasRenderingContext2D, cell: Cell) {
    const { z, x, y, left, top, width: w, height: h } = cell
    for (let gap = 1; gap <= 3; gap++) {
      const n = 2 ** gap
      const parent = this.cached(z - gap, Math.floor(x / n), Math.floor(y / n))
      if (!parent) continue
      const k = parent.naturalWidth / n
      ctx.drawImage(parent, (x % n) * k, (y % n) * k, k, k, left, top, w, h)
      return
    }
    // Reuse neighboring detail tiles on zoom-out until the optimal level arrives.
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const child = this.cached(z + 1, x * 2 + dx, y * 2 + dy)
        if (child) ctx.drawImage(child, left + (dx * w) / 2, top + (dy * h) / 2, w / 2, h / 2)
      }
  }
  paint(ctx: CanvasRenderingContext2D, v: View, chart: Chart, z: number) {
    this.frame++
    this.style = chart
    const dpr = Math.max(0.5, ctx.getTransform().a)
    const size = v.scale / 2 ** z
    const snap = (n: number) => Math.round(n * dpr) / dpr
    let n = 0,
      blank = 0,
      missing = 0,
      ready = 0
    const waiting: Cell[] = []
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    const nx = Math.floor((v.x0 + v.width - 0.001) / size),
      ny = Math.floor((v.y0 + v.height - 0.001) / size)
    for (let y = Math.floor(v.y0 / size); y <= ny; y++) {
      for (let x = Math.floor(v.x0 / size); x <= nx; x++) {
        if (this.local && !hasSectionalTile(z, x, y)) continue
        n++
        const key = [chart, z, x, y].join('-')
        const left = snap(x * size - v.x0),
          top = snap(y * size - v.y0)
        const width = snap((x + 1) * size - v.x0) - left,
          height = snap((y + 1) * size - v.y0) - top
        const data = this.images.get(key)
        if (data) data.frame = this.frame
        if (data?.img) {
          if (data.blank) {
            blank++
            continue
          }
          // Adjacent edges share an integer device pixel. Identical native and
          // display dimensions now use a 1:1 copy, without fractional blurring.
          ctx.drawImage(data.img, left, top, width, height)
          ready++
          continue
        }
        const rank = (left + width / 2 - v.width / 2) ** 2 + (top + height / 2 - v.height / 2) ** 2
        const cell = { key, x, y, z, left, top, width, height, rank }
        this.preview(ctx, cell)
        if (data?.failedAt && Date.now() - data.failedAt < 30000) missing++
        else if (!data?.pending) waiting.push(cell)
      }
    }
    ctx.restore()
    this.queue = waiting.sort((a, b) => a.rank - b.rank)
    this.health = tileHealth(n, ready, blank, missing)
    this.loading = this.health === 'loading'
    const current = [chart, z, v.x0, v.y0, v.width, v.height, v.scale].join('/')
    if (this.local) {
      this.lastView = current
      this.start()
    } else if (current !== this.lastView) {
      this.lastView = current
      if (this.scheduled !== null) clearTimeout(this.scheduled)
      this.scheduled = setTimeout(() => {
        this.scheduled = null
        this.start()
      }, 80)
    } else this.start()
    const max = this.local ? Math.max(n + 12, 48) : Math.max(n + 64, 200)
    if (this.images.size > max) {
      const old = [...this.images.entries()]
        .filter(([, t]) => !t.pending && t.frame !== this.frame)
        .sort((a, b) => a[1].frame - b[1].frame)
      for (const [key] of old.slice(0, this.images.size - max)) this.images.delete(key)
    }
    if (!n && this.local) return 'Outside sectional coverage'
    return n === missing ? 'No chart available here' : missing ? 'Partial chart coverage' : ''
  }
}

// Keep the local sheets independent so a slow network request cannot block
// US 48. Retain the mosaic under regional tiles during the handoff to the
// online service. The lens always requests original-resolution detail.
export class ChartTiles {
  private atlas?: AtlasTiles
  private enabled = false
  private disposed = false
  native = false
  private overview: TileGrid
  private detail: TileGrid
  private fallback: TileGrid
  health: TileHealth = 'ok'
  fallbackHealth: TileHealth = 'ok'
  retry() {
    this.atlas?.retry()
    this.overview.retry()
    this.detail.retry()
    this.fallback.retry()
  }
  loading = false
  constructor(refresh: () => void, localPack = false) {
    this.enabled = localPack
    if (localPack) {
      this.atlas = new AtlasTiles(refresh)
      // The portable build can also start without the large optional data pack.
      // Only switch to remote chart services if no local sheets are installed.
      if (!pages) fetch('/api/atlas/status')
        .then(async (r) => r.status === 404 || (r.ok && (await r.json()).count === 0))
        .then((absent) => {
          if (absent && !this.disposed) {
            this.enabled = false
            this.atlas?.destroy()
            this.atlas = undefined
            refresh()
          }
        }).catch(() => {})
    }
    this.overview = new TileGrid(refresh, true)
    this.detail = new TileGrid(refresh, false)
    this.fallback = new TileGrid(refresh, false)
  }
  cancel() {
    this.atlas?.cancel()
    this.native = false
    this.overview.cancel()
    this.fallback.cancel()
    this.health = 'ok'
    this.fallbackHealth = 'ok'
    this.detail.cancel()
    this.loading = false
  }
  destroy() {
    this.disposed = true
    this.atlas?.destroy()
    this.overview.destroy()
    this.fallback.destroy()
    this.detail.destroy()
    this.loading = false
  }
  paint(ctx: CanvasRenderingContext2D, v: View, chart: Chart) {
    const ratio = Math.max(0.5, ctx.getTransform().a)
    const z = chartLevel(chart, v, ratio)
    this.fallbackHealth = 'ok'
    this.native = this.enabled && (chart === 'sectional' || chart === 'terminal')
    if (!this.native || isOverview(chart, v.zoom)) this.atlas?.cancel()
    if (isOverview(chart, v.zoom)) {
      this.detail.cancel()
      this.fallback.cancel()
      const status = this.overview.paint(ctx, v, chart, z)
      this.health = this.overview.health
      this.loading = this.overview.loading
      return status
    }
    const backdrop = chart === 'sectional' && v.zoom <= 9.5
    if (backdrop) {
      this.overview.paint(ctx, v, chart, 7)
      this.fallbackHealth = this.overview.health
    } else this.overview.cancel()
    if (this.native && this.atlas) {
      this.detail.cancel()
      this.fallback.cancel()
      const state = this.atlas.paint(ctx, v, chart === 'terminal', ratio)
      this.health = state.health
      if (chart === 'terminal') this.fallbackHealth = state.outside
      this.loading = state.loading || (backdrop && this.health !== 'ok' && this.overview.loading)
      return ''
    }
    const status = this.detail.paint(ctx, v, chart, z)
    this.health = this.detail.health
    this.loading = this.detail.loading || (backdrop && this.health !== 'ok' && this.overview.loading)
    if (chart === 'terminal' && (this.health === 'error' || this.health === 'outside')) {
      this.fallback.paint(ctx, v, 'sectional', chartLevel('sectional', v, ratio))
      this.fallbackHealth = this.fallback.health
      this.loading = this.fallback.loading
      return ''
    }
    this.fallback.cancel()
    if (chart === 'terminal') return ''
    return status && backdrop ? 'Full-resolution chart incomplete' : status
  }
}
