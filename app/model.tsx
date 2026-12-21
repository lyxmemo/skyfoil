'use client'
import { useRef, useState, useEffect, useCallback } from 'react'
import {
  Catalog,
  type Coord,
  type NavPoint,
  type Airport,
  type Waypoint,
  type Zone,
  type Route,
  type Filters,
  type Chart,
  type Pirep,
  type Leg,
  type SavedRoute,
} from './core'
import { type Status, type Weather, requestWx, emptyWx, type Product } from './weather'
import type { AdvisoryFilters } from './gairmet'
import { type View } from './basemap'
export type Screen = 'map' | 'airports' | 'plates' | 'route' | 'weather' | 'saved'
export type Mode = 'browse' | 'measure' | 'add'
export type Overlay = 'legend' | 'layers' | 'chart' | 'settings' | 'help' | 'status' | null
export type Selection =
  | { type: 'airport'; p: Airport; tab?: string; print?:import('./chartObjects').PrintRecord }
  | { type: 'nav'; p: NavPoint; print?:import('./chartObjects').PrintRecord }
  | { type: 'point'; p: Coord; zone?: Zone; reference?:import('./chartObjects').Positioned }
  | { type: 'weather'; p: Pirep }
  | { type: 'leg'; p: Leg }
import type { Density } from './displayLayers'
export type Prefs = {
  density?: Density
  metric?: boolean
  deviceTime?: boolean
  grade?: import('./fields').FuelGrade
  fahrenheit: boolean
  dms: boolean
  opac: number
  byChart?: Partial<Record<Chart, Filters>>
  presets?: { name: string; layers: Filters; density?: Density }[]
  shortcuts?: 'letters' | 'off' | 'alt'
  lowLight?: boolean
}
export type Model = {
  original: (page:import('./chartObjects').Original|null)=>void
  noticeFeed: ReturnType<typeof import('./useNoticeFeed').useNoticeFeed>
  schedule: ReturnType<typeof import('./useSchedule').useSchedule>
  cat: Catalog
  rev: number
  now: number
  clockWarning: boolean
  installation: ReturnType<typeof import('./OfflineTools').useInstalled>
  tfrDetails: import('./tfr').TfrStore
  loadTfr: (id: string) => void
  wx: Weather
  rawWx: Weather
  currentWx: Weather
  advisoryFilters: AdvisoryFilters
  setAdvisoryFilters: (filters: AdvisoryFilters) => void
  status: Status
  layers: Filters
  chart: Chart
  online: boolean
  placement?: Pick<import('./planView').PlanView, 'entry' | 'hidden'>
  lensActive: boolean
  health: import('./chartState').Health
  view: View | undefined
  screen: Screen
  selection: Selection | null
  favorites: string[]
  recent: string[]
  clearRecent: () => void
  prices: Map<string, import('./fields').Provider>
  prefs: Prefs
  route: Route
  profileCursor: ReturnType<typeof import('./useProfileCursor').useProfileCursor>
  showPhase: (p: import('./performance').PhaseEvent) => void
  toggleProfile: (next: boolean) => void
  quietRoute: boolean
  toggleRouteLabels: () => void
  plans: SavedRoute[]
  library: import('./useLibrary').Library
  overlayPlan: (p: import('./planView').PlanView) => void
  openPlate: (
    item: import('./plateIndex').PlateEntry | import('./privateDocuments').PrivateDocument | null,
  ) => void
  mode: Mode
  refresh: (k?: Product) => void
  notice: (message: string) => void
  toggleFav: (id: string) => void
  show: (p: NavPoint, tab?: string, zoom?: boolean, print?:import('./chartObjects').PrintRecord) => void
  add: (p: Waypoint, at?: number) => boolean
  insertPoint: (drop: import('./legEdit').Drop) => void
  inspectCenter: () => void
  focusMap: () => void
  activate: (screen: Screen) => void
  layer: (k: keyof Filters, value?: boolean) => void
  go: (p: Coord, zoom?: number) => void
  choose: (sel: Selection | null) => void
  locateZone: (z: Zone, p?: Coord) => void
  fitZone: (z: Zone) => void
  previousZoneView?: () => void
  open: (overlay: Overlay) => void
  fit: (pts: Coord[], offset?: boolean, zoom?: number, editedPoint?: number) => void
  returnToEdit: () => void
  changeRoute: (v: Route, name?: string, savePoint?: Waypoint) => boolean
  timeline: import('./planning').Timeline
  undo: (redo?: boolean) => void
  savePlan: (v: SavedRoute, link?: boolean) => boolean
  setMode: (m: Mode) => void
  direct: (p: Waypoint) => void
}
export const emptyRoute: Route = { pts: [], speed: 120, burn: 9, alt: 5500 }
export function useCatalog() {
  const [cat] = useState(() => new Catalog())
  const [rev, setRev] = useState(0)
  const [errors, err] = useState<string[]>([])
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    const update = () => {
      if (active) setRev((r) => r + 1)
    }
    const failure = (k: string) => {
      if (active) err((r) => (r.includes(k) ? r : [...r, k]))
    }
    const load = async (k: string) => {
      try {
        await cat.add(k)
        update()
      } catch {
        failure(k)
      }
    }
    ;(async () => {
      err([])
      try {
        await cat.base()
        update()
      } catch {
        failure('airports')
        return
      }
      if (!active) return
      await Promise.all(['controlled', 'navaids', 'sua'].map(load))
      if (!active) return
      await Promise.all(['fixes', 'transitions'].map(load))
      if (active) await load('airways')
    })()
    return () => {
      active = false
    }
  }, [attempt, cat])
  return { cat, rev, errors, retry: () => retry((n) => n + 1) }
}
import { optionalFeeds } from './imagery'
export function useWeather(layers: Filters) {
  const enabled = useRef(layers)
  const [wx, setWx] = useState<Weather>(emptyWx)
  const [status, change] = useState<Status>({})
  const pending = useRef(new Set<Product>())
  const active = useRef(true)
  const waiting = useRef<Product[]>([])
  const fetching = useRef(0)
  const refresh = useCallback((key?: Product) => {
    const products: Product[] = key
      ? [key]
      : [
          'metar',
          'taf',
          'tfr',
          'notices',
          'radar',
          'sigmet',
          'pirep',
          'airmet',
          ...optionalFeeds.filter((k) => enabled.current[k]),
        ]
    for (const k of products) {
      if (pending.current.has(k)) continue
      pending.current.add(k)
      if (key) waiting.current.unshift(k)
      else waiting.current.push(k)
      change((old) => ({
        ...old,
        [k]: { ...old[k], time: old[k]?.time || 0, error: old[k]?.error || false, busy: true },
      }))
    }
    // Local HTTP/1.1 shares a connection pool between the chart, airport
    // details and live feeds. Keep free connections for instant map requests.
    function pump() {
      if (!active.current || fetching.current >= 2 || !waiting.current.length) return
      const k = waiting.current.shift()!
      fetching.current++
      requestWx(k)
        .then(({ data, time }) => {
          if (!active.current) return
          setWx((old) => ({ ...old, [k]: data }))
          change((old) => ({ ...old, [k]: { time, error: false, busy: false } }))
        })
        .catch(() => {
          if (!active.current) return
          change((old) => ({
            ...old,
            [k]: { time: old[k]?.time || 0, error: true, failedAt: Date.now(), busy: false },
          }))
        })
        .finally(() => {
          pending.current.delete(k)
          fetching.current--
          pump()
        })
    }
    pump()
    pump()
  }, [])
  useEffect(() => {
    active.current = true
    refresh()
    let last = Date.now()
    const check = () => {
      if (!document.hidden && Date.now() - last >= 270000) {
        refresh()
        last = Date.now()
      }
    }
    const timer = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    return () => {
      active.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [refresh])
  useEffect(() => {
    for (const key of optionalFeeds) if (layers[key] && !enabled.current[key]) refresh(key)
    enabled.current = layers
  }, [layers, refresh])
  return { wx, status, refresh }
}
