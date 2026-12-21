import {pages,siteUrl,staticChartVersion} from './hosting'
import sheets from './atlas-index.json'
import type { Coord } from './earth'
import { sectional } from './SectionalOverview'
import type { View, Pixel } from './basemap'

export const atlasEdition = sectional.effective === '2026-10-29' ? '2612' : '2613'
type Rect = number[]
export type Inset = { name: string; frame: Rect; grid: number[]; notch?: number[] }
export type Sheet = {
  id: string
  size: number[]
  crs: number[]
  tfw: number[]
  sources: Record<string, { url: string; sha: string }>
  coverage?: number[][][]
  frame?: Rect
  insets?: Inset[]
  mask?: Rect[]
}
export type ChartPanel = {
  sheet: Sheet
  inset?: Inset
  name: string
  bounds: { west: number; east: number; north: number; south: number }
  rings: number[][][]
  xy: (p: Coord) => Pixel
  geo: (p: Pixel) => Coord
  terminal: boolean
}
export type Level = 1 | 4 | 16
const rad = Math.PI / 180
const f = 1 / 298.257222101
const e = Math.sqrt(f * (2 - f))
const t = (p: number) => {
  const s = e * Math.sin(p)
  return Math.tan(Math.PI / 4 - p / 2) / ((1 - s) / (1 + s)) ** (e / 2)
}
const m = (p: number) => Math.cos(p) / Math.sqrt(1 - (e * Math.sin(p)) ** 2)

// FAA Lambert Conformal Conic on GRS80. Integer positions denote pixel centers
// in the world file. Image edges are half a pixel outside the end positions.
export function projection(sheet: Sheet) {
  const [p0, lon0, a, b] = sheet.crs.map((p) => p * rad)
  const [dx, , , dy, left, top] = sheet.tfw
  const n = Math.log(m(a) / m(b)) / Math.log(t(a) / t(b))
  const factor = (6378137 * m(a)) / (n * t(a) ** n)
  const initial = factor * t(p0) ** n
  function xy({ lon, lat }: Coord): Pixel {
    const rho = factor * t(lat * rad) ** n
    const angle = (lon * rad - lon0) * n
    return { x: (rho * Math.sin(angle) - left) / dx, y: (initial - rho * Math.cos(angle) - top) / dy }
  }
  function geo({ x, y }: Pixel): Coord {
    const u = left + x * dx
    const v = initial - top - y * dy
    const theta = Math.atan2(u, v)
    const q = (Math.hypot(u, v) / factor) ** (1 / n)
    let lat = Math.PI / 2 - 2 * Math.atan(q)
    for (let i = 0; i < 5; i++) {
      const s = e * Math.sin(lat)
      lat = Math.PI / 2 - 2 * Math.atan(q * ((1 - s) / (1 + s)) ** (e / 2))
    }
    return { lon: (lon0 + theta / n) / rad, lat: lat / rad }
  }
  return { xy, geo }
}

// Inset panels have their own graticules. Applying the surrounding sheet's
// world file to these pixels would move a label by tens or hundreds of miles.
function insetGrid(inset: Inset) {
  const [lon0, lat0, x0, y0, w, h, s, t0] = inset.grid
  const r = lat0 * rad
  function xy({ lon, lat }: Coord) {
    const dl = lon - lon0, da = lat - lat0
    return {
      x: x0 + w * dl * (1 - Math.tan(r) * rad * da) + s * da,
      y: y0 - h * da + dl * t0 - 0.5 * w * dl * rad * dl * Math.sin(r),
    }
  }
  function geo(p: Pixel) {
    const c = { lon: lon0, lat: lat0 }
    for (let i = 0; i < 5; i++) {
      const q = xy(c)
      c.lon += (p.x - q.x) / w
      c.lat -= (p.y - q.y) / h
    }
    return c
  }
  return { xy, geo }
}

export const sheetName = (sheet: Sheet | string) =>
  (typeof sheet === 'string' ? sheet : sheet.id).replace(/_SEC$/, ' Sectional').replaceAll('_', ' ')

function panel(sheet: Sheet, inset?: Inset): ChartPanel {
  const { xy, geo } = inset ? insetGrid(inset) : projection(sheet)
  const frame = inset?.frame ?? sheet.frame
  const rings: number[][][] = []
  if (frame) {
    const [l, t, r, b] = frame
    const visit = (x: number, y: number) => {
      const c = geo({ x, y })
      return [c.lon, c.lat]
    }
    const pts = []
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 32; j++) {
        const along = j / 32
        pts.push(visit(
          i === 0 ? l + (r - l) * along : i === 1 ? r : i === 2 ? r - (r - l) * along : l,
          i === 0 ? t : i === 1 ? t + (b - t) * along : i === 2 ? b : b - (b - t) * along,
        ))
      }
    rings.push(pts)
    for (const [x,y,u,v] of inset
      ? inset.notch ? [[l,t,...inset.notch]] : []
      : sheet.mask || []) {
      const cut = []
      for(let i=0; i<4; i++) for(let j=0;j<32;j++){
        const f=j/32
        cut.push(visit(
          i===0?x+f*(u-x):i===1?u:i===2?u-f*(u-x):x,
          i===0?y:i===1?y+f*(v-y):i===2?v:v-f*(v-y)))
      }
      rings.push(cut)
    }
  } else if (sheet.coverage) rings.push(...sheet.coverage)
  const points = rings.flat()
  const lons = points.map((p) => p[0]), lats = points.map((p) => p[1])
  return {
    sheet, inset, name: sheetName(sheet) + (inset ? ' · ' + inset.name + ' inset' : ''),
    terminal: !!sheet.frame, rings, xy, geo,
    bounds: { west: Math.min(...lons), east: Math.max(...lons), south: Math.min(...lats), north: Math.max(...lats) },
  }
}

export const atlas: ChartPanel[] = (sheets as Sheet[]).flatMap((s) => [
  panel(s), ...(s.insets || []).map((i) => panel(s, i)),
])
export const atlasById = new Map(atlas.filter((p) => !p.inset).map((p) => [p.sheet.id, p]))
export const sectionalPanels = atlas.filter((p) => !p.terminal && (!p.inset || p.inset.name === 'Lake of the Woods'))
// Detailed 1:250,000 panels are printed inside four sectional sheets.
 // A standalone TAC takes precedence in areas of overlap.
 export const terminalPanels = [...atlas.filter(p=>!p.terminal && p.inset && p.inset.grid[5]>4500), ...atlas.filter((p) => p.terminal)]

export const insideRect = ({ x, y }: Pixel, [l, t, r, b]: Rect) => x >= l && x < r && y >= t && y < b
const onInset = (inset:Inset,pixel:Pixel) => insideRect(pixel,inset.frame) &&
  !(inset.notch && pixel.x < inset.notch[0] && pixel.y < inset.notch[1])
export function panelAtPixel(sheet: Sheet, pixel: Pixel) {
  const inset = sheet.insets?.find((p) => onInset(p,pixel))
  return inset
    ? atlas.find((a) => a.sheet.id === sheet.id && a.inset?.name === inset.name)!
    : atlasById.get(sheet.id)!
}

export function includesPoint(panel: ChartPanel, p: Coord) {
  const { west, east, south, north } = panel.bounds
  if (p.lon < west || p.lon > east || p.lat < south || p.lat > north) return false
  if (panel.inset) return onInset(panel.inset,panel.xy(p))
  if (panel.sheet.frame) {
    const pixel=panel.xy(p)
    return insideRect(pixel,panel.sheet.frame) && !panel.sheet.mask?.some(r=>insideRect(pixel,r))
  }
  let inside = false
  for (const ring of panel.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      if ((a[1] > p.lat) !== (b[1] > p.lat) &&
          p.lon < ((b[0] - a[0]) * (p.lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
    }
  }
  return inside
}
export const intersects = (a: ChartPanel, v: Pick<View, 'west' | 'east' | 'north' | 'south'>) =>
  a.bounds.east >= v.west && a.bounds.west <= v.east && a.bounds.north >= v.south && a.bounds.south <= v.north

export function sheetAt(point: Coord, terminal: boolean) {
  if (terminal) {
    const tac = terminalPanels.findLast((s) => includesPoint(s, point))
    if (tac) return tac
  }
  return sectionalPanels.findLast((s) => includesPoint(s, point))
}

export const tileUrl = (sheet: Sheet, level: Level, i: number, ed = atlasEdition) =>
  pages ? siteUrl('sheets/'+sheet.id+'/'+level+'-'+i+'-'+(level===1||ed==='2613'?'b':'a')+'.avif?v='+staticChartVersion)+(level===1&&ed==='2612'?'#2612':'') :
  '/api/atlas/' + ed + '/' + sheet.id + '/' + sheet.sources[ed].sha.slice(0, 12) +
  '/' + level + '/' + i + (level === 1 ? '.png' : '.webp')

export type SheetTile = Pixel & { i: number; w: number; h: number; level: Level; url: string }
export function pageTiles(sheet: Sheet, level: Level, [x1, y1, x2, y2]: Rect, ed = atlasEdition): SheetTile[] {
  const [width, height] = sheet.size
  const edge = pages && level===1 ? 1024 : 512 * level
  const tiles: SheetTile[] = []
  for (let y = Math.max(0, Math.floor(y1 / edge) * edge); y < Math.min(y2, height); y += edge)
    for (let x = Math.max(0, Math.floor(x1 / edge) * edge); x < Math.min(x2, width); x += edge) {
      const i = (y / edge) * Math.ceil(width / edge) + x / edge
      tiles.push({ x, y, i, w: Math.min(width - x, edge), h: Math.min(height - y, edge),
        level, url: tileUrl(sheet, level, i, ed) })
    }
  return tiles
}

export function viewFrame(p: ChartPanel, v: View) {
  const west = Math.max(v.west, p.bounds.west)
  const east = Math.min(v.east, p.bounds.east)
  const south = Math.max(v.south, p.bounds.south)
  const north = Math.min(v.north, p.bounds.north)
  const left = p.xy({ lat: south, lon: west })
  const right = p.xy({ lat: south, lon: east })
  const samples = [left, right, p.xy({ lat: north, lon: east }), p.xy({ lat: north, lon: west }),
    p.xy({ lat: north, lon: Math.min(east, Math.max(west, p.sheet.crs[1])) }),
    p.xy({ lat: south, lon: Math.min(east, Math.max(west, p.sheet.crs[1])) })]
  return [Math.min(...samples.map((s) => s.x)) - 3, Math.min(...samples.map((s) => s.y)) - 3,
    Math.max(...samples.map((s) => s.x)) + 3, Math.max(...samples.map((s) => s.y)) + 3]
}

export function pixelScale(p: ChartPanel, v: View) {
  const meters = p.inset ? 111150 / p.inset.grid[5] : p.sheet.tfw[0]
  return meters * v.scale / (40075016.686 * Math.cos(v.center.lat * rad))
}
