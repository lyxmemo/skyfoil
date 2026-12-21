import {
  distance,
  geodesic,
  pointError,
  pointWay,
  routeLength,
  type Coord,
  type Route,
  type Waypoint,
} from './core'
import { insert } from './planning'
import type { Drop } from './legEdit'

export type PointEdit = Drop & { base: Route; revision?: string }
export type EditState = { at: number; generation: number; selected?: Waypoint }
export type EditAction =
  | { type: 'adjust'; point?: Waypoint }
  | { type: 'input' }
  | { type: 'leg'; at: number }
  | { type: 'pick'; at: number; generation: number; point: Waypoint }
export const openEdit = (edit: PointEdit): EditState => ({
  at: edit.at,
  generation: 0,
  selected: edit.dragged ? pointWay(edit.point) : undefined,
})
// Only a choice made for this input, on this leg, may drive the preview.
// Even clearing an input starts a new generation. It never restores a default.
export function editChoice(s: EditState, event: EditAction): EditState {
  if (event.type === 'adjust') return { at: s.at, generation: s.generation + 1, selected: event.point }
  if (event.type === 'pick')
    return event.generation !== s.generation || event.at !== s.at ? s : { ...s, selected: event.point }
  return { at: event.type === 'leg' ? event.at : s.at, generation: s.generation + 1 }
}
export function editAnchor(edit: PointEdit, at: number): Coord {
  return at === edit.at ? edit.point : geodesic(edit.base.pts[at - 1], edit.base.pts[at], 0.5)
}
export function plannedPoints(pts: Waypoint[], at: number, replace: boolean, point: Waypoint) {
  return replace ? pts.map((p, i) => (i === at ? point : p)) : insert(pts, at, [point])
}
export const nameOfPoint = (p: Waypoint, i: number) =>
  p.kind === 'point' && !p.visual && !p.uid && p.id.length > 10 ? 'PT ' + (i + 1) : p.id
export function pointPreview(edit: PointEdit, s: EditState, live: Route, revision?: string) {
  const p = s.selected,
    at = s.at,
    pts = edit.base.pts
  const fail = (error: string) => ({ error, plan: undefined })
  if (revision !== edit.revision || JSON.stringify(edit.base) !== JSON.stringify(live))
    return fail('The active plan changed. Cancel and reopen the editor.')
  if (
    !Number.isInteger(at) ||
    at < (edit.replace ? 0 : 1) ||
    at >= pts.length ||
    (edit.replace && at !== edit.at)
  )
    return fail('This leg is no longer available.')
  if (!p) return fail('')
  const next = plannedPoints(pts, at, !!edit.replace, p)
  const error = pointError(next)
  if (error) return fail(error)
  if (edit.replace && JSON.stringify(p) === JSON.stringify(pts[at]))
    return fail('Choose a different position or waypoint.')
  const nm = routeLength(next)
  const delta = nm - routeLength(pts)
  const movement = edit.replace ? distance(p, pts[at]) : 0
  const verb = edit.replace ? (pts[at].kind === 'point' && p.kind === 'point' ? 'Move' : 'Replace') : 'Insert'
  const target =
    p.kind === 'point' &&
    !p.uid &&
    !p.visual &&
    (p.id === pts[at].id || +p.lat.toFixed(3) !== p.lat || +p.lon.toFixed(3) !== p.lon)
      ? p.lat.toFixed(6) + ', ' + p.lon.toFixed(6)
      : p.id
  const label = verb + ' ' + (edit.replace ? '#' + (at + 1) + ' → ' : '') + target
  return {
    error: '',
    plan: {
      point: p,
      at,
      next,
      delta,
      nm,
      movement,
      verb,
      label,
      ghost: { point: p, at, replace: edit.replace },
    },
  }
}
export function legDelta(pts: Coord[], drop: Drop) {
  const { point, at, replace } = drop
  const from = pts[at - 1],
    to = pts[at + Number(!!replace)],
    original = pts[at]
  const via = (p: Coord) => (from ? distance(from, p) : 0) + (to ? distance(p, to) : 0)
  return via(point) - (replace ? via(original) : from && to ? distance(from, to) : 0)
}
export function movementNM(n: number) {
  if (n > 0 && n < 0.0005) return '<0.001 NM'
  return n.toFixed(n > 0 && n < 0.1 ? 3 : 2) + ' NM'
}
export function signedNM(n: number) {
  const v = Number(n.toFixed(1))
  return (v > 0 ? '+' : '') + v.toFixed(1) + ' NM'
}
