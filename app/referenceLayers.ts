import { useMemo } from 'react'
import { type View, onMap } from './basemap'
import { activities, type Activity } from './activities'
import { sheetAt } from './atlas'
import { chartForScale } from './ChartTiles'
import { useLocalMap } from './ChartSearch'
import { mapUrl } from './chartLookup'
import { type Chart, type Filters } from './core'
import type { GeoRecord } from './chartObjects'

export type OverlayReference = GeoRecord | Activity
export type MapReferences = { rows: OverlayReference[]; warning?: string }
export const activityCode = { A: 'A', G: 'G', H: 'H', U: 'U', UA: 'UA', launch: 'L', jump: 'J', stadium: 'S' }

// At wider scales the original chart and its search remain available.
// Round outward to avoid repeated network requests on short drags.
export function regionUrl(v: View | undefined, filters: Filters) {
  if (!v || v.zoom < 9.5 || (!filters.obstacles && !filters.places)) return ''
  const show = [filters.obstacles ? 'dof' : '', filters.places ? 'names' : ''].filter(Boolean).join(',')
  const snap = (x: number) => Math.floor(x * 8) / 8
  const west = Math.max(-132, snap(v.west)),
    east = Math.min(-59, -snap(-v.east))
  const north = Math.min(53, -snap(-v.north)),
    south = Math.max(20, snap(v.south))
  if (north < south || east < west || north - south > 7 || east - west > 11) return ''
  return mapUrl('view', {
    show,
    north,
    south,
    east,
    west,
    limit: 1400,
    lat: (north + south) / 2,
    lon: (east + west) / 2,
  })
}

export function chartActivities(v: View, chart: Chart) {
  const terminal = chartForScale(chart, v.zoom) === 'terminal'
  return activities().filter((p) => onMap(v, p) && sheetAt(p, terminal)?.sheet.id === p.sheet)
}

export function useMapReferences(
  v: View | undefined,
  chart: Chart,
  layers: Filters,
  covered: boolean,
): MapReferences | undefined {
  const query = covered ? '' : regionUrl(v, layers)
  const found = useLocalMap(query, 140)
  return useMemo(() => {
    if (!v || covered || !(layers.places || layers.obstacles || layers.activities)) return
    const rows: OverlayReference[] = []
    const data = found?.data
    if (layers.activities && v.zoom >= 8) rows.push(...chartActivities(v, chart))
    if (layers.obstacles && data) rows.push(...data.dof.items)
    if (layers.places && data) rows.push(...data.names.items)
    const warning =
      found?.error || data?.errors.length
        ? 'Some reference layers are unavailable. Check the chart.'
        : data && (data.names.count > data.names.items.length || data.dof.count > data.dof.items.length)
          ? 'Partial reference layer · Zoom in for more'
          : undefined
    return { rows, warning }
  }, [v, chart, layers.activities, layers.obstacles, layers.places, found, covered])
}
