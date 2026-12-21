import { useEffect, useMemo, useState } from 'react'
import type { Coord, Route } from './core'
import { navlog, routeTime, type PhaseEvent, type NavLog } from './performance'

type Cursor = {
  leg: number
  fraction: number
  from: string
  to: string
  event?: PhaseEvent['name']
  target?: Coord
  path?: string
}
export const routePath = (r: Route) => JSON.stringify(r.pts.map((p) => [p.id, p.lat, p.lon]))
export function routeCursor(log: NavLog, selection?: Cursor) {
  const marker = log.markers.find((p) => p.name === selection?.event)
  if (marker) return marker.nm
  if (!selection || !log.rows.length) return log.nm / 2
  const same = log.rows
    .map((row, i) => ({ row, i }))
    .filter(({ row }) => row.from.id === selection.from && row.to.id === selection.to)
  const leg =
    same.sort((a, b) => Math.abs(a.i - selection.leg) - Math.abs(b.i - selection.leg))[0]?.i ??
    Math.min(log.rows.length - 1, selection.leg)
  return log.rows.slice(0, leg).reduce((s, r) => s + r.nm, 0) + log.rows[leg].nm * selection.fraction
}
export function useProfileCursor(route: Route) {
  const [selection, set] = useState<Cursor>()
  const [open, expand] = useState(false)
  const log = useMemo(() => navlog(route), [route])
  const path = useMemo(() => routePath(route), [route.pts])
  const nm = routeCursor(log, selection)
  const active = useMemo(() => routeTime(log, nm), [log, nm])
  const marker = log.markers.find((p) => p.name === selection?.event)
  useEffect(() => {
    // Keep the selected leg after a climb/descent fallback but don't reopen
    // a phase highlight when the user later restores a compatible route.
    if (selection?.event && !marker) set((s) => (s ? { ...s, event: undefined } : s))
    if (!log.rows.length && selection) set(undefined)
  }, [selection, marker, log.rows.length])
  function move(distance: number, event?: PhaseEvent['name'], target?: Coord) {
    const pos = Math.max(0, Math.min(log.nm, distance))
    const at = routeTime(log, pos)
    if (!at) return
    const { leg, row } = at
    const start = log.rows.slice(0, leg).reduce((s, r) => s + r.nm, 0)
    set({
      leg,
      from: row.from.id,
      to: row.to.id,
      fraction: Math.max(0, Math.min(1, (pos - start) / row.nm)),
      event,
      target,
      path: target ? path : undefined,
    })
  }
  const point = (selection?.path === path && selection.target) || active?.point
  return {
    open,
    expand,
    log,
    selected: !!selection,
    nm,
    active,
    marker,
    point,
    move,
    path,
    clear: () => set(undefined),
  }
}
