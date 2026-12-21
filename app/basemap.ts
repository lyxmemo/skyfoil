import { siteUrl } from './hosting'
import { chartState } from './chartState'
import { ChartTiles, hasChart } from './ChartTiles'
export { chartUrl } from './ChartTiles'
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { gunzipSync } from 'fflate'
import { RAD, type Chart, type Coord, type Filters } from './core'

export type Pixel = { x: number; y: number }
export type View = {
  width: number
  height: number
  zoom: number
  scale: number
  x0: number
  y0: number
  center: Coord
  west: number
  east: number
  north: number
  south: number
}
type Label = { x: number; y: number; kind: string; text: string; rank: number; cap: number }
type Tile = {
  img?: HTMLCanvasElement | HTMLImageElement
  labels: Label[]
  bad?: boolean
  done?: boolean
  at: number
  used: number
}
const tileSize = 768
const water = '#a9d5e7'
const land = '#f3f2df'
export const worldX = (lon: number) => (lon + 180) / 360
export const worldY = (lat: number) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2
export const unY = (val: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * val))) / RAD
export function viewAt(w: number, h: number, zoom: number, center: Coord): View {
  const scale = 256 * 2 ** zoom
  const x0 = worldX(center.lon) * scale - w / 2,
    y0 = worldY(center.lat) * scale - h / 2
  return {
    width: w,
    height: h,
    zoom,
    scale,
    x0,
    y0,
    center,
    west: (x0 / scale) * 360 - 180,
    east: ((x0 + w) / scale) * 360 - 180,
    north: unY(y0 / scale),
    south: unY((y0 + h) / scale),
  }
}
export const project = (v: View, p: Coord) => ({
  x: worldX(p.lon) * v.scale - v.x0,
  y: worldY(p.lat) * v.scale - v.y0,
})
export const inverse = (v: View, p: Pixel) => ({
  lat: unY((p.y + v.y0) / v.scale),
  lon: ((p.x + v.x0) / v.scale) * 360 - 180,
})
export const onMap = (v: View, pt: Coord, slop = 0) =>
  pt.lat >= v.south - slop && pt.lat <= v.north + slop && pt.lon >= v.west - slop && pt.lon <= v.east + slop
const bound = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const tileInBundle = (z: number, x: number, y: number) =>
  (z === 9 && x >= 79 && x <= 84 && y >= 196 && y <= 199) || (z === 4 && x >= 1 && x <= 6 && y >= 4 && y <= 7)
let openTiles: Promise<string> | null = null
async function template() {
  if (!openTiles)
    openTiles = fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(8000) })
      .then((r) => r.json() as Promise<{ tiles: string[] }>)
      .then((meta) => {
        if (!meta?.tiles?.[0]?.startsWith('https://tiles.openfreemap.org/planet/'))
          throw Error('Map service unavailable')
        return meta.tiles[0] as string
      })
      .catch((err) => {
        openTiles = null
        throw err
      })
  return openTiles
}
async function vector(z: number, x: number, y: number, local: boolean) {
  const url = local
    ? siteUrl('terrain/') + [z, x, y].join('-') + '.pbf'
    : (await template()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!r.ok) throw Error('Vector data missing')
  const bytes = new Uint8Array(await r.arrayBuffer())
  return new VectorTile(new Pbf(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes))
}
function image(url: string, cors = false) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    if (cors) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(Error('Tile unavailable'))
    img.src = url
  })
}
export function terrainURL(z: number, x: number, y: number, local = tileInBundle(z, x, y)) {
  if (z === 4 && x === 6 && y === 5) return
  return local
    ? siteUrl('terrain/') + [z, x, y].join('-') + '.webp'
    : 'https://tiles.mapterhorn.com/' + z + '/' + x + '/' + y + '.webp'
}
export function dem(z: number, x: number, y: number, local: boolean) {
  const uri = terrainURL(z, x, y, local)
  return uri ? image(uri, true).catch(() => undefined) : Promise.resolve(undefined)
}
function shade(ctx: CanvasRenderingContext2D, img: HTMLImageElement, z: number, y: number) {
  // Terrarium RGB encodes orthometric height. A centered finite difference
  // produces true geographic relief independent of display pixel density.
  const c = document.createElement('canvas'),
    n = img.naturalWidth
  c.width = c.height = n
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  const px = g.getImageData(0, 0, n, n),
    src = px.data,
    heights = new Float32Array(n * n)
  for (let i = 0, j = 0; i < src.length; i += 4, j++)
    heights[j] = src[i] * 256 + src[i + 1] + src[i + 2] / 256 - 32768
  const unit = (40075016 * Math.cos(unY((y + 0.5) / 2 ** z) * RAD)) / (2 ** z * n)
  const exaggeration = z < 7 ? 4.6 : z < 10 ? 2.3 : 1.7
  const k = exaggeration / unit
  const ramps = [
    [0, 244, 243, 227],
    [55, 238, 240, 220],
    [200, 217, 231, 201],
    [480, 200, 222, 189],
    [950, 210, 224, 192],
    [1550, 224, 222, 190],
    [2350, 226, 210, 181],
    [3150, 218, 202, 184],
    [4000, 237, 231, 220],
    [5500, 248, 248, 243],
  ]
  for (let j = 0, index = 0; j < n; j++)
    for (let i = 0; i < n; i++, index++) {
      const h = Math.max(0, heights[index])
      const dx =
        (heights[index + (i < n - 1 ? 1 : 0)] - heights[index - (i ? 1 : 0)]) * (i && i < n - 1 ? 0.5 : 1) * k
      const dy =
        (heights[index + (j < n - 1 ? n : 0)] - heights[index - (j ? n : 0)]) * (j && j < n - 1 ? 0.5 : 1) * k
      const sun = (0.65 * dx + 0.52 * dy + 0.55) / Math.sqrt(1 + dx * dx + dy * dy)
      const value = (sun - 0.55) * (sun < 0.55 ? 68 : 81)
      let level = 1
      while (level < ramps.length - 1 && h > ramps[level][0]) level++
      const a = ramps[level - 1],
        b = ramps[level],
        t = Math.min(1, (h - a[0]) / (b[0] - a[0]))
      const offset = index * 4
      src[offset] = a[1] + (b[1] - a[1]) * t + value
      src[offset + 1] = a[2] + (b[2] - a[2]) * t + value * 0.91
      src[offset + 2] = a[3] + (b[3] - a[3]) * t + value * 0.78
      src[offset + 3] = 255
    }
  g.putImageData(px, 0, 0)
  ctx.drawImage(c, 0, 0, 512, 512)
  c.width = c.height = 1
}
function paths(ctx: CanvasRenderingContext2D, f: VectorTileFeature) {
  const r = 512 / f.extent
  ctx.beginPath()
  for (const line of f.loadGeometry()) {
    for (let i = 0; i < line.length; i++)
      i === 0 ? ctx.moveTo(line[i].x * r, line[i].y * r) : ctx.lineTo(line[i].x * r, line[i].y * r)
    if (f.type === 3) ctx.closePath()
  }
}
function renderVector(
  v: VectorTile,
  relief: HTMLImageElement | undefined,
  z: number,
  y: number,
  roads: boolean,
  street: boolean,
) {
  const c = document.createElement('canvas')
  c.width = c.height = tileSize
  const ctx = c.getContext('2d', { alpha: false })!
  ctx.scale(tileSize / 512, tileSize / 512)
  ctx.fillStyle = street ? '#f4f3ee' : land
  ctx.fillRect(0, 0, 512, 512)
  if (relief) shade(ctx, relief, z, y)
  const labels: Label[] = []
  function each(name: string, cb: (f: VectorTileFeature, k: string) => void) {
    const l = v.layers[name]
    if (!l) return
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i)
      cb(f, String(f.properties.class || ''))
    }
  }
  function area(f: VectorTileFeature, color: string) {
    paths(ctx, f)
    ctx.fillStyle = color
    ctx.fill('evenodd')
  }
  function line(f: VectorTileFeature, color: string, width: number, dash: number[] = []) {
    paths(ctx, f)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.setLineDash(dash)
    ctx.stroke()
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  each('landcover', (f, k) => {
    if (k === 'wood' || k === 'forest') area(f, street ? '#d5e9c9' : 'rgba(97,162,102,.20)')
    else if (k === 'grass') area(f, 'rgba(130,177,116,.12)')
    else if (k === 'ice') area(f, '#f4f8fc')
    else if (k === 'sand') area(f, '#e8d8b16e')
    else if (k === 'wetland') area(f, '#9ccabe75')
  })
  each('park', (f, k) => {
    if (!['marine', 'nature_reserve_marine', 'protected_landscape'].includes(k))
      area(f, street ? '#cae5bf88' : '#69a67328')
  })
  each('landuse', (f, k) => {
    if (['residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'railway'].includes(k))
      area(f, street ? '#e6e5e0b5' : '#dfdcd6ac')
    if (['park', 'grass', 'cemetery', 'stadium', 'pitch'].includes(k)) area(f, '#a9d2a090')
  })
  each('water', (f, k) => {
    area(f, street ? '#b6dcef' : k === 'ocean' || k === 'bay' ? water : '#9dcee3')
    ctx.strokeStyle = '#6cabc578'
    ctx.lineWidth = 0.8
    ctx.setLineDash([])
    ctx.stroke()
  })
  each('waterway', (f, k) => {
    if (k === 'river' || k === 'canal' || z > 10) line(f, '#91c6dd', k === 'river' ? 1.35 : 0.7)
  })
  if (roads) {
    const roads: { f: VectorTileFeature; k: string; w: number }[] = []
    each('transportation', (f, k) => {
      if (f.type !== 2 || (f.properties.brunnel === 'tunnel' && !street)) return
      if (k === 'rail') {
        if (z >= 11) line(f, '#a6a8a98c', 0.7, [3, 2])
        return
      }
      if (k === 'ferry') {
        if (street) line(f, '#65a5c5', 0.9, [4, 4])
        return
      }
      const w =
        k === 'motorway'
          ? 2.5
          : k === 'trunk'
            ? 2.1
            : k === 'primary'
              ? 1.7
              : k === 'secondary'
                ? 1.15
                : k === 'tertiary' && z >= 10
                  ? 0.85
                  : (k === 'minor' || k === 'service') && z >= 11
                    ? 0.65
                    : 0
      if (!w) return
      roads.push({
        f,
        k,
        w: w * (f.properties.ramp ? 0.6 : 1) * bound((z - 3) / 7, 0.37, 1.5) * (street ? 1.4 : 1),
      })
    })
    for (const { f, w } of roads) if (w > 1.25) line(f, '#aaa6999c', w + 0.9)
    for (const { f, k, w } of roads)
      line(f, k === 'motorway' ? (street ? '#ffd486' : '#fffcf6') : k === 'trunk' ? '#fff9e5' : '#ffffffdb', w)
  }
  if (z >= 13 && street) each('building', (f) => area(f, '#d1cdc9'))
  each('aeroway', (f, k) => {
    if (f.type === 3) area(f, k === 'runway' ? '#9aa7b2' : k === 'taxiway' ? '#c0bfb6' : '#d6d8d7b5')
    if (f.type === 2 && ['runway', 'taxiway'].includes(k))
      line(
        f,
        k === 'runway' ? '#7b8995' : '#b2b4b7',
        k === 'runway' ? Math.max(2, 2 ** (z - 10) * 1.4) : Math.max(0.8, 2 ** (z - 10) * 0.5),
      )
  })
  each('boundary', (f) => {
    const lvl = Number(f.properties.admin_level)
    if (f.properties.maritime || lvl > 4 || lvl < 1) return
    if (lvl <= 4)
      line(f, lvl === 2 ? '#6c798c' : '#79848b', lvl === 2 ? 1.65 : 1.15, lvl === 2 ? [10, 3, 2, 3] : [5, 4])
  })
  for (const layer of ['place', 'water_name', 'mountain_peak']) {
    each(layer, (f, k) => {
      if (f.type !== 1) return
      const p = f.properties
      if (layer === 'place' && !['city', 'town', 'village', 'state', 'country', 'suburb'].includes(k)) return
      if (layer === 'mountain_peak' && (z < 9 || Number(p.rank) > 3 || Number(p.ele) < 450)) return
      const txt = String(p['name:en'] || p.name_en || p.name_int || p.name || '')
      if (!txt) return
      const pos = f.loadGeometry()[0]?.[0]
      if (!pos || pos.x < 0 || pos.x > f.extent || pos.y < 0 || pos.y > f.extent) return
      labels.push({
        x: pos.x / f.extent,
        y: pos.y / f.extent,
        text: txt,
        kind: layer === 'water_name' ? 'water' : layer === 'mountain_peak' ? 'peak' : k,
        rank: Number(p.rank || 12),
        cap: Number(p.capital || 0),
      })
    })
  }
  return { img: c, labels }
}

// Track replay only uses packaged tiles, including while zooming or panning.
export async function localRelief(x: number, y: number) {
  if (!tileInBundle(9, x, y)) throw Error('Outside the local relief sample.')
  const [tile, terrain] = await Promise.all([vector(9, x, y, true), dem(9, x, y, true)])
  return renderVector(tile, terrain, 9, y, true, false).img
}

import { imageProducts, sources, type ImageProduct, type ImageTimes } from './imagery'
export function radarUrl(z: number, x: number, y: number, time: number, product: ImageProduct = 'radar') {
  const size = 40075016.68557849,
    step = size / 2 ** z
  const x0 = x * step - size / 2,
    y1 = size / 2 - y * step
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: '1.1.1',
    LAYERS: sources[product].layer,
    STYLES: '',
    SRS: 'EPSG:3857',
    BBOX: [x0, y1 - step, x0 + step, y1].join(','),
    WIDTH: '512',
    HEIGHT: '512',
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    TIME: new Date(time).toISOString(),
  })
  return sources[product].url + '?' + params
}
const layerNames: Record<string, number> = {
  state: 0,
  country: 0,
  city: 1,
  water: 2,
  town: 3,
  village: 5,
  suburb: 6,
  peak: 7,
}
export class Background {
  chartTiles: ChartTiles
  tiles = new Map<string, Tile>()
  canceled = false
  generation = 0
  warning = ''
  dirty: () => void
  constructor(dirty: () => void) {
    this.dirty = dirty
    this.chartTiles = new ChartTiles(dirty, true)
  }
  destroy() {
    this.canceled = true
    this.chartTiles.destroy()
    this.tiles.clear()
  }
  lookup(k: string, make: () => Promise<Partial<Tile>>) {
    const now = Date.now()
    const found = this.tiles.get(k)
    if (found && (!found.bad || now - found.at < 40000)) {
      found.used = this.generation
      return found
    }
    const t: Tile = { labels: [], at: now, used: this.generation }
    this.tiles.set(k, t)
    make()
      .then((res) => {
        if (!this.canceled) Object.assign(t, res)
      })
      .catch(() => {
        t.bad = true
      })
      .finally(() => {
        t.done = true
        if (!this.canceled && t.used >= this.generation - 1) this.dirty()
      })
    return t
  }
  draw(
    ctx: CanvasRenderingContext2D,
    v: View,
    style: Chart,
    f: Filters,
    radar: number,
    frames: ImageTimes = {},
    planView?: import('./planView').PlanView | null,
  ) {
    this.generation++
    this.warning = ''
    const labels: Label[] = []
    const raster = hasChart(style, v.zoom)
    let baseOnly = !raster
    const street = style === 'street'
    const tz = bound(Math.round(v.zoom - 1), 4, 14)
    ctx.fillStyle = water
    ctx.fillRect(0, 0, v.width, v.height)
    const each = (z: number, fn: (x: number, y: number, px: number, py: number, s: number) => void) => {
      const s = v.scale / 2 ** z
      const xmin = bound(Math.floor(v.x0 / s), 0, 2 ** z - 1),
        xmax = bound(Math.floor((v.x0 + v.width) / s), 0, 2 ** z - 1)
      const ymin = bound(Math.floor(v.y0 / s), 0, 2 ** z - 1),
        ymax = bound(Math.floor((v.y0 + v.height) / s), 0, 2 ** z - 1)
      for (let y = ymin; y <= ymax; y++)
        for (let x = xmin; x <= xmax; x++) fn(x, y, x * s - v.x0, y * s - v.y0, s)
    }
    // Reuse a coarser overview during fetching and zoom changes.
    const drawBase = (z: number, main: boolean, download: boolean) => {
      const key = 'v' + Number(f.terrain && !street) + Number(f.roads) + Number(street)
      each(z, (x, y, px, py, s) => {
        const local = tileInBundle(z, x, y)
        if (!main && !local && !this.tiles.has(key + [z, x, y].join('-'))) return
        const name = key + [z, x, y].join('-')
        const t =
          download || local
            ? this.lookup(name, async () => {
                const [vdata, r] = await Promise.all([
                  vector(z, x, y, local),
                  f.terrain && !street ? dem(z, x, y, local) : undefined,
                ])
                if (this.canceled) return {}
                return renderVector(vdata, r, z, y, f.roads, street)
              })
            : this.tiles.get(name)
        if (t?.bad && main && baseOnly) this.warning = 'Some base tiles are unavailable'
        if (!t?.img) return
        t.used = this.generation
        ctx.drawImage(t.img, px - 0.25, py - 0.25, s + 0.5, s + 0.5)
        if (main && f.city && baseOnly)
          for (const l of t.labels) {
            if (
              (l.kind === 'town' && v.zoom < 7) ||
              (l.kind === 'village' && v.zoom < 10) ||
              (l.kind === 'suburb' && v.zoom < 12) ||
              (l.kind === 'country' && v.zoom > 5.8) ||
              (l.kind === 'state' && (v.zoom > 8.5 || v.zoom < 4.1)) ||
              (l.kind === 'city' && v.zoom < 5 && l.rank > 3)
            )
              continue
            labels.push({ ...l, x: px + l.x * s, y: py + l.y * s })
          }
      })
    }
    if (tz !== 4) drawBase(4, false, false)
    if (tz > 5) drawBase(tz - 1, false, false)
    drawBase(tz, true, !raster)
    if (raster) {
      // ChartReader owns source errors. Keep independent weather and base failures visible.
      this.chartTiles.paint(ctx, v, style)
      const state = chartState(style, v.zoom, {
        primary: this.chartTiles.health,
        fallback: this.chartTiles.fallbackHealth,
        native: this.chartTiles.native,
      })
      if (state.shown === 'aero') {
        baseOnly = true
        drawBase(tz, true, true)
      }
    } else this.chartTiles.cancel()
    if (planView) {
      const [west, north, east, south] = planView.world
      ctx.save()
      ctx.globalAlpha = planView.opacity
      ctx.drawImage(
        planView.image,
        west * v.scale - v.x0,
        north * v.scale - v.y0,
        (east - west) * v.scale,
        (south - north) * v.scale,
      )
      ctx.restore()
    }
    for (const product of imageProducts) {
      const time = product === 'radar' ? radar : frames[product]
      if (!f[product] || !time) continue
      const z = bound(Math.round(v.zoom - 1), 3, product === 'lightning' ? 6 : product === 'satellite' ? 8 : 9)
      const source = sources[product]
      ctx.save()
      ctx.globalAlpha = source.opacity
      let missing = false
      each(z, (x, y, px, py, s) => {
        const key = [product, z, x, y, time].join('-')
        const t = this.lookup(key, async () => ({ img: await image(radarUrl(z, x, y, time, product)) }))
        if (t.img) ctx.drawImage(t.img, px, py, s + 0.1, s + 0.1)
        else if (t.bad) missing = true
      })
      if (missing)
        this.warning = [this.warning, source.title + ' tiles unavailable'].filter(Boolean).join(' · ')
      ctx.restore()
    }
    if (this.tiles.size > 104) {
      const list = [...this.tiles.entries()]
        .filter(([, t]) => t.used !== this.generation && t.done)
        .sort((a, b) => a[1].used - b[1].used)
      for (const [k, t] of list.slice(0, this.tiles.size - 90)) {
        if (t.img instanceof HTMLCanvasElement) t.img.width = t.img.height = 1
        this.tiles.delete(k)
      }
    }
    return labels.sort((a, b) => (layerNames[a.kind] || 0) - (layerNames[b.kind] || 0) || a.rank - b.rank)
  }
}
