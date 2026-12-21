import {activityCode,type MapReferences} from './referenceLayers'
import { chartPoints, referenceOf } from './checkpoints'
import { visibleMark, flagPosition } from './flagGeometry'
import { nameOfPoint } from './waypointEdit'
import { stationReading, rangeText } from './units'
import { stormTracks } from './stormHistory'
import { sameZone } from './intersections'
import { altitudeText } from './reportFields'
import { labelZoom, spacing, type Density } from './displayLayers'
import { chartState } from './chartState'
import { hasChart, chartForScale } from './ChartTiles'
import {
  type Camera,
  type Coord,
  type NavPoint,
  type Airport,
  type Catalog,
  type Zone,
  type Pirep,
  type Waypoint,
  type Filters,
  type Chart,
  type MeasurePoint,
  type Leg,
  nationalTier,
  zoneStyle,
  compactAlt,
  zoneEnabled,
  charts,
  rings,
  deg,
  distance,
  geodesic,
  bearing,
  RAD,
} from './core'
import { relationAt } from './profileSpace'
import { type Weather, catColors, obs, stale, wind } from './weather'
import { type Pixel, type View, Background, worldX, worldY, onMap, project } from './basemap'
type Ctx = CanvasRenderingContext2D
type Box = { left: number; right: number; top: number; bottom: number }
type Focus = { id: string; kind: 'airport' | 'nav' | 'fix' | 'point'; point: Coord }
export type HitData =
  | { type:'reference';p:import('./chartObjects').Positioned }
  | { type: 'phase'; p: import('./performance').PhaseEvent }
  | { type: 'nav'; p: NavPoint; tab?: 'Weather' | 'Field'; print?:import('./chartObjects').PrintRecord }
  | { type: 'weather'; p: Pirep }
  | { type: 'point'; p: Coord }
  | { type: 'leg'; p: Leg }
  | { type: 'airspace'; p: Zone }
export type Hit = { box: Box; info: HitData; hint: string }
export type Scene = {
  catalog: Catalog
  references?:MapReferences
  density?: Density
  custom?: Waypoint[]
  prices?: Map<string, import('./fields').Provider>
  revision: number
  layers: Filters
  chart: Chart
  focus: Focus | null
  route: Waypoint[]
  quietRoute?: boolean
  probing?: boolean
  phases?: { marker: import('./performance').PhaseEvent; hint: string; active: boolean }[]
  measure: MeasurePoint[]
  gps: Coord | null
  weather: Weather
  planView?: import('./planView').PlanView | null
  radar: number
  frames?: import('./imagery').ImageTimes
  fahrenheit?: boolean
  metric?: boolean
  opac: number
  now: number
  filterLevel: number | null
  selectedZone: Zone | null
}
export type MapIntent =
  | { type: 'camera'; pos: Camera; offset?: boolean }
  | { type: 'zoom'; amount: number }
  | { type: 'fit'; pts: Coord[]; offset: boolean }
  | { type: 'us' }
  | { type: 'center'; pos: Coord; offset?: boolean }
export type MapPort = {
  go: (intent: MapIntent) => void
  getView: () => View | undefined
  refresh: () => void
  retry: () => void
  focus: () => void
}
const colorTower = '#1c579d',
  colorUncontrolled = '#a42b80',
  ink = '#112f56',
  magenta = '#c313a1'
export function box(x: number, y: number, w: number, h: number): Box {
  return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 }
}
export const hit = (bbox: Box, x: number, y: number) =>
  x >= bbox.left && x <= bbox.right && y >= bbox.top && y <= bbox.bottom
class Labels {
  boxes: Box[] = []
  free(b: Box, gap = 1) {
    for (const a of this.boxes)
      if (a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap)
        return false
    return true
  }
  use(b: Box, gap = 1) {
    if (!this.free(b, gap)) return false
    this.boxes.push(b)
    return true
  }
}
function circle(c: Ctx, x: number, y: number, r: number, fill: string, line = '', lw = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  if (fill) {
    c.fillStyle = fill
    c.fill()
  }
  if (line) {
    c.lineWidth = lw
    c.strokeStyle = line
    c.stroke()
  }
}
function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number, color: string, border = '') {
  c.beginPath()
  c.roundRect(x - w / 2, y - h / 2, w, h, r)
  c.fillStyle = color
  c.fill()
  if (border) {
    c.lineWidth = 1.2
    c.strokeStyle = border
    c.stroke()
  }
}
const font = (w: number, s: number) => w + ' ' + s + 'px "Inter Variable",system-ui,sans-serif'
function label(c: Ctx, t: string, x: number, y: number, fg: string, halo = 'rgba(255,255,255,.94)', line = 3) {
  if (halo) {
    c.strokeStyle = halo
    c.lineWidth = line
    c.strokeText(t, x, y)
  }
  c.fillStyle = fg
  c.fillText(t, x, y)
}
function pointColor(p: Airport) {
  return p.tw ? colorTower : colorUncontrolled
}
function airportIcon(c: Ctx, p: Airport, x: number, y: number, r: number, selected: boolean) {
  const color = pointColor(p)
  if (selected) {
    circle(c, x, y, r + 8, '#226eee26', '#fff', 4.5)
    circle(c, x, y, r + 8, '', '#1574df', 2.6)
  }
  const hollow = (p.kind !== 'A' || !p.pub || p.rwy < 2200) && !selected
  circle(c, x, y, r + 1.3, 'white', '#27427033', 0.8)
  circle(c, x, y, r, hollow ? 'white' : color, color, 1.25)
  if (!p.pub || p.kind !== 'A') {
    const ch = !p.pub ? 'R' : p.kind === 'C' ? 'S' : p.kind
    c.font = font(800, Math.max(9, r * 1.25))
    label(c, ch, x, y, hollow ? color : 'white', '')
    return
  }
  if (hollow && r < 7) {
    circle(c, x, y, 2, color)
    return
  }
  c.save()
  c.translate(x, y)
  c.lineCap = 'butt'
  const dirs = p.dirs.length ? p.dirs.slice(0, 3) : []
  if (!dirs.length) {
    circle(c, 0, 0, r * 0.48, hollow ? color : 'white')
    c.restore()
    return
  }
  for (const [i, hdg] of dirs.entries()) {
    c.save()
    c.rotate(hdg * RAD)
    c.strokeStyle = hollow ? color : 'white'
    const offset = dirs.length > 1 ? (i === 0 ? -1 : 1) * r * 0.13 : 0
    c.lineWidth = Math.max(1.55, r * 0.24)
    c.beginPath()
    c.moveTo(offset, -r * 0.78)
    c.lineTo(offset, r * 0.78)
    c.stroke()
    c.restore()
  }
  c.restore()
}
function windBarb(c: Ctx, x: number, y: number, dir: number, speed: number, color: string) {
  c.save()
  c.translate(x, y)
  c.rotate(dir * RAD)
  c.strokeStyle = color
  c.lineWidth = 1.9
  c.beginPath()
  c.moveTo(0, -7)
  c.lineTo(0, -29)
  let n = Math.round(speed / 5),
    h = -29
  for (; n >= 10; n -= 10) {
    c.lineTo(9, h - 4)
    c.lineTo(0, h + 4)
    h += 6
    c.moveTo(0, h)
  }
  for (; n >= 2; n -= 2) {
    c.moveTo(0, h)
    c.lineTo(9, h - 4)
    h += 4
  }
  if (n) {
    c.moveTo(0, h)
    c.lineTo(5, h - 2)
  }
  c.stroke()
  c.restore()
}
export function zoneVisible(z: Zone, l: Filters, level: number | null) {
  if (!zoneEnabled(z, l)) return false
  if (level === null) return true
  const compare = relationAt(z, level)
  return compare.relation !== 'Above' && compare.relation !== 'Below'
}
function drawZone(c: Ctx, z: Zone, v: View, sel: boolean, opacity: number) {
  const style = zoneStyle(z)
  c.save()
  c.globalAlpha = opacity
  const isTransition = z.type === 'class' && ['E5', 'E6', 'E7'].includes(z.k)
  if (isTransition) c.globalAlpha *= 0.66
  const w = style.width * (v.zoom < 7 ? 0.68 : 1)
  c.beginPath()
  for (const arr of rings(z)) {
    let px = -1e6,
      py = -1e6
    for (let i = 0; i < arr.length; i += 2) {
      const x = worldX(arr[i]) * v.scale - v.x0,
        y = worldY(arr[i + 1]) * v.scale - v.y0
      if (i === 0) c.moveTo(x, y)
      else if (Math.abs(px - x) + Math.abs(py - y) < 0.4) continue
      else c.lineTo(x, y)
      px = x
      py = y
    }
    if (!z.lineOnly) c.closePath()
  }
  const active = sel || z.type === 'tfr'
  const alpha = sel ? 0.17 : style.fill
  c.fillStyle =
    style.color +
    Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')
  if (!z.lineOnly) c.fill('evenodd')
  if (z.k === 'B' || z.k === 'C' || active) {
    c.lineWidth = w + 1.8
    c.strokeStyle = active ? '#ffffffed' : '#ffffff9c'
    c.stroke()
  }
  if (isTransition) {
    c.lineWidth = w + 7
    c.strokeStyle = style.color + '35'
    c.stroke()
  }
  c.strokeStyle = style.color
  c.setLineDash(style.dash)
  c.lineWidth = sel ? w + 1.9 : w
  c.stroke()
  c.restore()
}
function drawShelf(c: Ctx, z: Zone, v: View, occ: Labels, hits: Hit[], printed = false, selected?: Coord) {
  if ((!selected && v.zoom < (printed ? 7 : 8.1)) || (z.type === 'class' && z.k.startsWith('E'))) return
  const { x, y: base } = project(v, { lon: z.pos[0], lat: z.pos[1] })
  const dot = selected ? project(v, selected) : undefined
  const y =
    dot && Math.abs(dot.x - x) < 105 && Math.abs(dot.y - base) < 24 ? dot.y + (base > 52 ? -27 : 27) : base
  if (x < 15 || y < 15 || x > v.width - 15 || y > v.height - 15) return
  const color = zoneStyle(z).color
  const hi = compactAlt(z.hi),
    lo = compactAlt(z.lo)
  let b: Box
  if (z.type !== 'class') {
    const text = z.type === 'tfr' ? 'TFR ' + z.id : z.type === 'sigmet' ? 'SIGMET ' + z.n : z.n
    c.font = font(720, 12)
    const w = c.measureText(text).width + 8
    b = box(x, y, w, 20)
    if (b.left < 1 || b.right > v.width - 1 || !occ.use(b, 3)) return
    if (z.type === 'tfr') {
      rounded(c, x, y, w, 20, 1, '#b72230', '#fff')
      label(c, text, x, y, 'white', '')
    } else label(c, text, x, y, color)
  } else {
    if (!hi || !lo) return
    b = box(x, y, 29, 27)
    if (!occ.use(b, 3)) return
    if (z.k === 'D') {
      c.setLineDash([4, 2])
      c.lineWidth = 1.15
      c.strokeStyle = color
      c.fillStyle = printed ? '#fffffff1' : '#ffffff8f'
      c.fillRect(x - 14, y - 9, 28, 18)
      c.strokeRect(x - 14, y - 9, 28, 18)
      c.setLineDash([])
      c.font = font(730, 12)
      label(c, (z.hx ? '−' : '') + hi, x, y, color, '')
    } else {
      rounded(c, x, y, 29, 28, 0, printed ? '#fffffff1' : '#ffffffab')
      c.font = font(760, 11.5)
      label(c, hi, x, y - 6.6, color, '')
      label(c, lo, x, y + 7.5, color, '')
      c.beginPath()
      c.strokeStyle = color
      c.lineWidth = 1.2
      c.moveTo(x - 11, y + 0.5)
      c.lineTo(x + 11, y + 0.5)
      c.stroke()
    }
  }
  hits.push({ box: b, info: { type: 'airspace', p: z }, hint: z.n + ' · ' + z.lo + ' – ' + z.hi })
}
export function strokeCourse(c: Ctx, a: Coord, b: Coord, v: View, color: string, w: number, dashed = false) {
  c.beginPath()
  const segments = Math.max(1, Math.ceil(distance(a, b) / 15))
  for (let i = 0; i <= segments; i++) {
    const p = project(v, geodesic(a, b, i / segments))
    if (i === 0) c.moveTo(p.x, p.y)
    else c.lineTo(p.x, p.y)
  }
  c.strokeStyle = 'white'
  c.lineWidth = w + 2
  c.stroke()
  if (dashed) c.setLineDash([7, 5])
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
  c.setLineDash([])
}
function route(
  c: Ctx,
  pts: MeasurePoint[],
  v: View,
  measure: boolean,
  occ: Labels,
  hits: Hit[],
  focusedAirport?: string,
  metric = false,
  quiet = false,
  probing = false,
  badges: Box[] = [],
) {
  // Reserve all symbols before writing any badges. A later stop can sit under
  // the usual north label at national scale or on a short return leg.
  const pixels = pts.map((p) => project(v, p))
  if (!measure) for (const { x, y } of pixels) occ.boxes.push(box(x, y, 32, 32))
  const color = measure ? '#13405e' : magenta
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i]
    if (quiet) {
      c.save()
      c.globalAlpha = 0.46
    }
    strokeCourse(c, a, b, v, color, measure ? 2.4 : quiet ? 2 : 3.2, measure)
    if (quiet) {
      c.restore()
      continue
    }
    if (probing) continue
    const middle = project(v, geodesic(a, b, 0.5))
    const dist = distance(a, b)
    const course = dist < 0.01 ? 'Undefined' : deg(bearing(a, b)) + 'T'
    const text = rangeText(dist, metric) + '  ·  ' + course
    const len = Math.hypot((worldX(a.lon) - worldX(b.lon)) * v.scale, (worldY(a.lat) - worldY(b.lat)) * v.scale)
    c.font = font(730, 12.5)
    const w = c.measureText(text).width + 18
    if (len < w + 24 && !measure) continue
    const y = middle.y - (measure ? 20 : 0)
    const bBox = box(middle.x, y, w, 25)
    if (occ.use(bBox, 3)) {
      badges.push(bBox)
      rounded(c, middle.x, y, w, 25, 1, color, '#fff')
      label(c, text, middle.x, y, 'white', '')
    }
  }
  const placed = new Set<string>()
  const order = pts.map((_, i) => i)
  if (!measure && order.length > 2) order.splice(1, 0, order.pop()!)
  for (const i of order) {
    const p = pts[i],
      { x, y } = pixels[i]
    if (x < -16 || y < -16 || x > v.width + 16 || y > v.height + 16) continue
    if (measure) {
      circle(c, x, y, 10, ink, 'white', 2)
      c.font = font(760, 12)
      label(c, String(i + 1), x, y, 'white', '')
      continue
    }
    const key = p.id + '/' + p.lat + '/' + p.lon
    if (placed.has(key)) continue
    placed.add(key)
    circle(c, x, y, 13, 'white', color, 3)
    if ((p as Waypoint).kind === 'point') {
      circle(c, x, y, 5, color)
      hits.push({ box: box(x, y, 26, 26), info: { type: 'point', p }, hint: p.id })
    }
    if ((p as Waypoint).kind === 'airport' && p.id === focusedAirport) continue
    if (quiet) continue
    const short = nameOfPoint(p as Waypoint, i)
    const name = short === 'PT ' + (i + 1) ? short : i + 1 + ' · ' + short
    c.font = font(800, 13)
    const w = c.measureText(name).width + 12
    const dx = w / 2 + 18,
      dy = 29
    const adjacent = pixels[i === 0 ? 1 : i - 1]
    const side = adjacent?.x > x ? -1 : 1
    for (const [lx, ly] of [
      [0, -dy],
      [side * dx, 0],
      [-side * dx, 0],
      [0, dy],
      [side * dx, -24],
      [-side * dx, -24],
      [side * dx, 24],
      [-side * dx, 24],
    ]) {
      const cx = x + lx,
        cy = y + ly,
        b = box(cx, cy, w, 21)
      if (b.top < 2 || b.bottom > v.height - 2 || b.left < 2 || b.right > v.width - 2 || !occ.use(b, 1))
        continue
      if (lx && ly) {
        c.beginPath()
        c.moveTo(x + Math.sign(lx) * 10, y + Math.sign(ly) * 10)
        c.lineTo(cx - Math.sign(lx) * (w / 2 - 2), cy - Math.sign(ly) * 7)
        c.strokeStyle = 'white'
        c.lineWidth = 3.5
        c.stroke()
        c.strokeStyle = color
        c.lineWidth = 1.6
        c.stroke()
      }
      badges.push(b)
      rounded(c, cx, cy, w, 21, 1, color, 'white')
      label(c, name, cx, cy, 'white', '')
      hits.push({ box: b, info: { type: 'point', p }, hint: p.id })
      break
    }
  }
}
// Find the line segments still visible if a callout passes under a
// waypoint or leg badge. Use exact intersections, including the white
// casing. At low zoom several symbols may share the same pixels.
export function leaderSegments(start: Pixel, end: Pixel, badges: Box[]) {
  const dx = end.x - start.x,
    dy = end.y - start.y
  let spans = [[0, 1]]
  for (const b of badges) {
    let enter = 0,
      leave = 1
    for (const [a, d, lo, hi] of [
      [start.x, dx, b.left - 3, b.right + 3],
      [start.y, dy, b.top - 3, b.bottom + 3],
    ]) {
      if (!d) {
        if (a < lo || a > hi) enter = 2
        continue
      }
      const low = (lo - a) / d,
        high = (hi - a) / d
      enter = Math.max(enter, Math.min(low, high))
      leave = Math.min(leave, Math.max(low, high))
    }
    if (enter >= leave) continue
    spans = spans.flatMap(([u, v]) => {
      if (v <= enter || u >= leave) return [[u, v]]
      const left = u < enter ? [[u, enter]] : []
      if (v > leave) left.push([leave, v])
      return left
    })
  }
  const point = (t: number) => ({ x: start.x + t * dx, y: start.y + t * dy })
  return spans.map(([u, v]) => ({ a: point(u), b: point(v) }))
}
const visualOnly=new WeakMap<Catalog['fixes'],Catalog['fixes']>()
export function standaloneVfr(fixes:Catalog['fixes']){
  const present=visualOnly.get(fixes)
  if(present)return present
  const points=fixes.filter(p=>p.type==='VFR'&&!('visual' in p))
  visualOnly.set(fixes,points)
  return points
}
function navSymbol(c: Ctx, x: number, y: number, p: NavPoint, sel = false) {
  if ('lid' in p) return
  const color = 'freq' in p ? '#225584' : '#4f5869'
  if (sel) circle(c, x, y, 14, '#ffffffb3', '#1267bd', 2)
  c.beginPath()
  if(p.type==='VFR'){
    for(let i=0;i<8;i++){
      const r=i%2===0?8:2.6
      c.lineTo(x+r*Math.cos(i*Math.PI/4),y+r*Math.sin(i*Math.PI/4))
    }
    c.closePath()
    c.strokeStyle='white'
    c.lineWidth=2.5
    c.stroke()
    c.fillStyle='#242d45'
    c.fill()
    return
  }
  const n = 'freq' in p ? 6 : 3
  const a = n === 3 ? -Math.PI / 2 : 0
  const r = n === 6 ? 7 : 6
  for (let i = 0; i <= n; i++) {
    const t = a + (i * Math.PI * 2) / n
    c.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r)
  }
  c.fillStyle = 'white'
  c.strokeStyle = color
  c.lineWidth = 1.6
  c.fill()
  c.stroke()
  if (n === 6) {
    circle(c, x, y, 2, color)
    if (p.type === 'VORTAC' || p.type === 'VOR/DME') c.strokeRect(x - 7.7, y - 7.7, 15.4, 15.4)
  }
}
function drawGrid(c: Ctx, v: View) {
  c.save()
  const step =
    v.zoom < 6 ? 5 : v.zoom < 8 ? 1 : v.zoom < 10 ? 0.5 : v.zoom < 12 ? 0.1 : v.zoom < 14 ? 0.025 : 0.005
  c.strokeStyle = '#4568884d'
  c.setLineDash([2, 5])
  c.lineWidth = 1
  c.font = font(580, 11)
  c.beginPath()
  for (let x = Math.ceil(v.west / step) * step; x < v.east; x += step) {
    const px = worldX(x) * v.scale - v.x0
    c.moveTo(px, 0)
    c.lineTo(px, v.height)
    label(c, Math.abs(+x.toFixed(3)) + '°W', px, v.height - 15, '#576776')
  }
  for (let y = Math.ceil(v.south / step) * step; y < v.north; y += step) {
    const py = worldY(y) * v.scale - v.y0
    c.moveTo(0, py)
    c.lineTo(v.width, py)
    label(c, +y.toFixed(3) + '°N', 29, py, '#576776')
  }
  c.stroke()
  c.restore()
}
function airwayLines(c: Ctx, v: View, s: Scene, occ: Labels, hits: Hit[]) {
  if (v.zoom < 7.2 || !(s.layers.lowways || s.layers.highways)) return
  const low = s.layers.lowways,
    high = s.layers.highways
  for (const l of s.catalog.ways) {
    const isHigh = /[QJ]/.test(l.id[0])
    if (isHigh ? !high : !low) continue
    if (
      Math.max(l.from.lon, l.to.lon) < v.west ||
      Math.min(l.from.lon, l.to.lon) > v.east ||
      Math.max(l.from.lat, l.to.lat) < v.south ||
      Math.min(l.from.lat, l.to.lat) > v.north
    )
      continue
    const a = project(v, l.from),
      b = project(v, l.to)
    const color = isHigh ? '#57416b' : '#376c87'
    c.strokeStyle = color
    c.lineWidth = 1.1
    c.beginPath()
    c.moveTo(a.x, a.y)
    c.lineTo(b.x, b.y)
    c.stroke()
    const w = Math.hypot(a.x - b.x, a.y - b.y)
    if (w < 55) continue
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2,
      bx = box(x, y, 40, 18)
    if (!occ.use(bx, 4)) continue
    rounded(c, x, y, 39, 17, 4, '#fffffff1', color)
    c.font = font(700, 11.3)
    label(c, l.id, x, y, color, '')
    hits.push({ box: bx, info: { type: 'leg', p: l }, hint: l.id + ' · ' + l.from.id + ' – ' + l.to.id })
  }
}

export function draw(c: Ctx, v: View, s: Scene, bg: Background, edges?: Zone[]) {
  c.save()
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const displayed = chartForScale(s.chart, v.zoom)
  const city = bg.draw(c, v, displayed, s.layers, s.radar, s.frames, s.planView)
  const l = s.layers,
    cat = s.catalog,
    zoom = v.zoom
  const isRaster =
    hasChart(displayed, zoom) &&
    (!bg.chartTiles ||
      chartState(
        s.chart,
        zoom,
        { primary: bg.chartTiles.health, fallback: bg.chartTiles.fallbackHealth, native: bg.chartTiles.native },
        s.now,
      ).shown !== 'aero')
  const isVFR = isRaster && (s.chart === 'sectional' || s.chart === 'terminal')
  const wideVFR = isVFR && zoom < 10.5
  const national = isVFR && zoom < 5.6
  const useChartLabels = wideVFR && l.altitude
  const labelFilters = useChartLabels ? { ...l, b: true, c: true, d: true } : l
  if (l.grid) drawGrid(c, v)
  const hits: Hit[] = [],
    occ = new Labels()
  // Reserve legible space for map controls, including touch targets.
  if (window.matchMedia('(min-width: 721px)').matches)
    occ.boxes.push({ left: 0, right: 50, top: v.height - 217, bottom: v.height })
  else occ.boxes.push({ left: v.width - 52, right: v.width, top: 0, bottom: 274 })
  if (charts[s.chart].server) {
    occ.boxes.push({
      left: 0,
      top: 0,
      right: isRaster && zoom > 7 && displayed === s.chart ? 175 : 272,
      bottom: 46,
    })
  }
  const zs = cat.zones.concat(s.weather.sigmet, s.weather.airmet, s.weather.tfr).filter((z) => {
    const [x, y, X, Y] = z.b
    if (x > v.east || X < v.west || y > v.north || Y < v.south) return false
    if (sameZone(z, s.selectedZone)) return true
    if (!zoneVisible(z, labelFilters, s.filterLevel)) return false
    if (z.type === 'tfr' || z.type === 'sigmet' || z.type === 'airmet') return true
    if (zoom < 5.5) return false
    if (zoom < 6.1 && z.type === 'class' && z.k !== 'B' && z.k !== 'C') return false
    if (z.k.startsWith('E') && zoom < 7.35) return false
    return true
  })
  const zRank = (z: Zone) =>
    sameZone(z, s.selectedZone)
      ? 12
      : z.type === 'tfr'
        ? 11
        : z.type === 'sigmet'
          ? 9
          : z.type === 'sua'
            ? 1
            : z.k === 'B'
              ? 5
              : z.k === 'C'
                ? 4
                : z.k === 'D'
                  ? 3
                  : 2
  zs.sort((a, b) => zRank(a) - zRank(b))
  for (const z of zs) {
    const exact = zoneEnabled(z, l) || sameZone(z, s.selectedZone)
    // At broad scales draw sharp, simplified vector boundaries on top of reduced
    // printed ink. At reading scale the printed geographic linework stands alone.
    if (exact || !isRaster || zoom < 8.7) {
      const selected = sameZone(z, s.selectedZone)
      drawZone(c, z, v, selected, selected ? 1 : exact ? s.opac : s.opac * 0.73)
      if (
        (selected || s.opac > 0) &&
        zoom >= 5.5 &&
        (z.type === 'sua' || z.type === 'tfr' || (z.type === 'class' && !z.k.startsWith('E')))
      )
        edges?.push(z)
    }
  }
  airwayLines(c, v, s, occ, hits)
  const badges: Box[] = []
  const phases = s.quietRoute ? [] : (s.phases || []).map((p) => ({ ...p, origin: project(v, p.marker.point) }))
  for (const {
    origin: { x, y },
  } of phases)
    occ.boxes.push(box(x, y, 14, 14))
  if (s.route.length)
    route(
      c,
      s.route,
      v,
      false,
      occ,
      hits,
      s.focus?.kind === 'airport' ? s.focus.id : undefined,
      s.metric,
      s.quietRoute,
      s.probing,
      badges,
    )
  // Phase tags have their own target away from the line. The route
  // and real waypoints retain their drag handles at any map scale.
  const tags: Hit[] = []
  for (const { marker, hint, active, origin } of phases) {
    const { x, y } = origin
    if (x < 0 || x > v.width || y < 0 || y > v.height) continue
    const color = active ? '#003265' : '#00636b'
    const prefer = marker.name === 'TOC' ? 1 : -1
    const coords = [
      [0, 32],
      [36, 31],
      [-36, 31],
      [0, -32],
      [36, -31],
      [-36, -31],
      [47, 0],
      [-47, 0],
      [0, 56],
      [44, 52],
      [-44, 52],
      [0, -56],
      [44, -52],
      [-44, -52],
      [70, 29],
      [-70, 29],
      [70, -29],
      [-70, -29],
      [76, 0],
      [-76, 0],
      [0, 82],
      [0, -82],
    ]
    // Prefer a continuous leader. If every path is obstructed, split the
    // line around existing text instead of crossing a waypoint name.
    let slot: { cx: number; cy: number; rect: Box; segments: ReturnType<typeof leaderSegments> } | undefined
    for (const [dx, dy] of coords) {
      const cx = x + dx,
        cy = y + dy * prefer
      const rect = box(cx, cy, 43, 25)
      if (
        rect.left < 5 ||
        rect.right > v.width - 5 ||
        rect.top < 5 ||
        rect.bottom > v.height - 5 ||
        !occ.free(rect, 2)
      )
        continue
      const segments = leaderSegments(origin, { x: cx, y: cy }, badges)
      const candidate = { cx, cy, rect, segments }
      if (segments.length === 1) {
        slot = candidate
        break
      }
      slot ??= candidate
    }
    if (!slot) continue
    const { cx, cy, rect, segments } = slot
    badges.push(rect)
    occ.boxes.push(rect)
    c.beginPath()
    for (const { a, b } of segments) {
      c.moveTo(a.x, a.y)
      c.lineTo(b.x, b.y)
      // Keep later place labels and the other phase tag off this line.
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6)
      for (let j = 1; j < n; j++)
        occ.boxes.push(box(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, 6, 6))
    }
    c.lineWidth = 3.5
    c.strokeStyle = 'white'
    c.stroke()
    c.lineWidth = 1.7
    c.strokeStyle = color
    c.stroke()
    c.beginPath()
    c.moveTo(x, y - 6)
    c.lineTo(x + 6, y)
    c.lineTo(x, y + 6)
    c.lineTo(x - 6, y)
    c.closePath()
    c.fillStyle = color
    c.fill()
    c.lineWidth = 1.6
    c.strokeStyle = 'white'
    c.stroke()
    rounded(c, cx, cy, 41, 23, 1, color, active ? '#ffcb56' : 'white')
    c.font = font(790, 12)
    label(c, marker.name, cx, cy, 'white', '')
    tags.push({ box: rect, info: { type: 'phase', p: marker }, hint })
  }
  const mark = (p: NavPoint) =>
    s.focus?.id === p.id &&
    s.focus.kind === ('lid' in p ? 'airport' : 'freq' in p ? 'nav' : 'fix') &&
    distance(s.focus.point, p) < 0.01
  const grouped = new Map<string, Waypoint[]>()
  for (const p of s.route) {
    const list = grouped.get(p.id) || []
    list.push(p)
    grouped.set(p.id, list)
  }
  const routedPoint = (p: NavPoint) =>
    !!grouped
      .get(p.id)
      ?.some((w) => w.kind === ('lid' in p ? 'airport' : 'freq' in p ? 'nav' : 'fix') && distance(w, p) < 0.01)
  const labels: { p: NavPoint; loc: Pixel; selected: boolean; rad: number; wx?: string }[] = []
  const pad = (360 / v.scale) * 60
  const hitsAirport: Hit[] = []
  const station = l.wx || l.wind || l.temperature || l.spread
  if (l.tracks) {
    c.save()
    for (const track of stormTracks(s.weather.tracks)) {
      const path = track.points.map((p) => project(v, p))
      const { x, y } = path.at(-1)!
      c.beginPath()
      path.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)))
      c.lineWidth = 5
      c.strokeStyle = '#fff'
      c.stroke()
      c.lineWidth = 2.6
      c.strokeStyle = '#86225f'
      c.stroke()
      for (const p of path) circle(c, p.x, p.y, 2.6, '#86225f', 'white', 1)
      const b = box(x, y, 12, 12)
      occ.boxes.push(b)
      rounded(c, x, y, 10, 10, 1, '#86225f', 'white')
      c.font = font(730, 11)
      if (l.labels && occ.use(box(x, y - 14, 64, 14), 1)) label(c, '#' + track.id, x, y - 14, '#701648')
      hits.push({
        box: box(x, y, 24, 24),
        info: { type: 'point', p: track.points.at(-1)! },
        hint:
          'ProbSevere #' +
          track.id +
          ' · last footprint center · ' +
          new Date(track.points.at(-1)!.time).toISOString(),
      })
    }
    c.restore()
  }
  const airports: Airport[] = []
  const detail = labelZoom(zoom, s.density)
  const force = s.focus?.kind === 'airport' ? cat.indexed.get(s.focus.id) : null
  if (force) airports.push(force)
  if (l.airports || s.route.length || station) {
    for (const a of cat.airports) {
      if (force === a || !onMap(v, a, pad)) continue
      const onroute = routedPoint(a)
      const reporting = station && !!obs(a, s.weather)
      if (!onroute && !reporting) {
        if (detail < 5.6 && nationalTier(a.id) < (detail < 4 ? 2 : 1)) continue
        if (!l.airports || (!a.pub && !l.private)) continue
        if ((a.kind === 'H' && !l.heli) || (a.kind === 'C' && !l.water)) continue
        if (!['A', 'H', 'C', 'G', 'U'].includes(a.kind) || (['G', 'U'].includes(a.kind) && !l.private)) continue
        if (
          (detail < 6.2 && (!a.tw || a.rwy < 6500)) ||
          (detail < 7 && !a.tw && a.rwy < 5300) ||
          (detail < 8 && a.rwy < 3100 && !a.tw) ||
          (detail < 9.1 && (!a.pub || a.kind === 'H'))
        )
          continue
      }
      if (!onroute && reporting && zoom < 5 && !a.pub) continue
      airports.push(a)
    }
  }
  for (const a of airports) {
    const sel = mark(a)
    const routed = routedPoint(a)
    const loc = project(v, a)
    const { x, y } = loc
    const metar = station ? obs(a, s.weather) : undefined
    const wx = metar && !stale(metar, s.now) ? metar : undefined
    // A suppressed airport has no painted target. Leave its part of the
    // original to the source index, especially at co-located land/water fields.
    if(isVFR && bg.chartTiles?.native && zoom>=8.75 && !(wideVFR&&l.labels) && !sel && !routed && !wx)continue
    const r = sel
      ? 12.5
      : zoom < 5.6
        ? 5.7
        : zoom < 7.3
          ? 6.2
          : !a.pub || a.kind !== 'A'
            ? 6.4
            : a.tw || a.rwy > 5000
              ? 9.4
              : 7.8
    // Keep the printed map legible across the entire country. Preserve
    // weather station density, planned stops and the selected airport.
    const gap =
      national && l.labels && !station && zoom >= 4 && nationalTier(a.id) < 2
        ? 52
        : zoom < 4.0
          ? 17
          : zoom < 5.6
            ? 19
            : zoom < 6.5
              ? 37
              : zoom < 7.5
                ? 34
                : zoom < 8.5
                  ? 18
                  : zoom < 9.5
                    ? 8
                    : 2
    const bounds = box(x, y, (r + 1) * 2, (r + 1) * 2)
    if (!sel && !routed && !occ.free(bounds, wx ? gap : spacing(gap, s.density))) continue
    occ.boxes.push(sel ? box(x, y, 43, 43) : bounds)
    if (l.wind && wx && wx.dir != null && wx.speed) windBarb(c, x, y, wx.dir, wx.speed, '#203859')
    if (station && !sel && !routed && wx) {
      circle(c, x, y, r + 1, 'white', '#27354954', 1)
      circle(c, x, y, r, l.wx ? catColors[wx.cat] : '#1f4a6d', 'white', 1.2)
      if (l.wx) {
        c.font = font(830, r > 8 ? 11 : 9)
        label(c, wx.cat === 'Unknown' ? '?' : wx.cat[0], x, y + 0.2, 'white', '#09243e', 1.6)
      } else circle(c, x, y, 2, 'white')
    } else {
      if (!isVFR || !isRaster || (wideVFR && l.labels) || sel || routed)
        airportIcon(c, a, x, y, isVFR && !sel ? r * 0.84 : r, sel)
      if (wx && sel && l.wx) circle(c, x + 12, y - 12, 5, catColors[wx.cat], 'white', 1.8)
    }
    if (((l.labels && (!isVFR || wideVFR)) || sel) && (!routed || sel)) {
      labels.push({ p: a, loc, selected: sel, rad: r, wx: wx?.cat })
    }
    const reading = wx ? stationReading(wx, l, !!s.fahrenheit) : ''
    const hint = [
      a.id,
      a.name,
      wx ? wx.cat + ' · ' + wind(wx) : '',
      reading,
      wx ? new Date(wx.ms).toISOString() : '',
    ]
      .filter(Boolean)
      .join(' · ')
    if (reading) {
      c.font = font(760, 11.5)
      const w = Math.ceil(c.measureText(reading).width) + 10
      const separation = sel || routed ? 35 : r + 14
      for (const dy of [separation, -separation]) {
        const b = box(x, y + dy, w, 19)
        if (b.left < 1 || b.right > v.width - 1 || b.top < 0 || b.bottom > v.height || !occ.use(b, 1)) continue
        rounded(c, x, y + dy, w, 19, 1, '#193e5d', 'white')
        label(c, reading, x, y + dy, '#fff', '')
        hitsAirport.push({ box: b, info: { type: 'nav', p: a, tab: 'Weather' }, hint })
        break
      }
    }
    hitsAirport.push({
      box: box(x, y, Math.max(26, r * 2 + 8), Math.max(26, r * 2 + 8)),
      info: { type: 'nav', p: a, tab: wx ? 'Weather' : undefined },
      hint,
    })
  }
  function pointLabel(p: NavPoint, loc: Pixel, selected: boolean, rad: number, wx?: string) {
    const { x, y } = loc
    const apt = 'lid' in p
    const big = apt && (p.tw || p.rwy >= 4500 || zoom < 7)
    const color = !apt ? '#2c4a68' : wx ? '#183350' : pointColor(p)
    const size = selected ? 15 : national && apt ? 11.8 : apt ? (zoom < 6 ? 12.3 : big ? 14 : 12.5) : 11.7
    c.font = font(selected ? 810 : apt ? 760 : 680, size)
    const w = Math.ceil(c.measureText(p.id).width) + (selected ? 20 : 4),
      h = selected ? 26 : size + 2
    const off = rad + (selected ? 14 : 2.5)
    const choices = selected
      ? [
          [x, y - off - h / 2],
          [x + w / 2 + off, y],
          [x, y + off + h / 2],
          [x - w / 2 - off, y],
        ]
      : [
          [x, y + off + h / 2],
          [x + w / 2 + off, y],
          [x - w / 2 - off, y],
          [x, y - off - h / 2],
        ]
    for (const [cx, cy] of choices) {
      const rect = box(cx, cy, w, h)
      if (
        rect.top < 2 ||
        rect.bottom > v.height - 2 ||
        rect.left < 2 ||
        rect.right > v.width - 2 ||
        !occ.use(rect, 1)
      )
        continue
      if (selected) {
        c.save()
        c.shadowColor = '#0a33573a'
        c.shadowBlur = 6
        c.shadowOffsetY = 2
        rounded(c, cx, cy, w, h, 1, '#115cbf', '#fff')
        c.restore()
        label(c, p.id, cx, cy + 0.5, '#fff', '')
      } else if (national && apt) {
        label(c, p.id, cx, cy + 0.3, color, '#fffffff5', 3.6)
      } else if (isRaster && apt) {
        rounded(c, cx, cy, w + 2, h + 1, 1, '#fffffff0')
        label(c, p.id, cx, cy + 0.3, color, '')
      } else label(c, p.id, cx, cy, color, '#ffffffef', 3.8)
      hits.push({
        box: rect,
        info: { type: 'nav', p },
        hint: p.id + ('name' in p ? ' · ' + p.name : ' · ' + p.type),
      })
      return
    }
  }
  if (l.points && s.custom)
    for (const p of s.custom) {
      if (!onMap(v, p, 15)) continue
      const { x, y } = project(v, p)
      const b = box(x, y, 20, 20)
      if (!occ.use(b, 2)) continue
      c.save()
      c.translate(x, y)
      c.rotate(Math.PI / 4)
      rounded(c, 0, 0, 12, 12, 1, '#f9ad30', '#432805')
      c.restore()
      c.font = font(720, 11)
      if (l.labels && occ.use(box(x, y - 16, c.measureText(p.id).width + 5, 12), 0))
        label(c, p.id, x, y - 16, '#5c2d00')
      hits.push({ box: b, info: { type: 'point', p }, hint: 'User waypoint · ' + p.id + ' · ' + p.name })
    }
  if (l.fuel && s.prices)
    for (const p of s.prices.values()) {
      const a = s.catalog.indexed.get(p.airport),
        q = p.quote
      if (!q || !a || !onMap(v, a, 10)) continue
      const loc = project(v, a)
      const text = a.id + ' · ' + q.currency + ' ' + q.price.toFixed(2) + '/' + (q.unit === 'L' ? 'L' : 'gal')
      c.font = 'bold 11px system-ui'
      const w = Math.ceil(c.measureText(text).width) + 10
      const x = Math.min(v.width - w / 2 - 2, Math.max(w / 2 + 2, loc.x)),
        y = loc.y > 38 ? loc.y - 26 : loc.y + 26
      const b = box(x, y, w, 19)
      if (!occ.use(b, 1)) continue
      rounded(c, x, y, w, 19, 1, '#12483e', '#f5fffa')
      label(c, text, x, y, '#fff', '')
      hits.push({
        box: b,
        info: { type: 'nav', p: a, tab: 'Field' },
        hint: [p.name, q.grade, p.source, new Date(q.observed).toISOString()].join(' · '),
      })
    }
  for (const a of labels) pointLabel(a.p, a.loc, a.selected, a.rad, a.wx)
  function navPoint(p: NavPoint) {
    if (!onMap(v, p, pad)) return
    const loc = project(v, p)
    const { x, y } = loc
    const sel = mark(p) || routedPoint(p),
      r = 'freq' in p ? 8 : 5
    if (!sel && !occ.use(box(x, y, 2 * r, 2 * r), spacing(zoom < 8 ? 30 : 8, s.density))) return
    if (sel) occ.boxes.push(box(x, y, 20, 20))
    navSymbol(c, x, y, p, sel)
    if ((l.labels || sel) && !routedPoint(p)) pointLabel(p, loc, sel, r)
    hits.push({
      box: box(x, y, 19, 19),
      info: { type: 'nav', p },
      hint: p.id + ('name' in p ? ' · ' + p.name : ' · ' + p.type),
    })
  }
  if (l.nav || l.lowways || l.highways || s.route.length || s.focus?.kind === 'nav') {
    for (const p of cat.navs)
      if (((l.nav || l.lowways || l.highways) && zoom >= 6.5) || mark(p) || routedPoint(p)) navPoint(p)
  }
  const standalone=l.flags && zoom>7.7 && (!isVFR || (bg.chartTiles?.native&&zoom<(displayed==='terminal'?11.1:10.3)))
  const allFixes=l.fixes || l.lowways || l.highways || s.route.length || s.focus?.kind === 'fix'
  if (standalone||allFixes) {
    for (const p of allFixes?cat.fixes:standaloneVfr(cat.fixes)) {
      if ('visual' in p || !onMap(v, p, pad)) continue
      if (
        (standalone && p.type==='VFR') ||
        (l.fixes && (zoom >= 10.1 || (zoom > 7.7 && (p.charts || p.type === 'VFR')))) ||
        (zoom >= 8.4 && ((l.lowways && p.charts & 1) || (l.highways && p.charts & 2))) ||
        mark(p) ||
        routedPoint(p)
      )
        navPoint(p)
    }
  }
  // Printed flags and underlined names use the actual sheet pixels in
  // ChartMap. Extra symbols fill gaps at low scales and on vector maps.
  if (l.flags || l.fixes || s.focus || s.route.length) for (const p of chartPoints(cat)) {
    if (!onMap(v,p,Math.max(pad,.085))) continue
    const sel = mark(p), routed=grouped.get(p.id)?.some(w=>w.visual===p.visual)
    if(!sel&&!routed&&(!(l.flags||l.fixes)||zoom<=7.7))continue
    // Do not paint symbols from a known edition over an unrelated VFR
    // fallback unless the pilot explicitly enabled the fixes overlay.
    if(isVFR && !bg.chartTiles?.native && !l.fixes && !sel && !routed)continue
    const ref=referenceOf(p)!
    const actual=isVFR && bg.chartTiles?.native && visibleMark(ref,displayed==='terminal')
    const symbol=actual?flagPosition(actual).coord:p
    const loc=project(v,symbol)
    const {x,y}=loc
    const truePosition=project(v,p)
    const sourceLegible=actual && zoom>=(displayed==='terminal'?11.1:10.3)
    if (sel) {
      // Keep the underlying flag readable. An offset NASR fix retains its own target.
      if(actual) {
        const {panel}=flagPosition(actual)
        const [hx,hy]=actual.head
        const flag=project(v, panel.geo({x:hx,y:hy}))
        const r=Math.max(12,Math.min(90,Math.hypot(x-flag.x,y-flag.y)*.32))
        circle(c,flag.x,flag.y,r,'#ffffff09','#fff',4)
        circle(c,flag.x,flag.y,r,'#ffffff09','#176eb1',2)
      }
      if(!actual||Math.hypot(x-truePosition.x,y-truePosition.y)>7 || ref.code)
        circle(c,truePosition.x,truePosition.y,11,'#ffffff22','#1273ba',2)
    }
    if (sourceLegible && !l.fixes || routed) continue
    const bounds=box(x+4,y-7,15,16)
    if(!sel && !occ.free(bounds,spacing(zoom<9?12:3,s.density)))continue
    c.save()
    c.beginPath()
    c.moveTo(x,y)
    c.lineTo(x,y-15)
    c.lineTo(x+11,y-12)
    c.lineTo(x,y-8)
    c.strokeStyle='white'
    c.lineWidth=4
    c.stroke()
    c.fillStyle='#a1224b'
    c.fill()
    c.lineWidth=1.4
    c.strokeStyle='#a1224b'
    c.stroke()
    c.restore()
    occ.boxes.push(bounds)
    if(!s.quietRoute && (l.labels||sel))pointLabel(p,loc,sel,9)
    hits.push({box:box(x+3,y-6,20,22),info:{type:'nav',p},hint:p.name+' · '+p.type+' · '+p.st})
  }
  if (l.pirep)
    for (const p of s.weather.pirep) {
      if (p.time > s.now || s.now - p.time >= 120 * 60000 || !onMap(v, p)) continue
      const { x, y } = project(v, p)
      const b = box(x, y, 23, 21)
      if (!occ.use(b, 3)) continue
      const color = p.urgent ? '#bf2535' : '#71429c'
      rounded(c, x, y, 22, 20, 5, color, '#fff')
      c.font = font(800, 12)
      label(c, p.urgent ? 'U' : 'P', x, y, 'white', '')
      hits.push({ box: b, info: { type: 'weather', p }, hint: p.id + ' · ' + p.kind + ' · ' + altitudeText(p) })
    }
  const texts = new Set<string>()
  if (s.references && !s.planView) {
    // The optional USGS and dated DOF layers stay subordinate to navigation
    // symbols and airspace. Never add these independent records to the route.
    const gap = spacing(zoom < 10 ? 22 : zoom < 11.5 ? 10 : 3, s.density)
    for (const p of s.references.rows) {
      if (!onMap(v,p)) continue
      const {x,y} = project(v,p)
      const kind = p.source
      const ref = {type:'reference' as const,p}
      const symbol = box(x,y,kind==='print'?22:14,kind==='print'?17:14)
      if(!occ.use(symbol,gap))continue
      let text='',color='',hint=''
      if(p.source==='print'){
        const code=activityCode[p.activity]
        color='#8a275c'
        hint=p.name+' · FAA chart symbol'
        rounded(c,x,y,20,16,1,'#fffffff0',color)
        c.font=font(800,11)
        label(c,code,x,y+.5,color,'')
      }else if(p.source==='dof'){
        color='#64380f'
        hint=p.oas+' · '+p.kind+' · '+p.msl+' ft MSL ('+p.agl+' ft AGL) · DOF snapshot'
        text=p.msl.toLocaleString('en-US')
        c.beginPath()
        c.moveTo(x-5,y+5)
        c.lineTo(x,y-6)
        c.lineTo(x+5,y+5)
        c.closePath()
        c.strokeStyle='#fff'
        c.lineWidth=3
        c.stroke()
        c.fillStyle=color
        c.fill()
        c.fillRect(x-6,y+5,12,1.5)
      }else{
        const water=/Lake|Reservoir|Stream|Bay|Canal|Falls|Harbor|Swamp/.test(p.kind)
        text=p.name
        color=water?'#075d92':'#15534a'
        hint=p.name+' · '+p.kind+' · '+p.st+' · GNIS'
        c.fillStyle='white'
        c.fillRect(x-4,y-4,8,8)
        c.fillStyle=color
        c.fillRect(x-2.5,y-2.5,5,5)
        texts.add(text)
      }
      hits.push({box:symbol,info:ref,hint})
      if(!text||s.quietRoute)continue
      c.font=font(690,11.5)
      const w=c.measureText(text).width+4
      for(const dx of [1,-1]){
        const cx=x+dx*(w/2+9),b=box(cx,y,w,15)
        if(b.left<1||b.right>v.width-1||!occ.use(b,2))continue
        label(c,text,cx,y+.4,color,'#fffffff5',3.4)
        hits.push({box:b,info:ref,hint})
        break
      }
    }
  }
  function place(item: (typeof city)[number]) {
    const { kind, x, y, text, rank } = item
    const water = kind === 'water',
      state = kind === 'state' || kind === 'country',
      peak = kind === 'peak'
    if (texts.has(text) || x < 0 || y < 0 || x > v.width || y > v.height) return
    const big = kind === 'city' && rank <= 7 && zoom >= 7
    if (
      (rank > 11 && zoom < 8 && !state) ||
      (kind === 'town' && rank > 14 && zoom < 10) ||
      (state && zoom < 5.4 && text.length >= 10)
    )
      return
    const fs = state
      ? zoom > 5.6
        ? 15
        : 12.2
      : water
        ? 14
        : big
          ? rank <= 4
            ? 18
            : 15.2
          : kind === 'city'
            ? 13
            : 11.8
    c.font = water ? 'italic 15px Georgia,serif' : font(state ? 650 : big ? 640 : 550, fs)
    const txt = state ? text.toUpperCase() : peak ? '▲ ' + text : text
    const w = c.measureText(txt).width + 3
    const b = box(x, y, w, fs + 2)
    if (!occ.use(b, water ? 9 : big ? 4 : zoom < 6 ? 12 : 8)) return
    texts.add(text)
    label(
      c,
      txt,
      x,
      y,
      state ? '#616877cb' : water ? '#497a93' : big ? '#34434b' : peak ? '#5c7256' : '#526065',
      water ? '#ddf1ff86' : state ? '#ffffffe5' : '#fffefddd',
      big ? 3.7 : 3,
    )
  }
  for (const item of city) if ((item.kind === 'city' && item.rank <= 7) || item.kind === 'state') place(item)
  if (s.selectedZone || l.altitude || l.tfr || l.sigmet || l.airmet)
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i]
      if (
        sameZone(z, s.selectedZone) ||
        l.altitude ||
        z.type === 'tfr' ||
        z.type === 'sigmet' ||
        z.type === 'airmet'
      )
        drawShelf(c, z, v, occ, hits, isRaster, sameZone(z, s.selectedZone) ? s.focus?.point : undefined)
    }
  if (!isRaster && v.zoom >= 6.2 && v.zoom < 11) {
    for (const [x, y, t] of [
      [-122.74, 37.44, 'Pacific Ocean'],
      [-122.6, 36.73, 'Pacific Ocean'],
      [-124, 38.64, 'Pacific Ocean'],
      [-73.3, 39.8, 'Atlantic Ocean'],
      [-80, 27, 'Atlantic Ocean'],
    ] as const) {
      const pt = project(v, { lat: y, lon: x })
      place({ ...pt, kind: 'water', text: t, rank: 2, cap: 0 })
    }
  }
  for (const item of city) place(item)
  if (s.focus?.kind === 'point') {
    const { x, y } = project(v, s.focus.point)
    circle(c, x, y, 10, '#1d68d437', '#ffffff', 2)
    circle(c, x, y, 6, '#135dc6', '#fff', 2)
  }
  if (s.gps) {
    const { x, y } = project(v, s.gps)
    circle(c, x, y, 20, '#1d93ff26', '#288af6aa')
    circle(c, x, y, 7, '#1784fa', '#fff', 3)
  }
  if (s.measure.length) route(c, s.measure, v, true, occ, hits, undefined, s.metric)
  c.restore()
  return [...tags, ...[...hits, ...hitsAirport.reverse()].reverse()]
}
