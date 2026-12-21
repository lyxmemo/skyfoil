import { distance, near, toWay, cycle, pointGap, type Airport, type Route, type Coord } from './core'
import { navlog } from './performance'
import { fieldService, type FieldInfo } from './fields'

export type TripInputs = {
  target: number
  from: number
  to: number
  waiting: number
  stop: number
  limit: number
  runway: number
  fuel: '100LL' | 'Jet A' | 'Any'
}
export function validTrip(v: TripInputs) {
  return (
    Number.isFinite(v.target) &&
    v.target >= 0 &&
    v.target < 8640000000000000 &&
    [v.from, v.to, v.waiting, v.stop].every((n) => Number.isInteger(n) && n >= 0 && n <= 2880) &&
    Number.isInteger(v.limit) &&
    v.limit >= 1 &&
    v.limit <= 1440 &&
    Number.isInteger(v.runway) &&
    v.runway >= 0 &&
    v.runway <= 30000 &&
    ['100LL', 'Jet A', 'Any'].includes(v.fuel)
  )
}
const field = (a: Airport, runway: number) => a.pub && a.kind === 'A' && a.rwy >= runway
export function tripFields(points: Airport[], place: Coord, runway: number) {
  return near(points, place, 6, (a) => field(a, runway)).filter((item) => item.d <= 50)
}
export type TripCandidate = {
  legs: { plan: Route; log: ReturnType<typeof navlog>; takeoff: number; landing: number }[]
  start: number
  total: number
  air: number
  ground: number
  waiting: number
  stop?: Airport
  nm: number
  fuel: number
}
export function tripCandidate(airports: Airport[], route: Route, v: TripInputs): TripCandidate | undefined {
  if (
    !validTrip(v) ||
    ![2, 3].includes(airports.length) ||
    new Set(airports.map((a) => a.id)).size !== airports.length
  )
    return
  const legs: TripCandidate['legs'] = []
  let end = v.target - v.to * 60000,
    air = 0,
    nm = 0,
    fuel = 0
  for (let i = airports.length - 1; i > 0; i--) {
    const pts = airports.slice(i - 1, i + 1).map(toWay)
    const plan: Route = {
      pts,
      profile: route.profile,
      alt: route.alt,
      burn: route.burn,
      speed: route.speed,
      sourceCycle: cycle.plateCycle,
    }
    const log = navlog(plan),
      minutes = log.hours * 60
    // Do not silently downgrade an aircraft model when the leg is too short.
    if (log.warning || log.nm < pointGap || minutes > v.limit || !Number.isFinite(minutes)) return
    const takeoff = end - minutes * 60000
    legs.unshift({ plan, log, takeoff, landing: end })
    end = takeoff - (i > 1 ? v.stop : 0) * 60000
    air += minutes
    nm += log.nm
    fuel += log.fuel
  }
  const waiting = v.waiting + (airports.length === 3 ? v.stop : 0),
    ground = v.from + v.to
  return {
    legs,
    start: end - (v.from + v.waiting) * 60000,
    air,
    ground,
    waiting,
    total: air + ground + waiting,
    nm,
    fuel,
    stop: airports.length === 3 ? airports[1] : undefined,
  }
}
export function optionsForTrip(
  a: Airport,
  b: Airport,
  dir: Airport[],
  info: Record<string, FieldInfo> | undefined,
  r: Route,
  v: TripInputs,
) {
  if (!validTrip(v) || !field(a, v.runway) || !field(b, v.runway) || a.id === b.id) return []
  const direct = tripCandidate([a, b], r, v)
  const stops: TripCandidate[] = []
  const cruise = r.profile?.aircraft.modes[r.profile.power]
  const max = (Math.max(r.speed, cruise?.climb?.speed || 0, cruise?.descent?.speed || 0) * v.limit) / 60
  for (const s of dir) {
    if (
      s.id === a.id ||
      s.id === b.id ||
      !field(s, v.runway) ||
      distance(s, a) > max + 1e-7 ||
      distance(s, b) > max + 1e-7
    )
      continue
    if (v.fuel !== 'Any' && (!info?.[s.id] || !fieldService(info[s.id], v.fuel))) continue
    const result = tripCandidate([a, s, b], r, v)
    if (result) stops.push(result)
  }
  // Among equal-time detours prefer a more even split, then the FAA identifier.
  stops.sort(
    (x, y) =>
      x.total - y.total ||
      Math.max(...x.legs.map((l) => l.log.nm)) - Math.max(...y.legs.map((l) => l.log.nm)) ||
      x.stop!.id.localeCompare(y.stop!.id),
  )
  return (direct ? [direct] : []).concat(stops.slice(0, 5))
}
export function tripPlan(leg: TripCandidate['legs'][number], arrive: number) {
  return {
    ...leg.plan,
    departure: new Date(Math.floor(leg.takeoff / 60000) * 60000).toISOString().slice(0, 16),
    note:
      'Trip study · target at final ground destination ' +
      new Date(arrive).toISOString().slice(0, 16) +
      'Z. Takeoff rounded down to the minute. Verify availability, services, weather, fuel and route.',
  }
}
