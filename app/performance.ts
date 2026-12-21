import { routeDefinition, geodesic, type Route, type Waypoint, type Coord } from './core'
import { validVertical, type VerticalStudy } from './phaseModel'
export type Phase = { speed: number; burn: number; minutes: number }
export type Power = { name: string; speed: number; burn: number; climb?: Phase; descent?: Phase }
export type Aircraft = {
  key: string
  name: string
  ts: number
  units: 'US' | 'Metric'
  modes: Power[]
  source: string
  capacity?: number
  emptyLb?: number
  grossLb?: number
  density?: number
}
export type Budget = { start?: number; taxi?: number; reserve?: number; alternate?: number; payload?: number }
export type AircraftSelection = { aircraft: Aircraft; power: number; vertical?: VerticalStudy }
export type PhaseEvent = {
  name: 'TOC' | 'TOD'
  nm: number
  leg: number
  hours: number
  fuel: number
  point: Coord
  time?: number
}
export type Segment = {
  phase: 'Climb' | 'Cruise' | 'Descent' | 'Simple'
  speed: number
  burn: number
  nm: number
  hrs: number
  fuel: number
}
export const galToL = 3.785411784
export const lbToKg = 0.45359237
export const numeric = (s: string) => /^\d*\.?\d+$/.test(s.trim()) && Number.isFinite(+s)
export function unitFactors(units: Aircraft['units'] = 'US') {
  const metric = units === 'Metric'
  return {
    vol: metric ? galToL : 1,
    mass: metric ? lbToKg : 1,
    volName: metric ? 'L' : 'gal',
    massName: metric ? 'kg' : 'lb',
    flow: metric ? 'L/h' : 'gph',
  }
}
const value = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
const rate = (v: Power | Phase) => v && value(v.speed, 1, 1000) && value(v.burn, 0.1, 9999)
const phase = (v: Phase | undefined) => v === undefined || (rate(v) && value(v.minutes, 0, 1440))
const name = (s: unknown, max = 80) => typeof s === 'string' && !!s.trim() && s.length <= max
export function validAircraft(v: unknown): v is Aircraft {
  const a = v as Aircraft
  return (
    !!a &&
    name(a.key, 120) &&
    name(a.name) &&
    Number.isSafeInteger(a.ts) &&
    a.ts >= 0 &&
    a.ts < 8640000000000000 &&
    ['US', 'Metric'].includes(a.units) &&
    Array.isArray(a.modes) &&
    a.modes.length > 0 &&
    a.modes.length <= 8 &&
    a.modes.every((m) => rate(m) && name(m.name) && phase(m.climb) && phase(m.descent)) &&
    new Set(a.modes.map((m) => m.name.trim().toUpperCase())).size === a.modes.length &&
    name(a.source, 250) &&
    [a.capacity, a.emptyLb, a.grossLb, a.density].every((n) => n === undefined || value(n, 0.0001, 10000000)) &&
    !(a.emptyLb && a.grossLb && a.emptyLb > a.grossLb)
  )
}
export function validPerformance(r: Route) {
  return (
    (r.profile === undefined ||
      (!!r.profile &&
        validAircraft(r.profile.aircraft) &&
        (r.profile.vertical === undefined || validVertical(r.profile.vertical)) &&
        Number.isInteger(r.profile.power) &&
        !!r.profile.aircraft.modes[r.profile.power])) &&
    (r.budget === undefined ||
      (r.budget !== null &&
        typeof r.budget === 'object' &&
        !Array.isArray(r.budget) &&
        Object.entries(r.budget).every(
          ([k, x]) => ['start', 'taxi', 'reserve', 'alternate', 'payload'].includes(k) && value(x, 0, 1e7),
        )))
  )
}
export function setProfile(route: Route, aircraft?: Aircraft, power = 0): Route {
  if (!aircraft) {
    const { profile: _old, ...simple } = route
    return simple
  }
  const mode = aircraft.modes[power]
  const p = route.profile
  const keep =
    p?.vertical && p.aircraft.key === aircraft.key && p.aircraft.ts === aircraft.ts && p.power === power
  return {
    ...route,
    profile: { aircraft, power, ...(keep ? { vertical: p.vertical } : {}) },
    speed: mode.speed,
    burn: mode.burn,
  }
}
export function profileName(r: Route) {
  const p = r.profile
  return p ? p.aircraft.name + ' · ' + p.aircraft.modes[p.power].name : 'Simple'
}
export const activeUnits = (r: Route) => unitFactors(r.profile?.aircraft.units)
export function utcValue(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return
  const stamp = Date.parse(s + 'Z')
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 16) !== s) return
  return stamp
}
export { clockAt } from './units'
export function fuelBudget(r: Route, trip: number) {
  const airplane = r.profile?.aircraft
  const { start, taxi, reserve, alternate, payload } = r.budget || {}
  const off = start != null && taxi != null ? start - taxi : undefined
  const arrival = off != null ? off - trip : undefined
  const required =
    taxi != null && alternate != null && reserve != null ? taxi + trip + alternate + reserve : undefined
  const margin = start != null && required != null ? start - required : undefined
  const weight =
    airplane?.emptyLb != null && payload != null && off != null && off >= 0 && airplane.density != null
      ? airplane.emptyLb + payload + off * airplane.density
      : undefined
  const massMargin = weight != null && airplane?.grossLb != null ? airplane.grossLb - weight : undefined
  const warnings: string[] = []
  if (start != null && airplane?.capacity != null && start > airplane.capacity)
    warnings.push('Entered fuel exceeds the recorded usable capacity.')
  if (off != null && off < 0) warnings.push('Taxi fuel exceeds the entered starting fuel.')
  if (arrival != null && arrival < 0) warnings.push('Estimated flight burn exceeds fuel after taxi.')
  if (margin != null && margin < 0) warnings.push('Fuel budget is short of the entered allowances.')
  if (massMargin != null && massMargin < 0) warnings.push('Estimated takeoff mass exceeds the entered limit.')
  return { off, arrival, required, margin, weight, massMargin, warnings }
}
export type LogRow = {
  from: Waypoint
  to: Waypoint
  nm: number
  course?: number
  speed: number
  hours: number
  fuel: number
  elapsed: number
  used: number
  remaining?: number
  eta?: number
  phases: Segment[]
}
export function navlog(r: Route) {
  const { nm, legs, mode, model } = routeDefinition(r)
  const departure = utcValue(r.departure || '')
  const start = fuelBudget(r, 0).off
  const { climb, descent: descend } = model
  const rows: LogRow[] = []
  let hours = 0,
    fuel = 0,
    offset = 0
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1],
      b = r.pts[i],
      length = legs[i - 1].nm
    const speeds = model.rates?.[i - 1]
    const phases: Segment[] = []
    function slice(phase: Segment['phase'], lo: number, hi: number, params?: { speed: number; burn: number }) {
      if (!params) return
      const len = Math.min(hi, offset + length) - Math.max(lo, offset)
      if (len <= 1e-10) return
      const { burn } = params
      const speed = speeds
        ? phase === 'Climb'
          ? speeds.climb
          : phase === 'Descent'
            ? speeds.descent
            : speeds.cruise
        : params.speed
      const hrs = len / speed
      phases.push({ phase, speed, burn, nm: len, hrs, fuel: hrs * burn })
    }
    if (!mode || !!model.warning || (!climb && !descend)) slice('Simple', 0, nm, r)
    else {
      slice('Climb', 0, climb, mode.climb)
      slice('Cruise', climb, nm - descend, r)
      slice('Descent', nm - descend, nm, mode.descent)
    }
    const leg = phases.reduce((v, p) => v + p.hrs, 0),
      burn = phases.reduce((v, p) => v + p.fuel, 0)
    hours += leg
    fuel += burn
    offset += length
    rows.push({
      from: a,
      to: b,
      nm: length,
      course: legs[i - 1].course,
      speed: leg ? length / leg : r.speed,
      hours: leg,
      fuel: burn,
      elapsed: hours,
      used: fuel,
      remaining: start != null ? start - fuel : undefined,
      eta: departure == null ? undefined : departure + hours * 3600000,
      phases,
    })
  }
  const markers: PhaseEvent[] = []
  const rollup = { rows, departure, nm }
  function mark(name: PhaseEvent['name'], pos: number) {
    const found = routeTime(rollup, pos)
    if (!found) return
    const { leg, point, time, hours, fuel } = found
    markers.push({ name, leg, point, time, hours, fuel, nm: pos })
  }
  if (climb > 0) mark('TOC', climb)
  if (descend > 0) mark('TOD', nm - descend)
  return {
    model: model.name,
    source: model.source,
    vertical: model.vertical,
    markers,
    nm,
    hours,
    fuel,
    rows,
    departure,
    eta: rows.at(-1)?.eta,
    budget: fuelBudget(r, fuel),
    warning: model.warning,
    assumptions: model.assumptions,
  }
}
// Elapsed time at a distance uses the same phase boundaries as the navlog.
type LogTrack = { nm: number; rows: LogRow[]; departure?: number }
export function routeTime(log: LogTrack, nm: number) {
  if (!Number.isFinite(nm) || nm < 0 || !log.rows.length || nm > log.nm + 1e-6) return
  let left = Math.min(nm, log.nm),
    hours = 0,
    fuel = 0
  for (const [leg, row] of log.rows.entries()) {
    const at = left
    for (const phase of row.phases) {
      if (left <= phase.nm + 1e-9) {
        const part = Math.min(left, phase.nm) / phase.speed
        hours += part
        fuel += phase.burn * part
        const point = geodesic(row.from, row.to, Math.min(1, at / row.nm))
        return {
          row,
          leg,
          point,
          hours,
          fuel,
          phase: phase.phase,
          time: log.departure == null ? undefined : log.departure + hours * 3600000,
        }
      }
      fuel += phase.fuel
      left -= phase.nm
      hours += phase.hrs
    }
  }
}

export type NavLog = ReturnType<typeof navlog>
// A timed phase is a horizontal budget only. Only a reviewed rate input
// produces a vertical line. Its knots follow the very same elapsed seconds.
export function heightAt(log: NavLog, nm: number, targetFt: number) {
  const v = log.vertical
  if (!v) return
  const at = routeTime(log, nm)
  if (!at) return
  return Math.min(
    targetFt,
    v.startFt + 60 * at.hours * v.climbFpm,
    v.finishFt + 60 * (log.hours - at.hours) * v.descentFpm,
  )
}
export function phaseNote(log: NavLog) {
  return [log.model, log.warning, log.assumptions, 'Source · ' + log.source].filter(Boolean).join(' · ')
}
export function phaseInfo(p: PhaseEvent, units = { vol: 1, volName: 'gal' }) {
  const utc =
    p.time === undefined
      ? 'UTC unset'
      : new Date(Math.round(p.time / 1000) * 1000).toISOString().slice(0, 19).replace('T', ' ') + 'Z'
  return (
    p.name +
    ' · ' +
    p.nm.toFixed(2) +
    ' NM · ' +
    (p.hours * 60).toFixed(2) +
    ' min · ' +
    (p.fuel * units.vol).toFixed(3) +
    ' ' +
    units.volName +
    ' · ' +
    utc
  )
}
