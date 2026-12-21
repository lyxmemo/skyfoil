'use client'
import { pages, localFeed } from './hosting'
import { useRef, useState, useEffect, useCallback, useMemo } from 'react'
import {
  Catalog,
  distance,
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
import { type Status, type Weather, requestWx, emptyWx, stationIds, type Product } from './weather'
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
  stationCheck?: StationCheck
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
type StationCheck = { id: string; status: 'loading'|'ready'|'error'; time?: number; taf?: Weather['taf'][string] }
export function useWeather(layers: Filters, field?: Airport) {
  const airport = field?.id || ''
  const [attempt, check] = useState(0)
  const [observationAttempt, retryObservation] = useState(0)
  const [report, setReport] = useState<StationCheck>()
  // Only public station identifiers go to the NWS product index. Never send a
  // user waypoint, route, coordinates, or the text in the search field.
  const id = pages && /^K[A-Z0-9]{3}$/.test(airport) ? airport : ''
  useEffect(() => {
    if (!id) return
    const stop = new AbortController()
    setReport(old=>({id,status:'loading',taf:old?.id===id?old.taf:undefined}))
    const timer=setTimeout(()=>{
      import('./pages/weather').then(({stationForecast})=>stationForecast(id,stop.signal)).then(taf=>{
        if(stop.signal.aborted) return
        const time=Date.now()
        setReport({id,status:'ready',time,taf:taf?{...taf,received:time}:undefined})
      }).catch(()=>{
        if(!stop.signal.aborted)setReport(old=>({id,status:'error',taf:old?.id===id?old.taf:undefined}))
      })
    },150)
    return ()=>{clearTimeout(timer);stop.abort()}
  },[id,attempt])
  const enabled = useRef(layers)
  const [wx, setWx] = useState<Weather>(emptyWx)
  const [status, change] = useState<Status>({})
  const pending = useRef(new Set<Product>())
  const active = useRef(true)
  const waiting = useRef<Product[]>([])
  const fetching = useRef(0)
  const refresh = useCallback((key?: Product) => {
    if(pages&&(!key||key==='taf'))check(n=>n+1)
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
      if (localFeed(k)) {
        change(old=>old[k]?old:{...old,[k]:{time:0,busy:false,error:true}})
        continue
      }
      if (pending.current.has(k)) continue
      pending.current.add(k)
      if (pages && k === 'metar') retryObservation((n) => n + 1)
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
        .then(({ data, time, partial }) => {
          if (!active.current) return
          setWx((old) => ({ ...old, [k]: data }))
          change((old) => ({ ...old, [k]: { time, error: false, busy: false, partial } }))
        })
        .catch(() => {
          if (!active.current) return
          change((old) => ({
            ...old,
            [k]: { ...old[k], time: old[k]?.time || 0, error: true, failedAt: Date.now(), busy: false },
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
  // Start a small station query if the map feed is slow or incomplete.
  // Changing the selected field cancels the previous station request.
  const [stationMetar, setStationMetar] = useState<Weather['metar'][string]>()
  const regional = status.metar
  const station = pages && field ? stationIds(field).find((k) => /^K[A-Z0-9]{3}$/.test(k)) : undefined
  const missing = !!station && !!(regional?.error || ((regional?.busy || regional?.partial) && !wx.metar[station]))
  useEffect(() => {
    if (!station || !missing) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      import('./pages/weather')
        .then(({ stationObservation }) => stationObservation(station, stop.signal))
        .then((value) => {
          if (value && !stop.signal.aborted) setStationMetar(value)
        })
        .catch(() => {
          // Keep the visible regional warning. A failed station query
          // never refreshes an older report's retrieval timestamp.
        })
    }, 1250)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [station, missing, observationAttempt])
  const stationCheck = report?.id===id?report:undefined
  const taf=stationCheck?.taf
  const combined = useMemo(() => {
    let result = wx
    if (taf && !(wx.taf[id]?.ms > taf.ms)) result = { ...result, taf: { ...wx.taf, [id]: taf } }
    if (missing && field && station && stationMetar?.id === station &&
        distance(field, stationMetar) < 5 && !(wx.metar[station]?.ms > stationMetar.ms)) {
      result = { ...result, metar: { ...wx.metar, [station]: stationMetar } }
    }
    return result
  }, [id, wx, taf, missing, field, station, stationMetar])
  return { wx: combined, status, refresh, stationCheck }
}
