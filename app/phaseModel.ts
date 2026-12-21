import type { Route } from './core'
import type { Power, Phase } from './performance'
import { trackSpeed } from './groundspeed'

// This optional study lives on the plan's aircraft snapshot. A named airport
// moved by a new directory, a reversal or a replacement requires a new review.
export type VerticalStudy = {
  ends: string
  startFt: number
  finishFt: number
  climbFpm: number
  descentFpm: number
  climbTas: number
  cruiseTas: number
  descentTas: number
  windFrom: number
  windKt: number
  source: string
}
export function studyEnds(r: Route) {
  if (r.pts.length < 2) return ''
  return JSON.stringify([r.pts[0], r.pts.at(-1)!].map((p) => [p.kind, p.id, p.lat, p.lon]))
}
export function validVertical(a: VerticalStudy) {
  const ok = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
  return (
    !!a &&
    typeof a === 'object' &&
    typeof a.ends === 'string' &&
    !!a.ends &&
    a.ends.length <= 1600 &&
    typeof a.source === 'string' &&
    !!a.source.trim() &&
    a.source.length <= 250 &&
    ok(a.startFt, -1500, 30000) &&
    ok(a.finishFt, -1500, 30000) &&
    ok(a.climbFpm, 1, 20000) &&
    ok(a.descentFpm, 1, 20000) &&
    [a.climbTas, a.cruiseTas, a.descentTas].every((n) => ok(n, 1, 1000)) &&
    ok(a.windFrom, 0, 360) &&
    ok(a.windKt, 0, 350)
  )
}
export type LegMeasure = { nm: number; course?: number }
type LegRates = { climb: number; cruise: number; descent: number }
export type PhaseDefinition = {
  name: 'Constant GS' | 'Timed phases' | 'Rate study' | 'Constant fallback'
  climb: number
  descent: number
  warning: string
  assumptions: string
  rates?: LegRates[]
  vertical?: VerticalStudy
  source: string
}
export function phaseModel(r: Route, legs: LegMeasure[], nm: number, mode?: Power): PhaseDefinition {
  const data = r.profile?.vertical
  const source = r.profile?.aircraft.source || 'Plan inputs'
  const simple = (warning = ''): PhaseDefinition => ({
    name: warning ? 'Constant fallback' : 'Constant GS',
    warning,
    climb: 0,
    descent: 0,
    source: data ? source + ' · ' + data.source : source,
    assumptions: 'Constant groundspeed and burn. Altitude is a reference line only.',
  })
  if (!mode || !legs.length) return simple()
  const fallback = (why: string) => simple(why + ' Using constant groundspeed and burn. No phase markers.')
  if (!data) {
    const d = (p?: Phase) => (p ? (p.speed * p.minutes) / 60 : 0)
    const climb = d(mode.climb),
      descent = d(mode.descent)
    if (climb + descent > nm + 1e-8)
      return fallback(
        'Phase distances exceed this route (' +
          (climb + descent).toFixed(2) +
          ' NM needed, ' +
          nm.toFixed(2) +
          ' NM available).',
      )
    if (!climb && !descent) return simple()
    return {
      name: 'Timed phases',
      climb,
      descent,
      warning: '',
      source,
      assumptions: 'Fixed minutes and groundspeeds. Altitude and winds do not change these estimates.',
    }
  }
  if (!validVertical(data) || !mode.climb || !mode.descent)
    return fallback('Incomplete rate, burn, wind or elevation inputs.')
  if (studyEnds(r) !== data.ends)
    return fallback('Endpoints changed. Recheck field elevations and wind in Aircraft.')
  if (r.alt <= Math.max(data.startFt, data.finishFt))
    return fallback('Target must exceed both field elevations for a climb and descent.')
  const a = (data.windFrom * Math.PI) / 180
  const u = -data.windKt * Math.sin(a),
    v = -data.windKt * Math.cos(a)
  // Only reject a wind that defeats a phase actually flown on a given leg.
  const rates = legs.map((l) => {
    const gs = (tas: number) => (l.course == null ? 0 : trackSpeed(l.course, tas, u, v)?.gs || 0)
    return { climb: gs(data.climbTas), cruise: gs(data.cruiseTas), descent: gs(data.descentTas) }
  })
  function cover(phase: 'climb' | 'descent', minutes: number) {
    let remaining = minutes / 60,
      d = 0
    for (let j = 0; j < legs.length && remaining > 1e-12; j++) {
      const i = phase === 'climb' ? j : legs.length - j - 1
      const gs = rates[i][phase]
      if (!gs) return NaN
      const use = Math.min(legs[i].nm, remaining * gs)
      d += use
      remaining -= use / gs
    }
    return remaining > 1e-10 ? Infinity : d
  }
  const climb = cover('climb', (r.alt - data.startFt) / data.climbFpm)
  const descent = cover('descent', (r.alt - data.finishFt) / data.descentFpm)
  const wind = 'Entered wind and TAS do not give a usable track speed.'
  if (Number.isNaN(climb + descent)) return fallback(wind)
  if (climb + descent > nm + 1e-8)
    return fallback('Route too short for the target at the entered climb and descent rates.')
  let start = 0
  for (const [i, l] of legs.entries()) {
    if (Math.min(nm - descent, start + l.nm) - Math.max(start, climb) > 1e-9 && !rates[i].cruise)
      return fallback(wind)
    start += l.nm
  }
  return {
    name: 'Rate study',
    climb,
    descent,
    vertical: data,
    rates,
    warning: '',
    source: source + ' · ' + data.source,
    assumptions:
      'Constant ' +
      data.climbFpm +
      ' / ' +
      data.descentFpm +
      ' fpm climb / descent, ' +
      data.startFt +
      ' → ' +
      r.alt +
      ' → ' +
      data.finishFt +
      ' ft MSL. TAS ' +
      [data.climbTas, data.cruiseTas, data.descentTas].join('/') +
      ' kt. Wind from ' +
      data.windFrom +
      '°T at ' +
      data.windKt +
      ' kt on each initial course. No turns, density or aircraft limits.',
  }
}
