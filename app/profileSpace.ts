import type { Zone } from './core'
import { routeTime, type NavLog } from './performance'
import type { Crossing } from './intersections'
import { clockText } from './units'

// A surface or AGL height needs local ground. Pressure levels and
// unspecified feet cannot be treated as geometric MSL altitudes.
export function levelInfo(value: string) {
  const s = (value || '').trim().toUpperCase()
  const m = s.match(/^(-?(?:\d{1,6}|\d{1,3},\d{3}))\s+(?:FT\s+)?MSL$/)
  if (m) return { kind: 'MSL', ft: Number(m[1].replace(',', '')), reason: '' } as const
  if (s === 'SFC' || s === 'SURFACE') return { kind: 'SFC', reason: 'Surface follows ground' } as const
  if (/\bAGL\b/.test(s)) return { kind: 'AGL', reason: 'AGL needs local terrain' } as const
  if (/^FL\s*\d+/.test(s)) return { kind: 'FL', reason: 'Pressure level needs a reference' } as const
  if (/^(UNLIMITED|UNL)$/.test(s)) return { kind: 'UNL', reason: 'Unlimited upper extent' } as const
  return { kind: 'Unknown', reason: 'Height reference unknown' } as const
}
export const asMSL = (s: string) => {
  const v = levelInfo(s)
  return v.kind === 'MSL' ? v.ft : undefined
}
export type Relation = 'Below' | 'Inside' | 'Above' | 'Unknown'
export type VerticalBand = { relation: Relation; why: string; lo?: number; hi?: number }
export function relationAt(z: Zone, ft: number): VerticalBand {
  const lower = levelInfo(z.lo),
    upper = levelInfo(z.hi)
  const lo = lower.kind === 'MSL' ? lower.ft : undefined
  const hi = upper.kind === 'MSL' ? upper.ft : undefined
  const unknown = (why: string): VerticalBand => ({ relation: 'Unknown', why, lo, hi })
  if (!Number.isFinite(ft) || z.ex || z.lineOnly)
    return unknown(
      z.ex ? 'Published exclusions require review' : z.lineOnly ? 'Line feature only' : 'Input unavailable',
    )
  if (lo != null && hi != null && (hi < lo || (hi === lo && (z.hx || z.lx))))
    return unknown('Check the published limits')
  const why = [...new Set([lower.reason, upper.reason].filter(Boolean))].join(' · ')
  // A known top or bottom alone can rule out a height. It can never
  // establish inclusion with an unresolved opposite boundary.
  if (lo != null && (z.lx ? ft <= lo : ft < lo)) return { relation: 'Below', lo, hi, why }
  if (hi != null && (z.hx ? ft >= hi : ft > hi)) return { relation: 'Above', lo, hi, why }
  if (lo == null || (hi == null && upper.kind !== 'UNL')) return unknown(why)
  return { relation: 'Inside', lo, hi, why }
}
export const crossingTimes = (row: Crossing, log: NavLog) => {
  const from = routeTime(log, row.nm)?.time,
    to = routeTime(log, row.exit)?.time
  return from == null || to == null
    ? 'Set departure UTC for crossing times'
    : clockText(from, false, true) + ' – ' + clockText(to, false, true)
}
export function layerSource(z: Zone) {
  return [
    z.id,
    z.n,
    z.s,
    z.lo,
    z.hi,
    z.lx ? 'Lower excluded' : 'Lower included',
    z.hx ? 'Upper excluded' : 'Upper included',
    z.ex ? 'Published exclusion' : '',
    z.hours,
    z.agency,
    z.remarks,
    z.raw,
  ]
    .filter(Boolean)
    .join(' · ')
}
