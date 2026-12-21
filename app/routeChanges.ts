import type { Route } from './core'

// Both the draft header and the adoption preview compare these fields.
// Journal revision IDs, saved-plan links and departure provenance are
// metadata. JSON property order is immaterial, including after transfer.
export const groups = {
  departure: 'Departure UTC',
  pts: 'Route & directory',
  alt: 'Target altitude',
  profile: 'Aircraft & climb / descent',
  speed: 'Groundspeed input',
  burn: 'Fuel burn input',
  budget: 'Fuel & payload',
  procedures: 'Procedure notes',
  note: 'Plan notes',
} as const
export type Group = keyof typeof groups
function canonical(value: unknown) {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  )
}
export function different(a: Route, d: Route) {
  const items = (r: Route, g: Group) =>
    g === 'pts' ? [r.pts, r.sourceCycle, r.reviewedCycle] : g === 'note' ? r.note || '' : r[g]
  return (Object.keys(groups) as Group[]).filter((k) => canonical(items(a, k)) !== canonical(items(d, k)))
}
