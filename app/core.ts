import { pages, siteUrl } from './hosting'
import { validPos, distance, bearing, type Coord } from './earth'
export { validPos, RAD, earth, distance, bearing, geodesic, type Coord } from './earth'
import { phaseModel } from './phaseModel'
import { gunzipSync, strFromU8 } from 'fflate'
import { checkpointFix, namedPoints, exactPlacename, type Visual } from './checkpoints'
import releases from './cycles.json'

export function selectCycle(now: number) {
  return releases.filter((c) => Date.parse(c.effective + 'T09:01:00Z') <= now).at(-1) || releases[0]
}
export const cycle = selectCycle(Date.now())
export const cycleStart = Date.parse(cycle.effective + 'T09:01:00Z')
export type Airport = Coord & {
  id: string
  lid: string
  name: string
  city: string
  st: string
  elev: number | null
  kind: string
  pub: boolean
  tw: boolean
  rwy: number
  dirs: number[]
}
export type RunEnd = {
  id: string
  hdg: number | null
  p: [number | null, number | null]
  ils: string
  pattern: string
  vgsi: string
  light: string
  displaced: number | null
  lda: number | null
  loc: [string, string, string] | null
}
export type Runway = {
  id: string
  length: number
  width: number | null
  surface: string
  light: string
  ends: RunEnd[]
}
export type Freq = [string, string, string, string, string]
export type Plate = [string, string, string]
export type Details = {
  fuel: string
  artcc: string
  fss: string
  tpa: number | null
  sectional: string
  r: Runway[]
  f: Freq[]
  plates: Plate[]
  awos: string
  hours: string
  services: string
}
export type Navaid = Coord & {
  id: string
  type: string
  name: string
  st: string
  freq: string
  channel: string
  status: string
}
export type Fix = Coord & { id: string; type: string; st: string; charts: number }
export type NavPoint = Airport | Navaid | Fix | Visual
export type Waypoint = Coord & {
  id: string
  name: string
  kind: 'airport' | 'nav' | 'fix' | 'point'
  st?: string
  type?: string
  sourceCycle?: string
  via?: string
  note?: string
  uid?: string
  visual?: string
  edition?: string
}
export const gapTypes = [
  'Missing distance',
  'Both endpoints missing',
  'Start missing',
  'End missing',
  'Distance mismatch',
  'Ambiguous endpoints',
] as const
export type AirwayGap = { id: string; a: string; b: string; reason: (typeof gapTypes)[number] }
export type Leg = { id: string; from: NavPoint; to: NavPoint; mea: number | null; moca: number | null }
export type Zone = {
  k: string
  n: string
  s: string
  lo: string
  hi: string
  lx: boolean
  hx: boolean
  ex: boolean
  hours: string
  remarks: string
  agency: string
  id: string
  b: number[]
  pos: number[]
  rings: string[]
  paths?: number[][]
  type: 'class' | 'sua' | 'tfr' | 'sigmet' | 'airmet'
  issued?: number
  from?: number
  to?: number
  forecast?: number
  hazard?: string
  minFt?: number
  maxFt?: number
  lineOnly?: boolean
  phase?: import('./tfr').TfrPhase
  raw?: string
  ref?: string
}
export type Encounter = 'reported' | 'negative' | 'unknown' | 'mixed'
export type Pirep = Coord & {
  id: string
  time: number
  alt: string
  raw: string
  urgent: boolean
  kind: string
  icing: Encounter
  turbulence: Encounter
  phase: 'Climbing' | 'Descending' | ''
}
export type Route = {
  pts: Waypoint[]
  speed: number
  burn: number
  alt: number
  sourceCycle?: string
  reviewedCycle?: string
  savedKey?: string
  savedRev?: string
  note?: string
  departure?: string
  timeSource?: { from: 'active' | 'draft'; revision: string; title?: string }
  profile?: import('./performance').AircraftSelection
  budget?: import('./performance').Budget
  procedures?: import('./procedures').ProcedureNote[]
}
export type SavedRoute = Route & { key: string; name: string; ts: number; incomplete?: true }
export type MeasurePoint = Coord & { id: string }
export type Camera = Coord & { zoom: number }
export type Chart = 'aero' | 'sectional' | 'terminal' | 'low' | 'high' | 'street' | 'aerial'
export type Filters = {
  airports: boolean
  private: boolean
  heli: boolean
  water: boolean
  labels: boolean
  b: boolean
  c: boolean
  d: boolean
  e: boolean
  transition: boolean
  sua: boolean
  altitude: boolean
  nav: boolean
  fixes: boolean
  flags: boolean
  activities: boolean
  obstacles: boolean
  places: boolean
  lowways: boolean
  highways: boolean
  wx: boolean
  wind: boolean
  radar: boolean
  composite: boolean
  satellite: boolean
  lightning: boolean
  tracks: boolean
  temperature: boolean
  spread: boolean
  tfr: boolean
  sigmet: boolean
  airmet: boolean
  pirep: boolean
  terrain: boolean
  city: boolean
  roads: boolean
  grid: boolean
  fuel: boolean
  points: boolean
}
export type OverlayKey = keyof Filters
export const defaultFilters: Filters = {
  airports: true,
  private: false,
  heli: false,
  water: false,
  labels: true,
  b: true,
  c: true,
  d: true,
  e: true,
  transition: false,
  sua: true,
  altitude: true,
  nav: false,
  fixes: false,
  flags: true,
  activities: false,
  obstacles: false,
  places: false,
  lowways: false,
  highways: false,
  wx: false,
  wind: false,
  radar: false,
  composite: false,
  satellite: false,
  lightning: false,
  tracks: false,
  temperature: false,
  spread: false,
  tfr: !pages,
  sigmet: false,
  airmet: false,
  pirep: false,
  terrain: true,
  city: true,
  roads: true,
  grid: false,
  fuel: false,
  points: true,
}
export const charts: Record<Chart, { name: string; server: string; min: number; max: number }> = {
  aero: { name: 'Aeronautical', server: '', min: 2, max: 16 },
  sectional: { name: 'VFR Sectional', server: 'VFR_Sectional', min: 8, max: 12 },
  terminal: { name: 'VFR Terminal', server: 'VFR_Terminal', min: 10, max: 12 },
  low: { name: 'IFR Low', server: 'IFR_AreaLow', min: 7, max: 12 },
  high: { name: 'IFR High', server: 'IFR_High', min: 5, max: 9 },
  aerial: { name: 'Aerial', server: 'USGSImageryOnly', min: 2, max: 16 },
  street: { name: 'Street', server: '', min: 2, max: 16 },
}
import { states } from './states'
export { states }
export const facilityKind: Record<string, string> = {
  A: 'Airport',
  H: 'Heliport',
  C: 'Seaplane base',
  U: 'Ultralight',
  G: 'Gliderport',
  B: 'Balloonport',
}
export const classNames: Record<string, string> = {
  B: 'Class B',
  C: 'Class C',
  D: 'Class D',
  E2: 'Class E surface',
  E3: 'Class E extension',
  E4: 'Class E extension',
  E5: 'Class E transition',
  E6: 'Class E en route',
  E7: 'Class E offshore',
}
export const specialNames: Record<string, string> = {
  P: 'Prohibited',
  R: 'Restricted',
  MOA: 'Military operations area',
  A: 'Alert area',
  W: 'Warning area',
  D: 'Danger area',
}
export const zoneName = (z: Zone) =>
  z.type === 'sua'
    ? specialNames[z.k] || z.k
    : z.type === 'class'
      ? classNames[z.k] || z.k
      : z.type === 'sigmet'
        ? 'SIGMET'
        : z.type === 'airmet'
          ? 'G-AIRMET'
          : 'TFR'
export const freqUse = (k: string) => {
  if (k.startsWith('CD')) return 'Clearance'
  if (k.startsWith('LCL')) return 'Tower'
  if (k.startsWith('GND')) return 'Ground'
  if (k.startsWith('APCH')) return k.includes('DEP') ? 'Approach / Departure' : 'Approach'
  if (k.startsWith('DEP')) return 'Departure'
  if (k.endsWith('ASOS')) return 'ASOS'
  if (k.includes('AWOS')) return k.slice(k.indexOf('AWOS'))
  if (k.startsWith('D-ATIS')) return 'D-ATIS'
  if (k.startsWith('ATIS')) return 'ATIS'
  return k
}
export const freqOrder = (f: Freq) => {
  const k = freqUse(f[0])
  const rank = [
    'Tower',
    'CTAF',
    'Ground',
    'ATIS',
    'D-ATIS',
    'ASOS',
    'AWOS',
    'Clearance',
    'UNICOM',
    'Approach',
    'Departure',
    'Approach / Departure',
  ].findIndex((a) => k === a || k.startsWith(a + '-'))
  return (rank === -1 ? 15 : rank) + (Number(f[1]) > 137 ? 25 : 0) + (Number(f[1]) < 118 ? 20 : 0)
}
export const fmtFreq = (s: string) => (/^\d{3}\.\d{1,3}$/.test(s) && Number(s) < 400 ? Number(s).toFixed(3) : s)
export const fuelNames = (s: string) =>
  s
    .split(',')
    .filter(Boolean)
    .map((k) => k.replace(/^A/, 'Jet A').replace(/^Jet A1/, 'Jet A-1'))
    .join(', ')
export const surfaceNames: Record<string, string> = {
  ASPH: 'Asphalt',
  CONC: 'Concrete',
  TURF: 'Turf',
  WATER: 'Water',
  GRVL: 'Gravel',
  DIRT: 'Dirt',
  GRASS: 'Grass',
  SNOW: 'Snow',
  SAND: 'Sand',
  ALUM: 'Aluminum',
  TRTD: 'Treated',
  MATS: 'Mats',
  'ASPH-CONC': 'Asphalt / concrete',
  'CONC-ASPH': 'Concrete / asphalt',
}
export const number = (n: number | null | undefined, digits = 0) =>
  n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: digits })
export const deg = (n: number) => String(((Math.round(n) % 360) + 360) % 360).padStart(3, '0') + '°'
export function fmtDms(n: number, fine = false) {
  // Round once before splitting, so 59.9995″ carries to the next minute.
  const scale = fine ? 1000 : 1
  const units = Math.round(Math.abs(n) * 3600 * scale)
  const pad = (v: number) => String(v).padStart(2, '0')
  const deg = Math.floor(units / (3600 * scale))
  const min = Math.floor(units / (60 * scale)) % 60
  const sec = (units % (60 * scale)) / scale
  return deg + '°' + pad(min) + '′' + (fine ? sec.toFixed(3).padStart(6, '0') : pad(sec)) + '″'
}
export const coords = (p: Coord, n = 4, dms = false) =>
  dms
    ? fmtDms(p.lat, n >= 6) + (p.lat >= 0 ? 'N' : 'S') + '  ' + fmtDms(p.lon, n >= 6) + (p.lon < 0 ? 'W' : 'E')
    : Math.abs(p.lat).toFixed(n) +
      '°' +
      (p.lat >= 0 ? 'N' : 'S') +
      '  ' +
      Math.abs(p.lon).toFixed(n) +
      '°' +
      (p.lon < 0 ? 'W' : 'E')
export const zTime = (n: number, day = false) =>
  Number.isFinite(n)
    ? (day
        ? new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) + ' · '
        : '') +
      new Date(n).toISOString().slice(11, 16) +
      'Z'
    : '—'
export const age = (ms: number, now = Date.now()) => {
  let m = Math.max(0, Math.round((now - ms) / 60000))
  return m === 0
    ? 'Just now'
    : m < 60
      ? m + ' min ago'
      : m < 1440
        ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm ago'
        : Math.floor(m / 1440) + 'd ago'
}
export const duration = (h: number) =>
  Math.floor(Math.round(h * 60) / 60) + 'h ' + String(Math.round(h * 60) % 60).padStart(2, '0') + 'm'
export function routeLength(pts: Coord[]) {
  return pts.reduce((v, p, i) => (i ? v + distance(pts[i - 1], p) : 0), 0)
}
export function toWay(p: NavPoint): Waypoint {
  return {
    lat: p.lat,
    lon: p.lon,
    id: p.id,
    st: p.st,
    type: 'type' in p ? p.type : 'Airport',
    sourceCycle: cycle.plateCycle,
    name: 'name' in p ? p.name : p.type + ' fix',
    kind:
      'lid' in p
        ? 'airport'
        : 'freq' in p
          ? 'nav'
          : 'visual' in p && p.type === 'Visual checkpoint'
            ? 'point'
            : 'fix',
    ...('visual' in p ? { visual: p.visual, edition: p.edition } : {}),
  }
}
export function pointWay(p: Coord): Waypoint {
  // A keyboard nudge can be smaller than .001°. Keep simple identifiers
  // short and use the same six-decimal resolution as the edit preview for
  // fine or dragged points. The numerical coordinates are never rounded.
  const digits = +p.lat.toFixed(3) === p.lat && +p.lon.toFixed(3) === p.lon ? 3 : 6
  return {
    id: Math.abs(p.lat).toFixed(digits) + 'N ' + Math.abs(p.lon).toFixed(digits) + 'W',
    lat: p.lat,
    lon: p.lon,
    name: 'Map point',
    kind: 'point',
  }
}
// Airport labels at continental scales are chosen first for geographic coverage.
// Use the same score to order otherwise identical city search results.
const hubs = new Set(
  'KLAX KSFO KSEA KPHX KDEN KDFW KORD KATL KMIA KJFK KBOS KMSP KIAH KSLC KDTW KIAD KSTL KPDX KCLT KLAS'.split(
    ' ',
  ),
)
const regional = new Set(
  'KSAN KABQ KAUS KMCI KOKC KCVG KMEM KPHL KBWI KMCO KBOI KGEG KBIL KBIS KFAR KRAP KSUX KOMA KDSM KMSN KMKE KIND KCLE KBNA KCMH KBUF KPIT KRDU KCHS KJAX KMSY KTLH KTPA KLIT KELP KICT KSAT KAMA KTUL KMOB KHSV KBHM KORF KRNO KSMF KFAT KBDL KBGR KPWM KBTV KALB KGRR KCRW KJAC KBZN KFSD KDLH KROC KRIC KSYR KMHT KPVD KPSP KCPR KSHV KJAN KGRB KCRP KSDF KTUS KMAF KMLI KCAE KMYR KFLG KPNS KMSO KIDA KAVL KLEX KGJT KFCA KLRD KSGF KMDT KTYS KROA'.split(
    ' ',
  ),
)
export const nationalTier = (id: string) => (hubs.has(id) ? 2 : regional.has(id) ? 1 : 0)
export function airportRank(a: Airport) {
  return (
    (a.kind === 'A' ? 20000 : 0) +
    (a.pub ? 30000 : 0) +
    (a.tw ? 12000 : 0) +
    Math.min(12500, a.rwy) +
    (a.dirs.length - 1) * 300 +
    nationalTier(a.id) * 10000
  )
}
export function near<T extends Coord>(arr: T[], p: Coord, limit = 12, filter?: (v: T) => boolean) {
  return arr
    .filter((a) => !filter || filter(a))
    .map((a) => ({ a, d: distance(p, a) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
}
export function unpack(raw: Uint8Array) {
  return strFromU8(raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw)
}
const files = new Map<string, Promise<unknown>>()
export function bundle<T>(key: string): Promise<T> {
  if (!files.has(key))
    files.set(
      key,
      fetch(siteUrl('aero/') + cycle.plateCycle + '/' + key + '.bin')
        .then(async (r) => {
          if (!r.ok) throw Error(r.statusText)
          if (r.headers.get('Content-Type')?.includes('application/json')) return await r.json()
          return JSON.parse(unpack(new Uint8Array(await r.arrayBuffer())))
        })
        .catch((e) => {
          files.delete(key)
          throw e
        }),
    )
  return files.get(key) as Promise<T>
}
export async function detail(a: Airport) {
  const block = await bundle<Record<string, Details>>(a.st)
  const d = block[a.id]
  if (!d) throw Error('Airport data missing')
  d.f.sort((a, b) => freqOrder(a) - freqOrder(b))
  d.r.sort((a, b) => b.length - a.length)
  return d
}
export class Catalog {
  constructor(private load: typeof bundle = bundle) {}
  airports: Airport[] = []
  navs: Navaid[] = []
  fixes: Fix[] = []
  ways: Leg[] = []
  zones: Zone[] = []
  indexed = new Map<string, Airport>()
  navIndex = new Map<string, Navaid>()
  navMatches = new Map<string, Navaid[]>()
  airways = new Map<string, Leg[]>()
  airwayGaps: AirwayGap[] = []
  exact(id: string) {
    const apt = this.indexed.get(id),
      fix = this.fixIndex.get(id)
    return [...(apt ? [apt] : []), ...(this.navMatches.get(id) ?? []), ...(fix ? [fix] : [])]
  }
  fixIndex = new Map<string, Fix>()
  labels = new Map<NavPoint, string>()
  extensions: Set<string> = new Set()
  pending: Record<string, Promise<void> | undefined> = {}
  async base() {
    const a = await this.load<Airport[]>('airports')
    this.airports = a.sort((x, y) => airportRank(y) - airportRank(x))
    for (const p of a) {
      this.indexed.set(p.id, p)
      this.indexed.set(p.lid, p)
      this.labels.set(p, (p.name + ' ' + p.city + ' ' + p.st + ' ' + states[p.st]).toUpperCase())
    }
  }
  async add(key: string): Promise<void> {
    if (this.extensions.has(key)) return
    if (this.pending[key]) return this.pending[key]
    const fn = async () => {
      if (key === 'navaids') {
        this.navs = await this.load<Navaid[]>(key)
        this.navMatches.clear()
        for (const p of this.navs) {
          const list = this.navMatches.get(p.id) || []
          list.push(p)
          this.navMatches.set(p.id, list)
          if (!this.navIndex.has(p.id) || p.type.includes('VOR')) this.navIndex.set(p.id, p)
          this.labels.set(p, (p.name + ' ' + p.type + ' ' + p.st).toUpperCase())
        }
      } else if (key === 'fixes') {
        const rows = await this.load<[string, number, number, string, string, number][]>(key)
        this.fixes = rows.map(([id, lat, lon, type, st, charts]) =>
          checkpointFix({ id, lat, lon, type, st, charts }),
        )
        for (const p of this.fixes) this.fixIndex.set(p.id, p)
      } else if (key === 'airways') {
        await Promise.all([this.add('navaids'), this.add('fixes')])
        const rows =
          await this.load<[string, string, string, number | null, number | null, number | null][]>(key)
        // A duplicate navaid ID alone never identifies an airway endpoint.
        this.airways.clear()
        this.airwayGaps = []
        const pts = (id: string) => this.exact(id).filter((p) => !('lid' in p))
        this.ways = rows.flatMap(([id, a, b, mea, moca, dist]) => {
          const reject = (reason: AirwayGap['reason']) => {
            this.airwayGaps.push({ id, a, b, reason })
            return []
          }
          if (!dist || dist < 0) return reject('Missing distance')
          const starts = pts(a),
            ends = pts(b)
          if (!starts.length && !ends.length) return reject('Both endpoints missing')
          if (!starts.length) return reject('Start missing')
          if (!ends.length) return reject('End missing')
          const pairs = starts
            .flatMap((from) => ends.map((to) => ({ id, from, to, mea, moca })))
            .filter(({ from, to }) => Math.abs(distance(from, to) - dist) <= Math.max(2, dist * 0.08))
          if (pairs.length !== 1) return reject(pairs.length ? 'Ambiguous endpoints' : 'Distance mismatch')
          const list = this.airways.get(id) || []
          list.push(...pairs)
          this.airways.set(id, list)
          return pairs
        })
      } else {
        const items = await this.load<Zone[]>(key)
        items.forEach((z) => (z.type = key === 'sua' ? 'sua' : 'class'))
        this.zones = this.zones.concat(items)
      }
      this.extensions.add(key)
    }
    this.pending[key] = fn().finally(() => {
      delete this.pending[key]
    })
    return this.pending[key]!
  }
  find(q: string, limit = 18, onlyAirports = false): NavPoint[] {
    const input = q.trim().replace(/\s+/g, ' ').toUpperCase()
    if (!input) return []
    const terms = input.split(/[\s,]+/).filter(Boolean)
    const nameMatch = !onlyAirports && exactPlacename(input)
    const ranked: { p: NavPoint; rank: number }[] = onlyAirports
      ? []
      : namedPoints(this, input, limit).map((p) => ({ p, rank: nameMatch ? 1 : 5.3 }))
    for (const [p, s] of this.labels) {
      const apt = 'lid' in p
      if (!apt && onlyAirports) continue
      const rank =
        p.id === input || (apt && p.lid === input)
          ? 0
          : p.id.startsWith(input) || (apt && p.lid.startsWith(input))
            ? 3
            : s.startsWith(input)
              ? 5
              : terms.length && terms.every((t) => s.includes(t))
                ? 8
                : 1000
      if (rank < 1000) ranked.push({ p, rank: rank + (apt ? 0 : 0.2) })
    }
    if (!onlyAirports && input.length <= 5 && /^[A-Z0-9]+$/.test(input)) {
      let count = 0
      const exact = this.fixIndex.get(input)
      if (exact) ranked.push({ p: exact, rank: 0.4 })
      if (input.length >= 2 && input.length < 5)
        for (const p of this.fixes) {
          if (p.id !== input && p.id.startsWith(input)) {
            ranked.push({ p, rank: 5.5 })
            if (++count >= limit) break
          }
        }
    }
    return ranked
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map((r) => r.p)
  }
}
// Decode only a visible or inspected shape. Flat [lon,lat,...] coordinates
// preserve holes using the even-odd fill rule on the combined polygon path.
export function rings(z: Zone) {
  if (z.paths) return z.paths
  z.paths = z.rings.map((s) => {
    const a: number[] = []
    let pos = 0,
      x = 0,
      y = 0
    function next() {
      let v = 0,
        shift = 0,
        c
      do {
        c = s.charCodeAt(pos++) - 63
        v |= (c & 31) << shift
        shift += 5
      } while (c >= 32)
      return v & 1 ? ~(v >> 1) : v >> 1
    }
    while (pos < s.length) {
      x += next()
      y += next()
      a.push(x / 1e5, y / 1e5)
    }
    return a
  })
  return z.paths
}
export function contains(z: Zone, p: Coord) {
  if (z.lineOnly) return false
  const [x, y, X, Y] = z.b
  if (p.lon < x || p.lon > X || p.lat < y || p.lat > Y) return false
  let inside = false
  for (const a of rings(z)) {
    for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
      if (
        a[i + 1] > p.lat !== a[j + 1] > p.lat &&
        p.lon < ((a[j] - a[i]) * (p.lat - a[i + 1])) / (a[j + 1] - a[i + 1]) + a[i]
      )
        inside = !inside
    }
  }
  return inside
}
export function zoneEnabled(z: Zone, l: Filters) {
  if (z.type !== 'class') return l[z.type]
  return z.k === 'B'
    ? l.b
    : z.k === 'C'
      ? l.c
      : z.k === 'D'
        ? l.d
        : ['E5', 'E6', 'E7'].includes(z.k)
          ? l.transition
          : l.e
}
export function zoneStyle(z: Zone) {
  if (z.type === 'tfr')
    return {
      color: '#bf212f',
      width: 2.4,
      dash:
        z.phase === 'Upcoming' || z.phase === 'Between windows'
          ? [9, 5]
          : z.phase === 'In published window'
            ? []
            : [3, 3],
      fill: z.phase === 'In published window' ? 0.13 : 0.055,
    }
  if (z.type === 'airmet') return { color: '#5b36a6', width: 2, dash: [9, 4, 2, 4], fill: 0.07 }
  if (z.type === 'sigmet') return { color: '#b4480d', width: 2, dash: [8, 4], fill: 0.1 }
  if (z.type === 'sua') {
    const moa = ['MOA', 'A'].includes(z.k)
    return { color: moa ? '#aa4379' : '#485091', width: 1.55, dash: [9, 3, 2, 3], fill: 0.054 }
  }
  if (z.k === 'B') return { color: '#1955b3', width: 2.2, dash: [], fill: 0.044 }
  if (z.k === 'C') return { color: '#b22b84', width: 2.1, dash: [], fill: 0.04 }
  if (z.k === 'D') return { color: '#2365b5', width: 1.75, dash: [6, 5], fill: 0.025 }
  if (['E2', 'E3', 'E4'].includes(z.k)) return { color: '#c23a89', width: 1.55, dash: [5, 4], fill: 0.016 }
  return { color: z.lo === '1200 AGL' ? '#4771ba' : '#c34591', width: 3.7, dash: [], fill: 0.012 }
}
export function compactAlt(a: string) {
  if (a === 'SFC') return 'SFC'
  if (!a.endsWith(' MSL') || parseInt(a) % 100) return ''
  return String(parseInt(a) / 100)
}
export function altFmt(a: string) {
  return a.replace(/^(\d+) (MSL|AGL)/, (_, n, u) => number(+n) + ' ft ' + u)
}
export const cycleEnd = Date.parse(cycle.next + 'T09:01:00Z')
export const notams = 'https://notams.aim.faa.gov/notamSearch/'
export const tfrLink = 'https://tfr.faa.gov/tfr3/'
export const plateLink = (file: string) =>
  'https://aeronav.faa.gov/d-tpp/' + cycle.plateCycle + '/' + encodeURIComponent(file)
export const chartGuide = 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/aero_guide/'
export const planLimit = 75
export const pointGap = 0.01
export const bounds = {
  speed: { label: 'Groundspeed', unit: 'kt', min: 1, max: 1000, step: 1 },
  burn: { label: 'Fuel burn', unit: 'gph', min: 0.1, max: 9999, step: 0.1 },
  alt: { label: 'Altitude', unit: 'ft', min: 1, max: 60000, step: 1 },
}
export function paramError(raw: string, min: number, max: number) {
  if (!raw.trim()) return 'Enter a value'
  if (!/^\d*\.?\d+$/.test(raw.trim()) || !Number.isFinite(Number(raw))) return 'Use a positive number'
  if (Number(raw) < min || Number(raw) > max) return 'Out of range'
  return ''
}
export function pointError(pts: Waypoint[], minimum = 0): string {
  if (!Array.isArray(pts) || pts.length < minimum) return 'Choose at least ' + minimum + ' points.'
  if (pts.length > planLimit)
    return (
      pts.length +
      ' points · ' +
      (pts.length - planLimit) +
      ' over the ' +
      planLimit +
      '-point limit. Shorten the entry.'
    )
  for (const [i, p] of pts.entries()) {
    if (
      !validPos(p) ||
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      typeof p.name !== 'string' ||
      !['airport', 'nav', 'fix', 'point'].includes(p.kind)
    )
      return 'Point ' + (i + 1) + ' is invalid or outside coverage.'
    if (i && distance(pts[i - 1], p) < pointGap) {
      const pair = 'Points ' + i + ' and ' + (i + 1)
      if (pts[i - 1].lat === p.lat && pts[i - 1].lon === p.lon)
        return pair + ' coincide (' + p.id + '). Course undefined. Merge duplicates or cancel.'
      return pair + ' are less than ' + pointGap + ' NM apart. Increase spacing or cancel.'
    }
  }
  return ''
}
export function routeError(route: Route, minimum = 0) {
  if (!route) return 'Missing plan.'
  for (const key of Object.keys(bounds) as Array<keyof typeof bounds>) {
    const b = bounds[key]
    if (typeof route[key] !== 'number' || paramError(String(route[key]), b.min, b.max))
      return b.label + ' must be ' + b.min + '–' + b.max + ' ' + b.unit + '.'
  }
  return pointError(route.pts, minimum)
}
export function routeDefinition(r: Route) {
  const legs = r.pts.slice(1).map((b, j) => {
    const a = r.pts[j]
    const nm = distance(a, b)
    return { nm, course: nm < pointGap ? undefined : bearing(a, b) }
  })
  const nm = legs.reduce((sum, l) => sum + l.nm, 0)
  const mode = r.profile?.aircraft.modes[r.profile.power]
  return { nm, legs, mode, model: phaseModel(r, legs, nm, mode) }
}
export function gpxtxt(route: Route) {
  const problem = routeError(route, 2)
  if (problem) throw Error(problem)
  const { model } = routeDefinition(route)
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Skyfoil" xmlns="http://www.topografix.com/GPX/1/1"><rte><name>' +
    escape(route.pts.map((p) => p.id).join(' - ')) +
    '</name><desc>Study route only. Not for navigation. ' +
    escape([model.name, model.warning, model.assumptions].filter(Boolean).join(' · ')) +
    '</desc>\n' +
    route.pts
      .map(
        (p) =>
          '<rtept lat="' +
          p.lat +
          '" lon="' +
          p.lon +
          '"><name>' +
          escape(p.id) +
          '</name><desc>' +
          escape(p.name) +
          '</desc></rtept>',
      )
      .join('\n') +
    '\n</rte></gpx>'
  )
}
