import { pages } from './hosting'
import { framesFromDimension, readImagery } from './imagery'
import type { StormFrame } from './stormHistory'
import { parseGAirmets } from './gairmet'
import {
  readCeiling,
  readVisibility,
  visibilityText,
  encounter,
  pirepKind,
  pilotAltitude,
  type CeilingState,
  type Visibility,
} from './reportFields'
import {
  type Coord,
  type Zone,
  type Pirep,
  validPos,
  deg,
  distance,
  unpack,
  number,
  near,
  tfrLink,
} from './core'
export type Category = 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'Unknown'
export const catColors: Record<Category, string> = {
  VFR: '#0a915d',
  MVFR: '#216ed7',
  IFR: '#d33042',
  LIFR: '#b126a6',
  Unknown: '#6d7886',
}
export type Metar = Coord & {
  stationReceived?: number
  id: string
  ms: number
  cat: Category
  raw: string
  temp: number | null
  dew: number | null
  dir: number | null
  speed: number | null
  gust: number | null
  vis: string
  visibility: Visibility
  ceilingState: CeilingState
  alt: number | null
  wx: string
  clouds: [string, number | null][]
  ceil: number | null
}
export type Taf = { provider?:'NWS'; received?:number; location?: Coord; id: string; ms: number; from: number; to: number; raw: string }
export type Notice = {
  notam_id: string
  description: string
  type: string
  state: string
  facility: string
  mod_abs_time: string
}
export type Weather = {
  metar: Record<string, Metar>
  taf: Record<string, Taf>
  sigmet: Zone[]
  airmet: Zone[]
  tfr: Zone[]
  pirep: Pirep[]
  notices: Notice[]
  radar: number[]
  composite: number[]
  satellite: number[]
  lightning: number[]
  tracks: StormFrame[]
}
export type Product = keyof Weather
export type Status = Partial<
  Record<Product, { busy: boolean; error: boolean; time: number; failedAt?: number; partial?: boolean }>
>
export function emptyWx(): Weather {
  return {
    metar: {},
    taf: {},
    sigmet: [],
    airmet: [],
    tfr: [],
    pirep: [],
    notices: [],
    radar: [],
    composite: [],
    satellite: [],
    lightning: [],
    tracks: [],
  }
}
export function csv(line: string) {
  const cells: string[] = []
  let j = 0,
    delim = false,
    quoted = false
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === '"') {
      if (delim && line[i + 1] === '"') i++
      else delim = !delim
      quoted = true
    }
    if (i === line.length || (!delim && line[i] === ',')) {
      const v = line.slice(j, i)
      cells.push(quoted ? v.replace(/^"|"$/g, '').replace(/""/g, '"') : v)
      j = i + 1
      quoted = false
    }
  }
  return cells
}
function globalPosition(lon: number, lat: number) {
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90
}
function num(s: string) {
  return s?.trim() && Number.isFinite(+s) ? +s : null
}
export function parseMetars(data: string) {
  const result: Record<string, Metar> = {}
  const lines = data.trim().split(/\r?\n/)
  const keys = csv(lines.shift() || '')
  const ix = (k: string) => keys.indexOf(k)
  if (
    ['raw_text', 'station_id', 'flight_category', 'observation_time', 'latitude', 'longitude'].some(
      (k) => ix(k) < 0,
    )
  )
    throw Error('METAR format')
  const start = ix('sky_cover')
  let validRows = 0
  for (const line of lines) {
    if (!line) continue
    const row = csv(line)
    const v = (k: string) => row[ix(k)] || ''
    const id = v('station_id'),
      ms = Date.parse(v('observation_time')),
      lat = +v('latitude'),
      lon = +v('longitude')
    if (
      !id ||
      !v('raw_text').trim() ||
      !Number.isFinite(ms) ||
      !v('latitude').trim() ||
      !v('longitude').trim() ||
      !globalPosition(lon, lat)
    )
      continue
    validRows++
    if (!validPos({ lat, lon }) || result[id]?.ms >= ms) continue
    const cat = v('flight_category')
    const clouds: [string, number | null][] = []
    for (let j = start; j >= 0 && keys[j] === 'sky_cover'; j += 2)
      if (row[j]) clouds.push([row[j], num(row[j + 1])])
    const raw = v('raw_text')
    const ceiling = readCeiling(raw, clouds, num(v('vert_vis_ft')))
    const visibility = readVisibility(raw, v('visibility_statute_mi'))
    const d = num(v('wind_dir_degrees'))
    result[id] = {
      id,
      ms,
      lat,
      lon,
      raw,
      cat: Object.hasOwn(catColors, cat) ? (cat as Category) : 'Unknown',
      temp: num(v('temp_c')),
      dew: num(v('dewpoint_c')),
      dir: /(?:^|\s)VRB\d+/.test(raw.split(/\sRMK\b/)[0]) ? null : d,
      speed: num(v('wind_speed_kt')),
      gust: num(v('wind_gust_kt')),
      vis: visibilityText(visibility),
      visibility,
      alt: num(v('altim_in_hg')),
      wx: v('wx_string'),
      clouds,
      ...ceiling,
    }
  }
  if (lines.some(Boolean) && !validRows) throw Error('Unreadable observations')
  return result
}
export function parseTafs(data: string) {
  const out: Record<string, Taf> = {}
  if (!data.includes('<TAF>')) {
    if (/<data\b[^>]*num_results="0"/.test(data)) return out
    throw Error('TAF format')
  }
  for (const part of data.split('<TAF>').slice(1)) {
    // Only the issue header and original TAF are used, never modelled forecasts.
    const header = part.slice(0, part.indexOf('<forecast>') === -1 ? part.length : part.indexOf('<forecast>'))
    const value = (name: string) => header.split('<' + name + '>')[1]?.split('</' + name + '>')[0] || ''
    const id = value('station_id')
    const location = { lat: +value('latitude'), lon: +value('longitude') }
    if (!validPos(location)) continue
    const ms = Date.parse(value('issue_time'))
    if (!id || out[id]?.ms >= ms || !Number.isFinite(ms)) continue
    out[id] = {
      id,
      ms,
      location,
      from: Date.parse(value('valid_time_from')),
      to: Date.parse(value('valid_time_to')),
      raw: value('raw_text')
        .replace(/^<!\[CDATA\[|\]\]>$/g, '')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .trim(),
    }
  }
  if (!Object.keys(out).length) throw Error('No forecasts')
  return out
}
export function parsePireps(data: string): Pirep[] {
  const [header, ...lines] = data.trim().split(/\r?\n/)
  const keys = csv(header)
  if (['report_type', 'observation_time', 'latitude', 'longitude', 'raw_text'].some((k) => !keys.includes(k)))
    throw Error('PIREP format')
  let readable = 0
  const out: Pirep[] = []
  for (const line of lines) {
    const r = csv(line),
      v = (k: string) => r[keys.indexOf(k)] || ''
    if (!v('report_type') || !v('raw_text').trim()) continue
    if (v('bad_location') === 'TRUE') {
      readable++
      continue
    }
    const lat = +v('latitude'),
      lon = +v('longitude'),
      time = Date.parse(v('observation_time'))
    if (!v('latitude').trim() || !v('longitude').trim() || !globalPosition(lon, lat) || !Number.isFinite(time))
      continue
    readable++
    if (!v('report_type').includes('PIREP') || !validPos({ lat, lon })) continue
    const raw = v('raw_text')
    const all = (k: string) => keys.flatMap((name, i) => (name === k && r[i] ? [r[i]] : []))
    const turbulence = encounter(raw, 'TB', all('turbulence_intensity'))
    const icing = encounter(raw, 'IC', all('icing_intensity'))
    out.push({
      id: v('report_type'),
      lat,
      lon,
      time,
      raw,
      ...pilotAltitude(raw, v('altitude_ft_msl'), v('no_flt_lvl') === 'TRUE'),
      urgent: /urgent/i.test(v('report_type')) || /\bUUA\b/.test(raw),
      icing,
      turbulence,
      kind: pirepKind(turbulence, icing),
    })
  }
  if (lines.some(Boolean) && !readable) throw Error('Unreadable aircraft reports')
  return out.sort((a, b) => b.time - a.time)
}
export function geometry(paths: number[][], v: Partial<Zone>): Zone {
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (const ring of paths)
    for (let i = 0; i < ring.length; i += 2) {
      b[0] = Math.min(b[0], ring[i])
      b[2] = Math.max(b[2], ring[i])
      b[1] = Math.min(b[1], ring[i + 1])
      b[3] = Math.max(b[3], ring[i + 1])
    }
  return {
    ...{
      k: 'TFR',
      n: '',
      s: '',
      lo: 'See notice',
      hi: 'See notice',
      lx: false,
      hx: false,
      ex: false,
      hours: '',
      remarks: '',
      agency: '',
      id: '',
      b,
      pos: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2],
      rings: [],
      paths,
      type: 'tfr' as const,
    },
    ...v,
  }
}
export function parseTfr(input: string) {
  const features = JSON.parse(input).features
  if (!Array.isArray(features)) throw Error('TFR format')
  const out: Zone[] = []
  for (const { properties: p, geometry: g } of features) {
    if (!g) continue
    if (!['Polygon', 'MultiPolygon'].includes(g.type) || !Array.isArray(g.coordinates) || !g.coordinates.length)
      throw Error('TFR geometry format')
    const id = String(p?.NOTAM_KEY || '').split('-')[0]
    if (!/^\d\/\d{4}$/.test(id)) throw Error('TFR identifier format')
    for (const polygon of g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) {
      if (
        !Array.isArray(polygon) ||
        !polygon.length ||
        polygon.some(
          (ring) =>
            !Array.isArray(ring) ||
            ring.length < 3 ||
            ring.some((p) => !Array.isArray(p) || !globalPosition(p[0], p[1])),
        )
      )
        throw Error('TFR ring format')
      const rings = polygon.map((ps: number[][]) => ps.flatMap((x) => x.slice(0, 2)))
      const z = geometry(rings, {
        k: p.LEGAL || 'TFR',
        n: p.TITLE,
        id,
        agency: p.CNS_LOCATION_ID,
        ref: tfrLink + '?page=detail_' + id.replace('/', '_'),
        remarks:
          'Published boundary. May be scheduled for a future time. Verify the text of FDC ' +
          id +
          ' for vertical limits, effective times and exclusions.',
      })
      if (z.b[3] >= 23 && z.b[1] < 51 && z.b[2] > -128 && z.b[0] < -65) out.push(z)
    }
  }
  return out
}
function readSigmets(input: string) {
  const data = JSON.parse(input)
  if (!Array.isArray(data)) throw Error('SIGMET format')
  const out: Zone[] = []
  let validShapes = 0
  for (const x of data) {
    // The AWC JSON cache uses a flat list for AREA and one list per
    // independent boundary for AREAS. Never join separate regions.
    const areas: Coord[][] = x?.geom === 'AREAS' ? x.coords : [x?.coords]
    if (!Array.isArray(areas)) continue
    for (const [part, coords] of areas.entries()) {
      if (
        !Array.isArray(coords) ||
        coords.length < 3 ||
        !coords.every((p) => p && globalPosition(p.lon, p.lat))
      )
        continue
      validShapes++
      const pts = coords.map((p) => p.lon)
      const left = Math.min(...pts),
        right = Math.max(...pts)
      if (
        right - left > 180 ||
        right < -132 ||
        left > -59 ||
        coords.every((p) => p.lat < 20) ||
        coords.every((p) => p.lat > 53)
      )
        continue
      const lo = x.base === 0 ? 'SFC' : x.base != null ? number(x.base) + ' ft' : 'See text'
      const hi = x.top != null ? number(x.top) + ' ft' : 'See text'
      out.push(
        geometry([coords.flatMap((p: Coord) => [p.lon, p.lat])], {
          type: 'sigmet',
          issued: Date.parse(x.issueTime),
          from: Number(x.validTimeFrom) * 1000,
          to: Number(x.validTimeTo) * 1000,
          minFt: x.base ?? undefined,
          maxFt: x.top ?? undefined,
          hazard: x.hazard,
          lo,
          hi,
          n:
            ((x.hazard || 'SIGMET') + ' ' + (x.seriesId || '')).trim() +
            (areas.length > 1 ? ' · area ' + (part + 1) + ' of ' + areas.length : ''),
          k: 'SIGMET',
          id: x.icaoId,
          agency: x.firName,
          remarks: x.rawSigmet || '',
          hours: x.validTimeTo
            ? 'Until ' + new Date(x.validTimeTo * 1000).toISOString().slice(0, 16).replace('T', ' ') + 'Z'
            : '',
        }),
      )
    }
  }
  if (data.length && !validShapes) throw Error('Unreadable SIGMETs')
  return out
}
export function parseSigmet(input: string, now = Date.now()) {
  return readSigmets(input).filter(
    (z) => !Number.isFinite(z.from) || !Number.isFinite(z.to) || (z.from! <= now && now < z.to!),
  )
}
export const parseRadar = framesFromDimension
export const readers = {
  metar: parseMetars,
  taf: parseTafs,
  pirep: parsePireps,
  sigmet: readSigmets,
  airmet: parseGAirmets,
  tfr: parseTfr,
  radar: (s: string) => readImagery(s, 'radar'),
  composite: (s: string) => readImagery(s, 'composite'),
  satellite: (s: string) => readImagery(s, 'satellite'),
  lightning: (s: string) => readImagery(s, 'lightning'),
  tracks: (s: string) => {
    const data: StormFrame[] = JSON.parse(s)
    if (
      !Array.isArray(data) ||
      !data.length ||
      data.some(
        (d) =>
          !Number.isFinite(d.time) ||
          !Number.isFinite(d.published) ||
          !Array.isArray(d.centers) ||
          d.centers.some((p) => !validPos(p)),
      )
    )
      throw Error('Storm format')
    return data
  },
  notices: (s: string) => {
    const a = JSON.parse(s) as Notice[]
    if (
      !Array.isArray(a) ||
      a.some(
        (n) =>
          !n ||
          typeof n.notam_id !== 'string' ||
          !/^\d\/\d{4}$/.test(n.notam_id) ||
          typeof n.description !== 'string' ||
          !n.description.trim(),
      )
    )
      throw Error('Notice format')
    return a.filter((x) => x.notam_id && x.description && !['AK', 'HI', 'GU', 'PR', 'VI'].includes(x.state))
  },
}
export async function requestWx<K extends Product>(key: K): Promise<{ data: Weather[K]; time: number; partial?: boolean }> {
  if(pages)return (await import('./pages/weather')).publicWeather(key)
  const response = await fetch('/api/briefing?product=' + key, { signal: AbortSignal.timeout(22000) })
  if (!response.ok) throw Error('Weather unavailable')
  const data = readers[key](unpack(new Uint8Array(await response.arrayBuffer()))) as Weather[K]
  return { data, time: Date.parse(response.headers.get('X-Fetched-At') || '') || Date.now() }
}
export function stale(m: Metar, now = Date.now()) {
  return !Number.isFinite(m.ms) || now - m.ms >= 90 * 60000 || m.ms > now
}
// Saved 1.0 and 1.1 airport waypoints have the directory ID only. In
// CONUS a three-character local ID may also report under K + local ID.
// Only accept a station at the field. Never substitute the nearest METAR.
type Field = Coord & { id: string; lid?: string }
export function stationIds(a: Pick<Field, 'id' | 'lid'>) {
  const local = a.lid || a.id
  const alias = 'K' + local
  return /^[0-9A-Z]{3}$/.test(local) && alias !== a.id ? [a.id, alias] : [a.id]
}
export function stationReports(a: Field, w: Weather, now?: number) {
  return stationIds(a).flatMap((id) => {
    const m = w.metar[id]
    return m && m.id === id && (now == null || !stale(m, now)) && distance(a, m) < 5 ? [m] : []
  })
}
export function obs(a: Field, w: Weather, now?: number): Metar | undefined {
  return stationReports(a, w, now)[0]
}
export function forecastAt(a: Field, w: Weather, now?: number) {
  for (const id of stationIds(a)) {
    const t = w.taf[id]
    if (!t || t.id !== id || (now != null && !(t.ms <= now && t.to > now && t.from < t.to))) continue
    // Only same-ID legacy TAF records may lack a location.
    if (t.location ? distance(a, t.location) < 5 : id === a.id) return t
  }
}
export function nearestObs(a: Coord, w: Weather, now: number) {
  return near(Object.values(w.metar), a, 1, (m) => !stale(m, now)).filter((r) => r.d < 40)[0]
}
export function wind(m: Metar) {
  if (m.speed == null) return '—'
  if (!m.speed) return 'Calm'
  return (
    (m.dir == null ? (variableWind(m) ? 'VRB' : 'Direction unknown') : deg(m.dir)) +
    ' ' +
    m.speed +
    (m.gust ? 'G' + m.gust : '') +
    ' kt'
  )
}
export function ceil(m: Metar) {
  if (m.ceilingState === 'check') return 'Check report'
  if (m.ceilingState === 'unknown') return 'Unknown'
  if (m.ceil != null) return number(m.ceil) + ' ft'
  if (/\b(CLR|SKC|CAVOK|NSC)\b/.test(m.raw)) return 'Clear'
  if (m.clouds.length && m.clouds.every((c) => ['FEW', 'SCT'].includes(c[0]))) return 'None'
  return '—'
}
export const awcLink = (k: string) =>
  'https://aviationweather.gov/data/metar/?ids=' + encodeURIComponent(k) + '&taf=1'
export const variableWind = (m: Metar) =>
  /\bVRB\d{2,3}(?:G\d{2,3})?KT\b/.test((m.raw || '').split(/\sRMK\b/)[0])
export const realAngle = (a: number | null): a is number =>
  a != null && Number.isFinite(a) && a >= 0 && a <= 360
const cleanZero = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v)
export function components(from: number, hdg: number, speed: number) {
  const diff = ((from - hdg) * Math.PI) / 180
  return { head: cleanZero(Math.cos(diff) * speed), cross: cleanZero(Math.sin(diff) * speed) }
}
export function preciseWind(m: Metar, hdg: number | null, now = Date.now()) {
  if (!realAngle(hdg) || m.speed == null || !Number.isFinite(m.speed) || m.speed < 0 || stale(m, now))
    return null
  if (m.speed === 0) return { head: 0, cross: 0 }
  if (!realAngle(m.dir) || variableWind(m)) return null
  return components(m.dir, hdg, m.speed)
}
export function windParts(m: Metar, hdg: number | null, now = Date.now()) {
  const value = preciseWind(m, hdg, now)
  return value ? { head: Math.round(value.head) || 0, cross: Math.round(value.cross) || 0 } : null
}
