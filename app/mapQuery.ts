import { RAD } from './earth.js'
import { states } from './states.js'
import type { Matches, PrintRecord } from './chartObjects.js'

// Identical query grammar and category vocabulary on the loopback and static builds.
export class BadQuery extends Error {}
function value(q: URLSearchParams, key: string, low: number, high: number, fallback?: number) {
  const raw = q.get(key)
  if (raw == null && fallback != null) return fallback
  if (!raw?.trim() || !Number.isFinite(+raw) || +raw < low || +raw > high) throw new BadQuery(key)
  return +raw
}
export const normalize = (q: string) =>
  q
    .toUpperCase()
    .normalize('NFKD')
    .replace(/Ø/g, '0')
    .replace(/[^A-Z0-9]/g, '')
const stateNames = Object.entries(states)
  .flatMap(([id, name]) => [
    { word: name.toUpperCase(), id },
    { word: id, id },
  ])
  .sort((a, b) => b.word.length - a.word.length)
export function request(u: URL) {
  const q = u.searchParams
  const mode = u.pathname.slice('/api/map/'.length)
  const ed = q.get('ed') || '2612'
  if (ed !== '2612' && ed !== '2613') throw new BadQuery('ed')
  const text = (q.get('q') || '')
    .trim()
    .replace(/[\s,]+/g, ' ')
    .toUpperCase()
  const key = normalize(text)
  const suffix = stateNames.find((s) => text.endsWith(' ' + s.word))
  const base = suffix ? normalize(text.slice(0, -1 - suffix.word.length)) : key
  const sheet = q.get('sheet') || ''
  if (
    !['near', 'search', 'view', 'pixel', 'block', 'facility'].includes(mode) ||
    (mode === 'facility' &&
      !/^(?:[A-Z0-9]{2,6}|N:[A-Z0-9]{2,5}:[A-Z/ ]{2,16}:[A-Z]{0,3}|F:[A-Z0-9]{3,6})$/.test(text)) ||
    (mode === 'search' && (key.length < 2 || text.length > 140)) ||
    (sheet && !/^[A-Za-z0-9_-]{1,75}_(SEC|TAC)$/.test(sheet)) ||
    (mode === 'pixel' && !sheet)
  )
    throw new BadQuery('query')
  const pos = {
    lat: value(
      q,
      'lat',
      -90,
      90,
      mode === 'facility' || mode === 'search' || mode === 'pixel' || mode === 'block' ? 39 : undefined,
    ),
    lon: value(
      q,
      'lon',
      -180,
      180,
      mode === 'facility' || mode === 'search' || mode === 'pixel' || mode === 'block' ? -98 : undefined,
    ),
  }
  const scale = value(q, 'nm', 0.01, 35, 1.5)
  const north = value(q, 'north', -90, 90, pos.lat + scale / 59)
  const south = value(q, 'south', -90, 90, pos.lat - scale / 59)
  const east = value(
    q,
    'east',
    -180,
    180,
    pos.lon + scale / (59 * Math.max(0.3, Math.cos(Math.max(Math.abs(south), Math.abs(north)) * RAD))),
  )
  const west = value(q, 'west', -180, 180, 2 * pos.lon - east)
  if (south > north || west > east || north - south > 7 || east - west > 11) throw new BadQuery('bounds')
  const limit =
    mode === 'block'
      ? 4000
      : Math.floor(value(q, 'limit', 1, mode === 'view' ? 2400 : 100, mode === 'view' ? 500 : 12))
  const offset = Math.floor(value(q, 'offset', 0, 200000, 0))
  const at =
    sheet && q.has('x') && q.has('y')
      ? {
          x: value(q, 'x', -100, 50000),
          y: value(q, 'y', -100, 50000),
          pad: mode === 'block' ? 534 : value(q, 'pad', 0, 180, 12),
        }
      : undefined
  if ((mode === 'pixel' || mode === 'block') && !at) throw new BadQuery('pixel')
  const kinds = new Set(
    (
      q.get('show') ||
      (mode === 'facility' || mode === 'pixel' || mode === 'block' ? 'print' : 'names,dof,print')
    ).split(','),
  )
  for (const k of kinds) if (!['names', 'dof', 'print'].includes(k)) throw new BadQuery('show')
  return {
    mode,
    ed,
    text,
    key,
    suffix,
    base,
    sheet,
    pos,
    scale,
    north,
    south,
    east,
    west,
    limit,
    offset,
    at,
    kinds,
  }
}
export type Options = ReturnType<typeof request>
export function slice<T>(data: T[], o: Options): Matches<T> {
  return { count: data.length, items: data.slice(o.offset, o.offset + o.limit) }
}
const masts = ['Obstruction', 'Group obstruction', 'Tall obstruction', 'Obstruction height']
const wind = ['Wind turbine', 'Wind turbines', 'Wind farm elevation']
const ground = [
  'Spot elevation',
  'Local high point',
  'Highest on chart',
  'Printed elevation',
  'Mountain pass',
  'Lookout tower',
]
export const kindsByTerm: Record<string, string[]> = {
  HELIPORT: ['Heliport'],
  SEAPLANE: ['Seaplane base'],
  SEAPLANEBASE: ['Seaplane base'],
  PRIVATEAIRPORT: ['Restricted or private airport'],
  PVT: ['Restricted or private airport'],
  ABANDONED: ['Abandoned airport'],
  ABANDONEDAIRPORT: ['Abandoned airport'],
  UNVERIFIED: ['Unverified landing area'],
  UNVERIFIEDLANDINGAREA: ['Unverified landing area'],
  OBJECTIONABLE: ['Objectionable airport'],
  RUNWAY: ['Runway pattern', 'Runway layout'],
  RUNWAYPATTERN: ['Runway pattern'],
  RUNWAYLAYOUT: ['Runway layout'],
  AIRPORTDATA: ['Airport data group'],
  AIRPORTDATAGROUP: ['Airport data group'],
  ULTRALIGHTFLIGHTPARK: ['Ultralight flight park'],
  CAUTION: ['Chart caution'],
  WARNING: ['Chart caution'],
  CHARTCAUTION: ['Chart caution'],
  NOTE: [
    'Chart note',
    'Communication note',
    'Airspace note',
    'Radio note',
    'Chart caution',
    'Magnetic disturbance',
    'VFR transition',
  ],
  APPROACH: ['Communication note'],
  TRANSITION: ['VFR transition'],
  NAVAIDBOX: ['Navaid box'],
  COMMUNICATION: ['Communication note', 'Radio note'],
  AIRSPACENOTE: ['Airspace note'],
  MAGNETICDISTURBANCE: ['Magnetic disturbance'],
  WEATHERBROADCAST: ['Weather broadcast'],
  AIRWAY: ['Victor airway', 'RNAV route', 'Helicopter route', 'Bahama route'],
  VICTOR: ['Victor airway'],
  RNAV: ['RNAV route'],
  MTR: ['Military training route'],
  TRAINING: ['Military training route'],
  MILITARYTRAININGROUTE: ['Military training route'],
  RADIAL: ['Printed radial'],
  BEARING: ['Printed radial'],
  MILEAGE: ['Airway mileage'],
  AIRWAYMILEAGE: ['Airway mileage'],
  MEF: ['Maximum elevation figure'],
  MAXIMUMELEVATION: ['Maximum elevation figure'],
  MAXIMUMELEVATIONFIGURE: ['Maximum elevation figure'],
  CLASSD: ['Class D ceiling'],
  CLASSDCEILING: ['Class D ceiling'],
  LIMITS: ['Printed altitude limits'],
  ALTITUDELIMITS: ['Printed altitude limits'],
  OBSTACLE: [...masts, ...wind],
  OBSTRUCTION: [...masts, ...wind],
  TOWER: masts,
  TALL: ['Tall obstruction'],
  GROUP: ['Group obstruction'],
  WIND: wind,
  TURBINE: wind,
  WINDTURBINE: wind,
  WINDFARM: ['Wind farm elevation'],
  FARM: ['Wind farm elevation'],
  ELEVATION: ground,
  TERRAIN: ground,
  SPOT: ground,
  SPOTELEVATION: ground,
  PASS: ['Mountain pass'],
  MOUNTAINPASS: ['Mountain pass'],
  LOOKOUT: ['Lookout tower'],
  LOOKOUTTOWER: ['Lookout tower'],
  HIGHEST: ['Highest on chart'],
  HIGHESTTERRAIN: ['Highest on chart'],
}

export function inkPriority(p: PrintRecord) {
  return p.glyph?.code === 'aid' ? (p.glyph.arc ? 1.5 : 3) : p.glyph ? 2 : p.link ? 1 : 0
}
