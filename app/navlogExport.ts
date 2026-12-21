import { cycle, routeError, type Route } from './core'
import { kmPerNm, metersPerFoot, clockText } from './units'
import { activeUnits, navlog, profileName, phaseNote, heightAt } from './performance'
import { csvValue } from './csv'
export function studyTable(r: Route, prefs: { metric?: boolean; deviceTime?: boolean }) {
  const issue = routeError(r, 2)
  if (issue) throw Error(issue)
  const metric = prefs.metric,
    device = prefs.deviceTime
  const log = navlog(r),
    u = activeUnits(r)
  const vol = u.volName === 'gal' ? 'US_gal' : 'L'
  const stamp = (t?: number) => (t == null ? '' : new Date(t).toISOString())
  const header = [
    'Leg',
    'From',
    'To',
    'Course_deg_true',
    'Distance_NM',
    'Groundspeed_kt',
    'Altitude_note_ft_MSL',
    ...(metric ? ['Distance_km', 'Groundspeed_km_h', 'Altitude_note_m_MSL'] : []),
    'ETE_min',
    'Elapsed_min',
    'Departure_UTC',
    'ETA_UTC',
    ...(device ? ['ETA_device_time'] : []),
    'Leg_' + vol,
    'Used_' + vol,
    'Remaining_' + vol,
    'Profile',
    'Route_cycle',
    'Study_only',
  ]
  const rows = log.rows.map((v, i) => [
    i + 1,
    v.from.id,
    v.to.id,
    v.course?.toFixed(3) ?? '',
    v.nm.toFixed(4),
    v.speed.toFixed(3),
    r.alt,
    ...(metric
      ? [(v.nm * kmPerNm).toFixed(4), (v.speed * kmPerNm).toFixed(3), (r.alt * metersPerFoot).toFixed(2)]
      : []),
    (v.hours * 60).toFixed(4),
    (v.elapsed * 60).toFixed(4),
    stamp(log.departure),
    stamp(v.eta),
    ...(device ? [v.eta == null ? '' : clockText(v.eta, true, true).split(' · Device ')[1]] : []),
    (v.fuel * u.vol).toFixed(3),
    (v.used * u.vol).toFixed(3),
    v.remaining == null ? '' : Number((v.remaining * u.vol).toFixed(3)),
    profileName(r),
    r.sourceCycle || cycle.plateCycle,
    phaseNote(log) + ' Not for navigation.',
  ])
  return [header.join(','), ...rows.map((row) => row.map(csvValue).join(','))].join('\r\n') + '\r\n'
}

// Keep full JS number precision. Every row is one intersection of a leg
// and a performance phase, including the pieces that span named points.
export function phaseTable(r: Route) {
  const issue = routeError(r, 2)
  if (issue) throw Error(issue)
  const log = navlog(r),
    unit = activeUnits(r),
    volume = unit.volName === 'gal' ? 'US_gal' : 'L'
  const rows: (string | number)[][] = [
    [
      'Leg',
      'From',
      'To',
      'Phase',
      'Start_marker',
      'End_marker',
      'From_NM',
      'To_NM',
      'Distance_NM',
      'Groundspeed_kt',
      'Burn_' + volume + '_per_hour',
      'Minutes',
      'Elapsed_min',
      'Fuel_' + volume,
      'Used_' + volume,
      'Start_UTC',
      'End_UTC',
      'Reference_ft_MSL',
      'From_ft_MSL',
      'To_ft_MSL',
      'Model',
      'Profile',
      'Source',
      'Fallback',
      'Assumptions',
      'Route_cycle',
      'Study_only',
    ],
  ]
  const event = (at: number) =>
    log.markers
      .filter((p) => Math.abs(p.nm - at) < 1e-8)
      .map((m) => m.name)
      .join(' / ')
  const stamp = (hr: number) =>
    log.departure == null ? '' : new Date(log.departure + hr * 3600000).toISOString()
  let nm = 0,
    hours = 0,
    fuel = 0
  for (const [i, row] of log.rows.entries()) {
    for (const p of row.phases) {
      const end = nm + p.nm,
        stop = hours + p.hrs
      fuel += p.fuel
      rows.push([
        i + 1,
        row.from.id,
        row.to.id,
        p.phase,
        event(nm),
        event(end),
        nm,
        end,
        p.nm,
        p.speed,
        p.burn * unit.vol,
        p.hrs * 60,
        stop * 60,
        p.fuel * unit.vol,
        fuel * unit.vol,
        stamp(hours),
        stamp(stop),
        r.alt,
        heightAt(log, nm, r.alt) ?? '',
        heightAt(log, end, r.alt) ?? '',
        log.model,
        profileName(r),
        log.source,
        log.warning,
        log.assumptions,
        r.sourceCycle || cycle.plateCycle,
        'Not for navigation.',
      ])
      hours = stop
      nm = end
    }
  }
  return rows.map((row, i) => (i ? row.map(csvValue).join(',') : row.join(','))).join('\r\n') + '\r\n'
}
