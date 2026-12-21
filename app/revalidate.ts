import { cycle, distance, toWay, type Route, type Waypoint, type Catalog } from './core'
import { chartPoints } from './checkpoints'
export type Issue = {
  index: number
  reason: 'Missing' | 'Moved' | 'Ambiguous' | 'Changed facility'
  old: Waypoint
  matches: Waypoint[]
}
export function revalidate(route: Route, cat: Catalog): Issue[] {
  const result: Issue[] = []
  route.pts.forEach((p, index) => {
    if (p.kind === 'point' && !p.visual) return
    const matches = (p.visual ? chartPoints(cat).filter((q) => q.visual === p.visual) : cat.exact(p.id))
      .map(toWay)
      .filter((a) => a.kind === p.kind && a.id === p.id)
      .sort((a, b) => distance(a, p) - distance(b, p))
    const exact = matches.filter(
      (a) =>
        (!p.type || a.type === p.type) &&
        (!p.st || p.st === a.st) &&
        (!p.visual || a.edition === p.edition) &&
        a.name === p.name &&
        distance(a, p) <= 0.01,
    )
    const issue = !matches.length
      ? 'Missing'
      : matches.length > 1 && (!p.sourceCycle || p.sourceCycle !== cycle.plateCycle || exact.length !== 1)
        ? 'Ambiguous'
        : distance(p, matches[0]) > 0.01
          ? 'Moved'
          : !exact.length
            ? 'Changed facility'
            : undefined
    if (issue) result.push({ index, old: p, matches, reason: issue })
  })
  return result
}
export const readyForReview = (cat: Catalog, r: Route) =>
  !!cat.airports.length &&
  r.pts.every(
    (p) =>
      p.kind === 'point' || p.kind === 'airport' || cat.extensions.has(p.kind === 'fix' ? 'fixes' : 'navaids'),
  )
export function reviewed(r: Route, chosen: Record<number, Waypoint>) {
  return { ...r, reviewedCycle: cycle.plateCycle, pts: r.pts.map((p, i) => chosen[i] || p) }
}
