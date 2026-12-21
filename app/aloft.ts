import { trackSpeed } from './groundspeed.js'
// NOAA GFS global 0.25° pressure-level forecasts via the NSF Unidata NCSS.
// Each request represents one grid cell, one run and one valid instant.
type Position = { lat: number; lon: number }
export type GridRequest = Position & { run: number; time: number }
export type WindLevel = { pressure: number; height?: number; celsius?: number; u?: number; v?: number }
export type GridProfile = GridRequest & { surface: number; levels: WindLevel[]; received: number }
export const hourMs = 3600000
export const levels = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400]
export const snapGrid = (p: Position) => ({ lat: Math.round(p.lat * 4) / 4, lon: Math.round(p.lon * 4) / 4 })
export const gridRun = (now: number) => Math.floor(now / (6 * hourMs)) * 6 * hourMs - 6 * hourMs
export const gridTimes = (now: number) =>
  Array.from({ length: 9 }, (_, i) => (Math.ceil(now / (3 * hourMs)) + i) * 3 * hourMs)
export const gridKey = ({ lat, lon, run, time }: GridRequest) => [lat, lon, run, time].join(',')
export function validRequest(r: GridRequest, now: number) {
  return (
    r.lat >= 20 &&
    r.lat <= 53 &&
    r.lon >= -132 &&
    r.lon <= -59 &&
    Number.isInteger(r.lat * 4) &&
    Number.isInteger(r.lon * 4) &&
    r.run === gridRun(now) &&
    gridTimes(now).includes(r.time)
  )
}
const knots = 3600 / 1852
function amount(value: string, min: number, max: number) {
  if (!/^-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value)) return
  const x = Number(value)
  if (x >= min && x <= max) return x
}
export function decodeGrid(text: string, q: GridRequest, received: number): GridProfile {
  let columns: string[] = []
  const profile = new Map<number, WindLevel>()
  let surface: number | undefined
  const key = (col: string) => columns.indexOf(col)
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue
    const fields = line.split(',')
    if (fields[0] === 'time') {
      columns = fields
      continue
    }
    const val = (col: string) => fields[key(col)] || ''
    if (
      fields.length !== columns.length ||
      !fields[0].endsWith('Z') ||
      Date.parse(fields[0]) !== q.time ||
      amount(val('latitude[unit="degrees_north"]'), 20, 53) !== q.lat ||
      amount(val('longitude[unit="degrees_east"]'), -132, -59) !== q.lon
    )
      throw Error('Unexpected grid or time')
    if (key('Pressure_surface[unit="Pa"]') >= 0) {
      const p = amount(val('Pressure_surface[unit="Pa"]'), 40000, 110000)
      if (surface != null || p == null) throw Error('Surface pressure')
      surface = p / 100
    } else {
      const pa = amount(val('alt[unit="Pa"]'), 1, 110000)
      if (pa == null) throw Error('Invalid vertical coordinate')
      const pressure = pa / 100
      if (!levels.includes(pressure)) continue
      if (profile.has(pressure)) throw Error('Duplicate level')
      const v = amount(val('v-component_of_wind_isobaric[unit="m/s"]'), -300, 300)
      const u = amount(val('u-component_of_wind_isobaric[unit="m/s"]'), -300, 300)
      const height = amount(val('Geopotential_height_isobaric[unit="gpm"]'), -1000, 15000)
      const k = amount(val('Temperature_isobaric[unit="K"]'), 130, 355)
      profile.set(pressure, {
        pressure,
        height,
        celsius: k == null ? undefined : k - 273.15,
        u: u == null ? undefined : u * knots,
        v: v == null ? undefined : v * knots,
      })
    }
  }
  if (!profile.size || surface == null) throw Error('Missing grid')
  // GFS can supply extrapolated values under terrain. Remove them before
  // displaying numbers or performing any comparison.
  return {
    ...q,
    surface,
    received,
    levels: levels.map((pressure) => (pressure < surface! && profile.get(pressure)) || { pressure }),
  }
}
export function windVector({ u, v }: WindLevel) {
  if (u == null || v == null || !Number.isFinite(u) || !Number.isFinite(v)) return
  const speed = Math.hypot(u, v)
  return { speed, from: speed === 0 ? undefined : ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360 }
}

export type CruiseInput = { tas: number; flow: number }
export function cruiseSample(level: WindLevel, course: number, nm: number, input: CruiseInput) {
  const { tas, flow } = input
  if (
    !Number.isFinite(course) ||
    !Number.isFinite(nm) ||
    nm <= 0 ||
    !(tas > 0 && tas <= 1000) ||
    !(flow > 0 && flow <= 9999) ||
    level.height == null ||
    !windVector(level)
  )
    return
  const motion = trackSpeed(course, tas, level.u!, level.v!)
  if (!motion) return
  const { gs, tail, cross } = motion
  const hours = nm / gs
  return { gs, tail, cross, hours, fuel: hours * flow }
}
