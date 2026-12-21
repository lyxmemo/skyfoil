'use client'
import { useMapReferences } from './referenceLayers'
import { useProfileCursor } from './useProfileCursor'
import { phaseInfo, activeUnits, type PhaseEvent } from './performance'
import { localFeed,pages } from './hosting'
import { useNoticeFeed } from './useNoticeFeed'
import { useSchedule } from './useSchedule'
import { labelPoint, zoneBounds } from './airspace'
import { zoneKey } from './intersections'
import { titled, mapKey } from './keyboard'
import { kmPerNm, rangeText } from './units'
import { regionBounds, canPlace, overlayReason, cropExtent, type PlanView } from './planView'
import { layerDefaults,layersFor, clearHealth } from './chartState'
import { RadarStrip, ImageryControls } from './ImageryControls'
import { imageProducts, timedLayers, pickedTime, type ImageTimes } from './imagery'
import { StatusButton } from './StatusTools'
import { drifted } from './validity'
import { PaneLoader, Slot, DetailBar, RouteStrip } from './PanelStack'
import { useLibrary } from './useLibrary'
import { prepareRoute, isRoute } from './library'
import { LibraryWarning } from './LibraryTools'
import { profileDistance, type Drop } from './legEdit'
import { InsertPoint } from './InsertPoint'
import { entryAirport, newTimeline, record, travel, insert } from './planning'
import { type PlateEntry } from './plateIndex'
import { decodeView } from './viewLink'
import { useViewHistory } from './ShareView'
import { asUserPoint } from './myPoints'
import { latestPrices, type Provider } from './fields'
import { useInstalled } from './OfflineTools'
import { accuracyText, requestPosition, type PositionSample } from './mapChecks'
import { lazy, useEffect, useRef, useState, useMemo, useCallback } from 'react'
import {
  Files,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  BookOpen,
  PlaneLanding,
  Route as RouteIcon,
  CloudSun,
  Star,
  CircleHelp,
  Clock3,
  Layers,
  ChevronDown,
  LocateFixed,
  Ruler,
  Plus,
  Minus,
  Undo2,
  MapPinned,
  X,
  TriangleAlert,
  LoaderCircle,
  SlidersHorizontal,
} from 'lucide-react'
import {
  type Zone,
  type Coord,
  type Chart,
  type Waypoint,
  type MeasurePoint,
  type Route,
  routeError,
  type NavPoint,
  type SavedRoute,
  type Filters,
  defaultFilters,
  charts,
  toWay,
  pointWay,
  cycleStart,
  cycleEnd,
  coords,
  number,
  deg,
  bearing,
  distance,
  zTime,
  validPos,
} from './core'
import { type View, project } from './basemap'
import { flagPosition } from './flagGeometry'
import { chartPoint, chartPoints, exactSites, pointRestriction, referenceOf } from './checkpoints'
import { type MapPort, type HitData, type Scene } from './draw'
import {
  type Model,
  type Mode,
  type Overlay,
  type Selection,
  type Screen,
  useCatalog,
  useWeather,
} from './model'
import ChartMap from './ChartMap'
import { getTfrDetail, enrichTfr, type TfrStore } from './tfr'
import { currentWeather } from './freshness'
import { allAdvisories, filterAdvisories } from './gairmet'
import { ChartReader } from './ChartReader'
import { IconButton, Close, Loading, SearchBar } from './ui'
import { HeaderLogo, MapKey, CompassRose, USShape } from './MapChrome'
const AirportCard = lazy(() => import('./AirportCard'))
const Plates = lazy(() => import('./Plates'))
const FlightPlan = lazy(() => import('./FlightPanel'))
const Saved = lazy(() => import('./SavedPanel'))
const Airports = lazy(async () => ({ default: (await import('./Panels')).Airports }))
const WeatherPanel = lazy(async () => ({ default: (await import('./Panels')).WeatherPanel }))
const Inspector = lazy(async () => ({ default: (await import('./Panels')).Inspector }))
const DirectDialog = lazy(async () => ({ default: (await import('./Panels')).DirectDialog }))
const PanelOverlay = lazy(async () => ({ default: (await import('./Controls')).PanelOverlay }))

const OriginalChart = lazy(()=>import('./OriginalChart'))
const PlateViewer = lazy(() => import('./PlateViewer'))
const nav = [
  { s: 'map', name: 'Maps', I: MapIcon },
  { s: 'airports', name: 'Airports', I: PlaneLanding },
  { s: 'plates', name: 'Plates', I: Files },
  { s: 'route', name: 'Flight plan', I: RouteIcon },
  { s: 'weather', name: 'Weather', I: CloudSun },
  { s: 'saved', name: 'Saved', I: Star },
] as const
const start = { lat: 37.62, lon: -122.375 }
function Header({
  m,
  overlay,
  expanded,
  toggle,
}: {
  m: Model
  overlay: Overlay
  expanded: boolean
  toggle: () => void
}) {
  return (
    <header className="masthead">
      <button
        className="brand"
        aria-label="Skyfoil map"
        title="Skyfoil • Maps"
        onClick={() => m.activate('map')}
      >
        <HeaderLogo />
        <span>Skyfoil</span>
      </button>
      <nav className="main-nav" aria-label="Primary">
        {nav.map(({ s, name, I }) => (
          <button
            key={s}
            title={name}
            className={m.screen === s ? 'active' : ''}
            aria-current={m.screen === s ? 'page' : undefined}
            onClick={() => (s === 'map' && m.screen === 'map' ? m.choose(null) : m.activate(s))}
          >
            <I size={21} strokeWidth={1.85} />
            <span>{name}</span>
            {s === 'route' && m.route.pts.length > 0 && <b>{m.route.pts.length}</b>}
          </button>
        ))}
      </nav>
      <div className="head-end">
        <IconButton
          title="Map settings"
          icon={Settings}
          active={overlay === 'settings'}
          click={() => m.open(overlay === 'settings' ? null : 'settings')}
        />
        <IconButton
          title="Help and data sources"
          icon={CircleHelp}
          active={overlay === 'help'}
          click={() => m.open(overlay === 'help' ? null : 'help')}
        />
        <IconButton
          title={expanded ? 'Collapse navigation' : 'Expand navigation'}
          icon={expanded ? PanelLeftClose : PanelLeftOpen}
          extra="rail-toggle"
          click={toggle}
        />
      </div>
    </header>
  )
}
type CursorBus = { current: (point: Coord | null) => void }
function Footer({ m, channel }: { m: Model; channel: CursorBus }) {
  const [cursor, setCursor] = useState<Coord | null>(null)
  useEffect(() => {
    channel.current = setCursor
    return () => {
      channel.current = () => {}
    }
  }, [channel])
  const v = m.view,
    p = cursor || v?.center || start
  const px =
    (v ? v.scale / (21614.57 * Math.cos((v.center.lat * Math.PI) / 180)) : 8) / (m.prefs.metric ? kmPerNm : 1)
  const dist =
    [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].filter((a) => a * px < 98).at(-1) ||
    0.05
  const expired = m.now > 0 && (m.now >= cycleEnd || m.now < cycleStart)
  return (
    <footer className="status-strip">
      <div className="scale-mark" title="Scale at map center">
        <span style={{ width: Math.round(px * dist) }} />
        {dist} {m.prefs.metric ? 'km' : 'NM'}
      </div>
      <span className="vline" />
      <div className="cursor" title={cursor ? 'Pointer coordinates' : 'Map center'}>
        <MapPinned size={14} />
        {coords(p, 4, m.prefs.dms)}
      </div>
      <div className="status-notice">
        <TriangleAlert size={14} />
        <span>{expired ? 'Expired data · ' : ''}Not for navigation</span>
      </div>
      <div className="attribution">
        <a target="_blank" rel="noreferrer" href="https://openfreemap.org/">
          OpenFreeMap
        </a>{' '}
        <a target="_blank" rel="noreferrer" href="https://openmaptiles.org/">
          © OpenMapTiles
        </a>{' '}
        <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">
          © OSM
        </a>{' '}
        <a target="_blank" rel="noreferrer" href="https://mapterhorn.com/attribution">
          © Mapterhorn
        </a>
      </div>
      <StatusButton m={m} />
    </footer>
  )
}
export default function Page() {
  const { cat, rev, errors, retry } = useCatalog()
  const [screen, setScreen] = useState<Screen>('map')
  const [back, returnTo] = useState<Screen | null>(null)
  const [pinned, pin] = useState(false)
  const returnToCrosshair = useRef(false)
  const origin = useRef<{ stage: 'half' | 'mini' | 'full'; view?: View; focus?: HTMLElement | null }>({
    stage: 'full',
  })
  const [selection, setSel] = useState<Selection | null>(null)
  const [recent, visits] = useState<string[]>([])
  const airportOpen = selection?.type === 'airport' ? selection.p.id : ''
  useEffect(() => {
    if (airportOpen) visits((prev) => [airportOpen, ...prev.filter((id) => id !== airportOpen)].slice(0, 25))
  }, [airportOpen])
  const [online, connect] = useState(navigator.onLine)
  useEffect(() => {
    const event = () => connect(navigator.onLine)
    window.addEventListener('online', event)
    window.addEventListener('offline', event)
    return () => {
      window.removeEventListener('online', event)
      window.removeEventListener('offline', event)
    }
  }, [])
  const [originalPage, original]=useState<import('./chartObjects').Original|null>(null)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [mode, setMode] = useState<Mode>('browse')
  const [filterLevel, cut] = useState<number | null>(null)
  const schedule = useSchedule()
  const noticeFeed = useNoticeFeed(cat, online)
  const library = useLibrary()
  const { prefs, route, plans, favorites } = library
  const startChart = pages?'sectional':'aero'
  const [layers, applyLayers] = useState<Filters>(() => ({ ...layerDefaults(startChart), ...prefs.byChart?.[startChart], ...(pages?{tfr:false}:{}) }))
  const { wx: rawWx, status, refresh, stationCheck } = useWeather(layers, selection?.type === 'airport' ? selection.p : undefined)
  const [health, reportHealth] = useState(clearHealth)
  const [chart, setChart] = useState<Chart>(startChart)
  const [lens, setLens] = useState<Coord | null>(null)
  const [loadingChart, setLoadingChart] = useState(false)
  const [measure, setMeasure] = useState<MeasurePoint[]>([])
  const [quietRoute, setQuietRoute] = useState(false)
  const profileCursor = useProfileCursor(route)
  const phaseMarkers = useMemo(
    () =>
      profileCursor.log.markers.map((marker) => ({
        marker,
        active: profileCursor.marker?.name === marker.name,
        hint: phaseInfo(marker, activeUnits(route)),
      })),
    [profileCursor.log, profileCursor.marker, route],
  )
  const [timeline, setTimeline] = useState(newTimeline)
  const [entryError, entryProblem] = useState('')
  useEffect(() => {
    setTimeline(newTimeline)
  }, [library.remote])
  const [edit, editLeg] = useState<import('./waypointEdit').PointEdit | null>(null)
  const [preview, updatePreview] = useState<Drop | null>(null)
  const [planView, place] = useState<PlanView | null>(null)
  const [plate, openPlate] = useState<PlateEntry | import('./privateDocuments').PrivateDocument | null>(null)
  const [destination, direct] = useState<Waypoint | null>(null)
  const [gps, position] = useState<PositionSample | null>(null)
  const [locationError, gpsError] = useState('')
  const sampleId = useRef(0)
  const [locating, locate] = useState(false)
  const [view, moved] = useState<View>()
  const cursorBus = useRef<(point: Coord | null) => void>(() => {})
  const [expanded, toggleRail] = useState(false)
  const installation = useInstalled()
  const [clockWarning, warnClock] = useState(false)
  const [now, tick] = useState(Date.now)
  const prices = useMemo(
    () => latestPrices(library.all<Provider>('provider/'), now, prefs.grade || '100LL'),
    [library.heads, prefs.grade, now],
  )
  const [advisoryFilters, setAdvisoryFilters] = useState(allAdvisories)
  const currentWx = useMemo(() => currentWeather(rawWx, status, now), [rawWx, status, now])
  const [tfrDetails, changeTfr] = useState<TfrStore>({})
  const tfrPending = useRef(new Set<string>())
  function loadTfr(id: string) {
    if (localFeed('tfr') || tfrPending.current.has(id)) return
    const mod = rawWx.notices.find((n) => n.notam_id === id)?.mod_abs_time || ''
    tfrPending.current.add(id)
    changeTfr((old) => ({ ...old, [id]: { ...old[id], busy: true } }))
    getTfrDetail(id, mod)
      .then((data) => changeTfr((old) => ({ ...old, [id]: { data } })))
      .catch(() => changeTfr((old) => ({ ...old, [id]: { ...old[id], busy: false, error: true } })))
      .finally(() => tfrPending.current.delete(id))
  }
  const wx = useMemo(
    () => ({
      ...currentWx,
      tfr: enrichTfr(currentWx.tfr, currentWx.notices, tfrDetails, now),
      airmet: filterAdvisories(currentWx.airmet, advisoryFilters, now),
    }),
    [currentWx, advisoryFilters, now, tfrDetails],
  )
  const [msg, say] = useState('')
  const [mobileStage, expand] = useState<'mini' | 'half' | 'full'>('half')
  const [stamps, updateStamps] = useState<ImageTimes>({})
  const hasTimeline = timedLayers.some((k) => layers[k])
  const port = useRef<MapPort | null>(null)
  const [navReady, register] = useState(false)
  const started = useRef(false),
    message = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const dragY = useRef<number | null>(null)
  const notice = useCallback((s: string) => {
    say(s)
    if (message.current) clearTimeout(message.current)
    message.current = setTimeout(() => say(''), 3600)
  }, [])
  useEffect(() => {
    let last = Date.now(),
      perf = performance.now()
    function step() {
      const time = Date.now(),
        p = performance.now()
      if (drifted(time, last, p - perf)) warnClock(true)
      last = time
      perf = p
      tick(time)
    }
    step()
    const t = setInterval(step, 15000)
    document.addEventListener('visibilitychange', step)
    window.addEventListener('pageshow', step)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', step)
      window.removeEventListener('pageshow', step)
      if (message.current) clearTimeout(message.current)
    }
  }, [])
  useEffect(() => {
    if (!rev || !view || !port.current || started.current) return
    const params = new URLSearchParams(location.search)
    const key=params.get('checkpoint')?.trim()
    if(key && !cat.extensions.has('fixes')&&!errors.includes('fixes'))return
    started.current = true
    register(true)
    if (params.has('view')) {
      try {
        const linked = decodeView(params)!
        setChart(linked.chart)
        applyLayers(linked.layers)
        cut(linked.level)
        port.current.go(linked.camera ? { type: 'camera', pos: linked.camera } : { type: 'us' })
      } catch (e) {
        entryProblem(e instanceof Error ? e.message : 'View link unavailable.')
        port.current.go({ type: 'us' })
      }
      return
    }
    if(key){
      const hits=exactSites(key)
      const p=chartPoint(cat,key) || (hits.length===1?chartPoint(cat,hits[0].key):undefined)
      if(!p){
        entryProblem(hits.length?'Multiple checkpoints match. Choose a state in Search.':'Checkpoint unavailable for this edition.')
        port.current.go({type:'us'})
        return
      }
      const primary=referenceOf(p)!.marks[0]
      const tac=params.has('chart') ? params.get('chart')==='terminal' : primary.sheet.endsWith('_TAC') || (flagPosition(primary).panel.inset?.grid[5]??0)>4500
      changeChart(tac?'terminal':'sectional')
      setSel({type:'nav',p})
      const z=Number(params.get('zoom'))
      requestAnimationFrame(()=>go(p,z>=2&&z<=16?z:tac?12.5:11.5))
      return
    }
    const { airport, error } = entryAirport(params, cat)
    const target = params.has('airport')
    if (error) entryProblem(error)
    const base = params.get('chart')?.toLowerCase()
    if (base && Object.hasOwn(charts, base)) changeChart(base as Chart)
    const rs = route
    if (error || (!target && params.has('us'))) {
      port.current.go({ type: 'us' })
    } else if (!target && !base && !routeError(rs, 1)) {
      setScreen('route')
      fit(rs.pts)
    } else if(pages&&!target) {
      port.current.go({type:'us'})
    } else if (airport) {
      const tab = ['Weather', 'Charts', 'Runways', 'Freqs', 'Overview', 'Field'].find(
        (k) => k.toLowerCase() === params.get('tab')?.toLowerCase(),
      )
      setSel({ type: 'airport', p: airport, tab })
      if (tab && tab !== 'Overview') expand('full')
      if (target || base) {
        const z = Number(params.get('zoom'))
        requestAnimationFrame(() => go(airport, z >= 2 && z <= 14 ? z : 10))
      }
    }
  }, [cat, rev, view, route,errors])
  function changeRoute(r: Route, name = 'edit route', savePoint?: Waypoint) {
    const old = route.pts.filter((p) => p.visual)
    const error =
      routeError(r) ||
      r.pts
        .filter((p) => p.visual)
        .map((p) => {
          const i = old.findIndex(
            (q) =>
              q.visual === p.visual &&
              p.edition === q.edition &&
              q.id === p.id &&
              q.lat === p.lat &&
              q.lon === p.lon,
          )
          if (i !== -1) {
            old.splice(i, 1)
            return ''
          }
          return pointRestriction(p, now)
        })
        .find(Boolean)
    if (error) {
      notice(error)
      return false
    }
    const next = prepareRoute(r)
    if (!isRoute(next)) {
      notice('Review the point details before continuing.')
      return false
    }
    setTimeline((t) => record(t, route, next, name))
    if (savePoint)
      library.putAll([
        { key: 'active', value: next },
        { key: 'point/' + savePoint.uid, value: savePoint },
      ])
    else library.put('active', next)
    return true
  }
  function undo(redo = false) {
    const state = travel(timeline, redo)
    if (!state) return
    setTimeline(state.timeline)
    library.put('active', state.plan)
    if (state.plan.pts.length && route.pts !== state.plan.pts) fit(state.plan.pts)
  }
  function savePlan(r: SavedRoute, link = false) {
    const key = 'plan/' + r.key
    const stored = library.put(key, r)
    if (link && stored)
      return library.put('active', { ...route, savedKey: r.key, savedRev: library.version(key) })
    return stored
  }
  function toggleFav(id: string) {
    const on = favorites.includes(id)
    if (library.put('fav/' + id, on ? null : id))
      notice(on ? 'Removed ' + id + ' from saved airports' : id + ' saved')
  }
  function open(o: Overlay) {
    setOverlay(o)
    if (o) searchRef.current?.blur()
  }
  function activate(s: Screen) {
    returnToCrosshair.current = false
    if (!pinned) rememberZone(undefined)
    if (!pinned) setSel(null)
    returnTo(null)
    setLens(null)
    setScreen(s)
    open(null)
    expand(s === 'map' ? 'half' : 'full')
    if (s !== 'route' || mode === 'measure') setMode('browse')
    if (s === 'weather' && !layers.wx) setLayers((l) => ({ ...l, wx: true }))
  }
  function restorePanel() {
    if (!back) return
    const saved = origin.current
    returnTo(null)
    setScreen(back)
    if (!pinned) setSel(null)
    expand(saved.stage)
    setMode('browse')
    requestAnimationFrame(() => {
      if (saved.view) port.current?.go({ type: 'camera', pos: { ...saved.view.center, zoom: saved.view.zoom } })
      if (saved.focus?.isConnected) saved.focus.focus({ preventScroll: true })
    })
  }
  const [zoneOrigin, rememberZone] = useState<View>()
  function fitZone(z: Zone) {
    rememberZone((old) => old ?? view)
    fit(zoneBounds(z))
  }
  function locateZone(z: Zone, p?: Coord) {
    choose({ type: 'point', zone: z, p: p ?? labelPoint(z) })
    if (p) go(p, 10)
    else fitZone(z)
  }
  function previousZoneView() {
    if (!zoneOrigin) return
    const saved = zoneOrigin
    rememberZone(undefined)
    if (back) restorePanel()
    else {
      choose(null)
      requestAnimationFrame(() =>
        port.current?.go({ type: 'camera', pos: { ...saved.center, zoom: saved.zoom } }),
      )
    }
  }
  function choose(sel: Selection | null) {
    if (sel?.type !== 'point' || !sel.zone) rememberZone(undefined)
    else rememberZone((old) => old ?? view)
    if (!sel && returnToCrosshair.current) {
      returnToCrosshair.current = false
      requestAnimationFrame(() => port.current?.focus())
    }
    if (sel && screen !== 'map') {
      returnTo(screen)
      origin.current = { stage: mobileStage, view, focus: document.activeElement as HTMLElement }
    }
    if (!sel) returnTo(null)
    if (!sel || selection !== sel) pin(false)
    setLens(null)
    open(null)
    setSel(sel)
    setScreen('map')
    expand(
      (sel && screen !== 'map') || (sel?.type === 'airport' && sel.tab) || sel?.type === 'weather'
        ? 'full'
        : 'half',
    )
    setMode('browse')
  }
  const editorReturn = useRef<{
    focus: HTMLElement | null
    scroll: [HTMLElement, number][]
    editedPoint?: number
  }>({ focus: null, scroll: [] })
  function focusEditedPoint(index: number) {
    const row = document.querySelector<HTMLElement>(
      '.route-page:not([hidden]) [data-route-point="' + index + '"]',
    )
    if (!row?.offsetWidth) return
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    row.focus({ preventScroll: true })
  }
  function fit(p: Coord[], offset = true, zoom?: number, editedPoint?: number) {
    const narrow = window.matchMedia('(max-width:720px)').matches
    if (offset && narrow) {
      const dlg = document.querySelector('.route-page:not([hidden])')
      const focus = document.activeElement
      if (editedPoint != null) {
        // A confirmed edit replaces or inserts a row. The old dialog
        // button no longer exists by the time the user returns.
        editorReturn.current = { focus: null, scroll: [], editedPoint }
      } else if (dlg && mobileStage === 'full') {
        editorReturn.current = {
          focus: focus instanceof HTMLElement && dlg.contains(focus) ? focus : null,
          scroll: Array.from(dlg.querySelectorAll<HTMLElement>('.scroll-pane:not([hidden])'), (node) => [
            node,
            node.scrollTop,
          ]),
        }
      }
      expand('half')
    }
    requestAnimationFrame(() => {
      port.current?.go(
        zoom != null && p[0]
          ? { type: 'camera', pos: { ...p[0], zoom }, offset }
          : { type: 'fit', pts: p, offset },
      )
      if (!narrow && editedPoint != null) focusEditedPoint(editedPoint)
    })
  }
  function returnToEdit() {
    expand('full')
    const { focus, scroll, editedPoint } = editorReturn.current
    requestAnimationFrame(() => {
      if (editedPoint != null) return focusEditedPoint(editedPoint)
      for (const [node, top] of scroll) if (node.isConnected) node.scrollTop = top
      if (focus?.isConnected && focus.offsetWidth) focus.focus({ preventScroll: true })
    })
  }
  function go(p: Coord, zoom?: number) {
    if (zoom != null) port.current?.go({ type: 'camera', pos: { ...p, zoom }, offset: true })
    else port.current?.go({ type: 'center', pos: p, offset: true })
  }
  function show(p: NavPoint, tab?: string, zoom = false, print?:import('./chartObjects').PrintRecord) {
    choose('lid' in p ? { type: 'airport', p, tab, print } : { type: 'nav', p, print })
    if (zoom || !view || view.zoom < 7.3) {
      const ref=referenceOf(p)
      go(p,ref ? chart==='terminal'?12.5:11.5 : 10)
    }
    else {
      const { x, y } = project(view, p)
      const phone = window.matchMedia('(max-width: 720px)').matches
      const margin = screen === 'map' && !selection && !phone ? Math.min(187, view.width * 0.24) : 0
      if (x < 60 + margin || x > view.width - 65 - margin || y < 55 || y > view.height * (phone ? 0.45 : 0.9))
        go(p)
    }
  }
  function insertPoint(drop: Drop) {
    if (!validPos(drop.point)) {
      notice('Choose a point within map coverage.')
      return
    }
    if (!drop.replace && route.pts.length >= 75) {
      notice('75-point limit reached. Remove a point before inserting.')
      return
    }
    editLeg({ ...drop, base: route, revision: library.version('active') })
    updatePreview(drop.dragged ? drop : null)
  }
  function focusMap() {
    open(null)
    expand('mini')
    requestAnimationFrame(() => port.current?.focus())
  }
  function inspectCenter() {
    const p = port.current?.getView()?.center || view?.center
    if (!p) return
    if (mode === 'add' && !overlay && !lens && validPos(p)) {
      setMode('browse')
      choose({ type: 'point', p })
      returnToCrosshair.current = true
      expand('full')
      requestAnimationFrame(() => document.getElementById('map-inspection')?.focus({ preventScroll: true }))
      notice('Map center selected. Choose Add to route to confirm.')
      return
    }
    const inspect = mode === 'browse' && !overlay && !lens && validPos(p)
    mapClick(p)
    if (inspect) {
      returnToCrosshair.current = true
      expand('full')
      requestAnimationFrame(() => document.getElementById('map-inspection')?.focus({ preventScroll: true }))
    }
  }
  function add(p: Waypoint, at = route.pts.length) {
    setLens(null)
    const pts = insert(route.pts, at, [p])
    if (!changeRoute({ ...route, pts }, (at < route.pts.length ? 'insert ' : 'add ') + p.id)) return false
    if (returnToCrosshair.current) {
      returnToCrosshair.current = false
      requestAnimationFrame(() => port.current?.focus())
    }
    setScreen('route')
    returnTo(null)
    if (!pinned) setSel(null)
    open(null)
    // A single Append or Insert must not turn subsequent map clicks into route edits.
    if (mode !== 'add') setMode('browse')
    expand(document.activeElement?.matches('.map-touch') ? 'mini' : 'half')
    notice((at < route.pts.length ? 'Inserted ' : 'Added ') + p.id + ' · ' + pts.length + ' / 75')
    if (pts.length > 1) fit(pts)
    else go(p, Math.max(8, Math.min(10, view?.zoom || 9.5)))
    return true
  }
  function setLayers(update: Filters | ((before: Filters) => Filters), density = prefs.density) {
    const next = typeof update === 'function' ? update(layers) : update
    applyLayers(next)
    library.put('prefs', { ...prefs, density, byChart: { ...prefs.byChart, [chart]: next } })
  }
  function layer(k: keyof Filters, value?: boolean) {
    setLayers((l) => ({ ...l, [k]: value ?? !l[k] }))
    if (imageProducts.some((p) => p === k)) updateStamps((prev) => ({ ...prev, [k]: undefined }))
  }
  function changeChart(k: Chart) {
    setLens(null)
    setChart(k)
    setOverlay(null)
    if (k !== chart) {
      applyLayers(layersFor(k, prefs.byChart, layers))
      reportHealth(clearHealth)
    }
  }
  function toggleLens() {
    if (lens) {
      setLens(null)
      return
    }
    if (!view || !charts[chart].server) return
    const selected = selection && selection.type !== 'leg' && screen === 'map' ? selection.p : null
    const q = selected ? project(view, selected) : null
    const p =
      selected && q && q.x > 0 && q.x < view.width && q.y > 0 && q.y < view.height ? selected : view.center
    if (window.matchMedia('(max-width:720px)').matches) choose(null)
    open(null)
    setMode('browse')
    setLens(p)
  }
  function home() {
    choose(null)
    requestAnimationFrame(() => port.current?.go({ type: 'us' }))
  }
  const profileOrigin = useRef<
    { focus: HTMLElement | null; view?: View; path: string; map: boolean } | undefined
  >(undefined)
  const profileVisible =
    profileCursor.open && screen === 'route' && mode === 'browse' && !lens && route.pts.length > 1
  function toggleProfile(next: boolean) {
    if (next) {
      if (route.pts.length < 2) return
      profileOrigin.current = {
        focus: document.activeElement as HTMLElement | null,
        view,
        path: profileCursor.path,
        map: screen !== 'route',
      }
      if (screen !== 'route') activate('route')
      setMode('browse')
      setLens(null)
      profileCursor.expand(true)
      requestAnimationFrame(() => fit(route.pts, false))
    } else {
      profileCursor.expand(false)
      const restore = profileOrigin.current
      if (restore?.map) choose(null)
      requestAnimationFrame(() => {
        if (restore?.view && restore.path === profileCursor.path)
          port.current?.go({ type: 'camera', pos: { ...restore.view.center, zoom: restore.view.zoom } })
        if (restore?.focus?.isConnected) restore.focus.focus({ preventScroll: true })
      })
    }
  }
  function showPhase(p: PhaseEvent) {
    const event = profileCursor.log.markers.find((e) => e.name === p.name)
    if (!event) return
    profileCursor.move(event.nm, event.name)
    if (!profileVisible && screen === 'route') fit([event.point], true, Math.max(9, view?.zoom || 0))
    else go(event.point, Math.max(9, view?.zoom || 0))
  }
  function mapClick(p: Coord, h?: HitData) {
    if (overlay) {
      open(null)
      return
    }
    if (lens) {
      setLens(p)
      return
    }
    if (h?.type === 'phase') {
      if (mode === 'browse') showPhase(h.p)
      return
    }
    if (profileVisible && view && (!h || h.type === 'point' || h.type === 'airspace')) {
      const hit = profileDistance(view, route.pts, p, window.matchMedia('(pointer:coarse)').matches ? 15 : 9)
      if (hit != null) {
        profileCursor.move(hit)
        return
      }
    }
    if (h?.type === 'point' && 'kind' in h.p && 'id' in h.p) {
      const wp = h.p as Waypoint
      const known = wp.visual
        ? chartPoints(cat).find(
            (q) => q.visual === wp.visual && q.edition === wp.edition && q.lat === wp.lat && q.lon === wp.lon,
          )
        : cat.exact(wp.id).find((q) => toWay(q).kind === wp.kind && distance(q, wp) < 0.01)
      if (known) h = { type: 'nav', p: known }
      else p = wp
    }
    const actual = h?.type === 'nav' || h?.type === 'weather' ? h.p : p
    if (mode === 'measure') {
      if (!validPos(actual)) {
        notice('Choose a point in the US map area.')
        return
      }
      const arr = measure.length >= 2 ? [] : measure
      setMeasure([
        ...arr,
        { lat: actual.lat, lon: actual.lon, id: h?.type === 'nav' ? h.p.id : coords(p, 2, prefs.dms) },
      ])
      return
    }
    if (!validPos(actual) && h?.type !== 'airspace') {
      notice('This map covers the 48 contiguous states.')
      return
    }
    if (mode === 'add') {
      if (h?.type === 'nav') {
        add(toWay(h.p))
        return
      }
      const wp = asUserPoint(p) || ('visual' in p && p.visual ? (p as Waypoint) : pointWay(p))
      add(wp)
      return
    }
    if (h?.type === 'nav') {
      show(h.p, h.tab, false, h.print)
      return
    }
    if(h?.type==='reference'){
      // A label can be offset from the point it identifies.
      if(h.p.source!=='print'||'activity' in h.p)p={lat:h.p.lat,lon:h.p.lon}
      choose({type:'point',p,reference:h.p})
    }
    else if (h?.type === 'weather' || h?.type === 'leg') choose(h)
    else choose({ type: 'point', p, zone: h?.type === 'airspace' ? h.p : undefined })
    if (view) {
      const { x, y } = project(view, p)
      const phone = window.matchMedia('(max-width: 720px)').matches
      const margin = screen === 'map' && !selection && !phone ? Math.min(187, view.width * 0.24) : 0
      if (x < 48 + margin || x > view.width - 48 - margin || (phone && y > view.height * 0.5)) go(p)
    }
  }
  function findMe() {
    if (gps) {
      place(null)
      choose(null)
      port.current?.go({ type: 'camera', pos: { ...gps, zoom: 11 } })
      return
    }
    sample()
  }
  async function sample() {
    if (locating) return
    const n = ++sampleId.current
    locate(true)
    gpsError('')
    try {
      const q = await requestPosition(navigator.geolocation)
      if (n !== sampleId.current) return
      place(null)
      position(q)
      choose(null)
      port.current?.go({ type: 'camera', pos: { lat: q.lat, lon: q.lon, zoom: 11 } })
      notice('Single sample · ' + zTime(q.time, true) + ' · ' + accuracyText(q))
    } catch (e) {
      if (n !== sampleId.current) return
      const message = e instanceof Error ? e.message : 'Could not read device location.'
      gpsError(message)
      notice(message)
    } finally {
      if (n === sampleId.current) locate(false)
    }
  }
  function clearSample() {
    ++sampleId.current
    position(null)
    locate(false)
    gpsError('')
  }
  function startMeasure(fromKey = false) {
    setLens(null)
    if (mode === 'measure') {
      setMode('browse')
      setMeasure([])
      return
    }
    if (fromKey || document.activeElement?.matches(':focus-visible'))
      requestAnimationFrame(() => port.current?.focus())
    setMode('measure')
    open(null)
    setMeasure([])
    setScreen('map')
    returnTo(null)
    pin(false)
    setSel(null)
  }
  useEffect(() => {
    if (mode === 'add') expand('half')
  }, [mode])
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    if (
      e.isComposing ||
      plate ||
      edit ||
      document.querySelector('dialog[open]') ||
      e.metaKey ||
      e.ctrlKey ||
      e.defaultPrevented
    )
      return
    if (e.key === 'Escape') {
      if (destination) direct(null)
      else if (overlay) open(null)
      else if (lens) setLens(null)
      else if (profileVisible) toggleProfile(false)
      else if (profileCursor.marker) profileCursor.clear()
      else if (planView && !panel) place(null)
      else if (mode !== 'browse') setMode('browse')
      else if (document.activeElement?.matches('input,select,textarea'))
        (document.activeElement as HTMLElement).blur()
      else if (back) restorePanel()
      else choose(null)
      return
    }
    if ((e.target as Element).matches('input,select,textarea,[contenteditable=true]') || destination) return
    const shortcut = mapKey(prefs.shortcuts, e)
    if (!shortcut) return
    if (e.altKey && ['/', 'z', 'l', 'm', 'f', 'p', 'u', '?', '+', '=', '-'].includes(shortcut))
      e.preventDefault()
    if (e.repeat && !['+', '=', '-'].includes(shortcut)) return
    switch (shortcut) {
      case '/':
        e.preventDefault()
        searchRef.current?.focus()
        break
      case 'z':
        toggleLens()
        break
      case 'l':
        open(overlay === 'layers' ? null : 'layers')
        break
      case 'm':
        startMeasure(true)
        break
      case 'f':
        activate('route')
        break
      case 'p':
        activate('plates')
        break
      case 'u':
        home()
        break
      case '?':
        open('help')
        break
      case '+':
      case '=':
      case '-':
        if (e.altKey || !(e.target as HTMLElement).closest('.leaflet-container'))
          port.current?.go({ type: 'zoom', amount: shortcut === '-' ? -1 : 1 })
        break
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const m: Model = {
    original,
    noticeFeed,
    schedule,
    cat,
    profileCursor,
    showPhase,
    toggleProfile,
    rev,
    now,
    clockWarning,
    recent,
    clearRecent: () => visits([]),
    prices,
    wx,
    tfrDetails,
    loadTfr,
    rawWx,
    stationCheck,
    currentWx,
    advisoryFilters,
    setAdvisoryFilters,
    status,
    layers,
    chart,
    health,
    online,
    placement: planView ?? undefined,
    lensActive: !!lens,
    view,
    screen,
    selection,
    favorites,
    prefs,
    route,
    quietRoute,
    toggleRouteLabels: () => setQuietRoute((v) => !v),
    plans,
    mode,
    refresh,
    notice,
    toggleFav,
    show,
    add,
    insertPoint,
    inspectCenter,
    focusMap,
    activate,
    layer,
    go,
    choose,
    locateZone,
    fitZone,
    previousZoneView: zoneOrigin ? previousZoneView : undefined,
    open,
    fit,
    returnToEdit,
    changeRoute,
    timeline,
    undo,
    installation,
    savePlan,
    library,
    openPlate,
    overlayPlan: (plan) => {
      if (!canPlace(plan.entry, Date.now(), 1) || clockWarning) {
        notice('Check the clock and chart edition.')
        return
      }
      openPlate(null)
      choose(null)
      place(plan)
      fit(regionBounds(plan.world), false)
    },
    setMode,
    direct,
  }
  useViewHistory(m, navReady, filterLevel, (state) => {
    const a = state.airport && cat.indexed.get(state.airport)
    setOverlay(null)
    setLens(null)
    direct(null)
    editLeg(null)
    updatePreview(null)
    setChart(state.chart)
    reportHealth(clearHealth)
    cut(state.level)
    applyLayers({ ...defaultFilters, ...state.layers })
    setSel(a ? { type: 'airport', p: a, tab: state.tab } : null)
    returnTo(null)
    pin(false)
    setScreen(state.screen)
    setMode('browse')
    expand((a && state.tab) || state.screen !== 'map' ? 'full' : 'half')
    if (state.center && state.zoom != null) {
      const pos = { ...state.center, zoom: state.zoom }
      requestAnimationFrame(() => port.current?.go({ type: 'camera', pos }))
    } else if (a) requestAnimationFrame(() => go(a, 10))
    else if (state.screen === 'map') {
      const params = new URLSearchParams(location.search)
      if (params.has('view')) {
        try {
          const linked = decodeView(params)
          if (linked?.camera) {
            port.current?.go({ type: 'camera', pos: linked.camera })
            return
          }
        } catch {}
      }
      if (params.has('us')) port.current?.go({ type: 'us' })
    }
  })
  const references=useMapReferences(view,chart,layers,!!(planView&&!planView.hidden&&canPlace(planView.entry,now,1)&&!clockWarning))
  const scene: Scene = useMemo(() => {
    const p = selection?.type === 'leg' ? null : selection?.p
    const focus: Scene['focus'] =
      (profileVisible || (!!profileCursor.marker && (!selection || screen === 'route'))) && profileCursor.point
        ? { id: '', kind: 'point', point: profileCursor.point }
        : screen !== 'map' || !p
          ? null
          : selection?.type === 'airport'
            ? { id: selection.p.id, kind: 'airport', point: p }
            : selection?.type === 'nav'
              ? { id: selection.p.id, kind: 'freq' in selection.p ? 'nav' : 'fix', point: p }
              : { id: '', kind: 'point', point: p }
    return {
      catalog: cat,
      references,
      prices,
      custom: library.custom,
      density: prefs.density,
      revision: rev,
      layers,
      chart,
      focus,
      route: route.pts,
      quietRoute,
      probing: profileVisible,
      phases: mode === 'browse' ? phaseMarkers : undefined,
      measure: mode === 'measure' ? measure : [],
      gps: planView ? null : gps,
      planView:
        planView && !planView.hidden && canPlace(planView.entry, now, 1) && !clockWarning ? planView : null,
      weather: wx,
      radar: pickedTime(wx.radar, stamps.radar),
      frames: Object.fromEntries(imageProducts.map((k) => [k, pickedTime(wx[k], stamps[k])])),
      fahrenheit: prefs.fahrenheit,
      metric: prefs.metric,
      opac: prefs.opac,
      now,
      filterLevel,
      selectedZone: selection?.type === 'point' && screen === 'map' ? selection.zone || null : null,
    }
  }, [
    cat,
    rev,
    layers,
    references,
    chart,
    selection,
    quietRoute,
    phaseMarkers,
    profileVisible,
    profileCursor.point,
    profileCursor.marker,
    route.pts,
    prices,
    library.custom,
    measure,
    mode,
    gps,
    planView,
    clockWarning,
    wx,
    prefs,
    screen,
    now,
    stamps,
    filterLevel,
  ])
  const panel = screen !== 'map' || selection !== null
  const drill = screen === 'map' && !!selection
  const companion = drill && back === 'route'
  const detailModel = back ? { ...m, choose: (s: Selection | null) => (s ? choose(s) : restorePanel()) } : m
  const statusError = (
    ['tfr', 'pirep', 'sigmet', 'airmet', ...timedLayers, 'wx', 'wind', 'temperature', 'spread'] as const
  ).filter(
    (k) =>
      layers[k] && !localFeed(k) &&
      status[k === 'wx' || k === 'wind' || k === 'temperature' || k === 'spread' ? 'metar' : k]?.error,
  )
  return (
    <main
      className={
        'app' +
        (hasTimeline ? ' with-radar' : '') +
        (companion ? ' has-companion' : '') +
        (prefs.lowLight ? ' low-light' : '') +
        (panel ? ' has-panel' : '') +
        (overlay ? ' has-overlay' : '') +
        (expanded ? ' rail-open' : '')
      }
    >
      <Header m={m} overlay={overlay} expanded={expanded} toggle={() => toggleRail((v) => !v)} />
      <div className="instruments" role="toolbar" aria-label="Map tools">
        <button
          className={'basemap' + (overlay === 'chart' ? ' on' : '')}
          aria-label={'Map type · ' + charts[chart].name}
          title="Map type"
          aria-expanded={overlay === 'chart'}
          onClick={() => open(overlay === 'chart' ? null : 'chart')}
        >
          <Layers size={19} />
          <span>{charts[chart].name}</span>
          <ChevronDown size={14} />
        </button>
        <button
          className={'layer-button' + (overlay === 'layers' ? ' on' : '')}
          aria-label="Layers"
          aria-expanded={overlay === 'layers'}
          title={titled(prefs.shortcuts, 'Map layers', 'L')}
          onClick={() => open(overlay === 'layers' ? null : 'layers')}
        >
          <SlidersHorizontal size={17} />
          <span>Layers</span>
        </button>
        <button
          className={'fpl-button' + (screen === 'route' ? ' on' : '')}
          title={titled(prefs.shortcuts, 'Flight plan', 'F')}
          onClick={() => (screen === 'route' ? choose(null) : activate('route'))}
        >
          FPL{route.pts.length > 0 && <b>{route.pts.length}</b>}
        </button>
        <button
          className="us48"
          onClick={home}
          aria-label="Show all 48 contiguous states"
          title={titled(prefs.shortcuts, 'Fit contiguous US', 'U')}
        >
          <USShape />
          <span>US 48</span>
        </button>
        <span className="divider" />
        <IconButton
          title={titled(prefs.shortcuts, 'Measure distance and bearing', 'M')}
          icon={Ruler}
          active={mode === 'measure'}
          size={20}
          click={() => startMeasure()}
        />
        <IconButton
          title="Map settings"
          extra="top-settings"
          icon={Settings}
          active={overlay === 'settings'}
          click={() => open(overlay === 'settings' ? null : 'settings')}
        />
        <button
          className={'legend-button' + (overlay === 'legend' ? ' on' : '')}
          title="Map legend"
          aria-label="Map legend"
          onClick={() => open(overlay === 'legend' ? null : 'legend')}
        >
          <BookOpen size={18} />
          <span>Legend</span>
        </button>
        <div className="utc" title="Coordinated Universal Time">
          <Clock3 size={15} />
          <time suppressHydrationWarning>{now ? zTime(now).slice(0, 5) : '--:--'}</time>
          <span>UTC</span>
        </div>
        <SearchBar m={m} searchRef={searchRef} />
        <IconButton
          title={
            gps ? 'Last position · ' + zTime(gps.time, true) + ' · ' + accuracyText(gps) : 'Find my location'
          }
          icon={locating ? LoaderCircle : LocateFixed}
          size={21}
          extra={'top-locate ' + (locating ? 'spin' : '')}
          active={!!gps}
          disabled={locating}
          click={findMe}
        />
      </div>
      <div
        className={
          'workspace ' + (panel ? 'panel-' + mobileStage : '') + (profileVisible ? ' profile-in-view' : '')
        }
      >
        <div id="profile-host" />
        <ChartMap
          scene={scene}
          dms={prefs.dms}
          edit={preview}
          release={insertPoint}
          inspect={inspectCenter}
          allowDrag={!overlay && !edit && !lens && mode !== 'measure' && route.pts.length > 1}
          port={port}
          onClick={mapClick}
          onLoading={setLoadingChart}
          onHealth={(primary, fallback, native) => reportHealth({ primary, fallback, native })}
          lensActive={!!lens}
          onMove={moved}
          onCursor={(p) => cursorBus.current(p)}
          mode={mode}
        />
        {view && charts[chart].server && (
          <ChartReader
            view={view}
            m={m}
            switchChart={changeChart}
            retry={() => port.current?.retry()}
            chart={chart}
            point={lens}
            setPoint={setLens}
            toggle={toggleLens}
            loading={loadingChart}
            showChart={() => {
              const loc = screen === 'map' && selection?.type === 'airport' ? selection.p : view.center
              const { x, y } = project(view, loc)
              const p = x >= 0 && y >= 0 && x < view.width && y < view.height ? loc : view.center
              port.current?.go({
                type: 'camera',
                pos: { ...p, zoom: Math.max(charts[chart].min + 0.75, chart === 'sectional' ? 9.5 : 0) },
                offset: !!panel,
              })
            }}
            labels={layers.labels || layers.altitude}
            toggleLabels={() =>
              setLayers((l) => {
                const on = !(l.labels || l.altitude)
                return { ...l, labels: on, altitude: on }
              })
            }
          />
        )}
        <aside
          hidden={!panel}
          onClickCapture={(e) => {
            if (
              (e.target as Element).closest(
                '.tabs button,.section-action,.diagram-open,.inline-link,.filter-block,.route-search,.chips,.profile-expander',
              )
            )
              expand('full')
          }}
          className={
            'surface inspector ' + (selection?.type === 'airport' && screen === 'map' ? 'airport-card' : '')
          }
          aria-label={screen === 'map' ? 'Map details' : screen}
        >
          <div
            className="mobile-grip"
            onPointerDown={(e) => {
              dragY.current = e.clientY
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerUp={(e) => {
              if (dragY.current == null) return
              const dy = e.clientY - dragY.current
              dragY.current = null
              expand(
                dy > 22
                  ? mobileStage === 'full'
                    ? 'half'
                    : 'mini'
                  : dy < -22
                    ? mobileStage === 'mini'
                      ? 'half'
                      : 'full'
                    : mobileStage === 'full'
                      ? 'half'
                      : 'full',
              )
            }}
          >
            <button
              aria-label={mobileStage === 'full' ? 'Reduce panel' : 'Expand panel'}
              onClick={(e) => {
                if (e.detail === 0) expand(mobileStage === 'full' ? 'half' : 'full')
              }}
            />
          </div>
          <Slot name="airports" show={screen === 'airports'}>
            <Airports m={m} />
          </Slot>
          <Slot name="plates" show={screen === 'plates'}>
            <Plates m={m} />
          </Slot>
          <Slot name="route" show={screen === 'route' || companion}>
            <FlightPlan m={m} />
          </Slot>
          <Slot name="weather" show={screen === 'weather'}>
            <WeatherPanel m={m} />
          </Slot>
          <Slot name="saved" show={screen === 'saved'}>
            <Saved m={m} />
          </Slot>
          {drill && selection && (
            <div
              className="dock-page selection-page"
              id="map-inspection"
              tabIndex={-1}
              role="region"
              aria-label={
                selection.type === 'point'
                  ? 'Map location · ' + coords(selection.p, 4, m.prefs.dms)
                  : 'Map selection'
              }
            >
              <DetailBar m={m} back={back} pinned={pinned} pin={() => pin(!pinned)} restore={restorePanel} />
              {companion && <RouteStrip m={m} />}
              <PaneLoader close={() => choose(null)}>
                {selection.type === 'airport' ? (
                  <AirportCard
                    key={selection.p.id}
                    m={detailModel}
                    a={selection.p}
                    initial={selection.tab}
                    onTab={(value) => {
                      setSel({ ...selection, tab: value })
                      expand('full')
                    }}
                  />
                ) : (
                  <Inspector
                    key={
                      selection.type === 'point'
                        ? [selection.p.lat, selection.p.lon, selection.zone && zoneKey(selection.zone)].join(
                            '@',
                          )
                        : selection.type
                    }
                    m={detailModel}
                    item={selection}
                  />
                )}
              </PaneLoader>
            </div>
          )}
        </aside>
        {!rev && !errors.length && (
          <div className="load-card surface">
            <Loading>Loading FAA data…</Loading>
          </div>
        )}
        <div className="right-tools">
          <div className="compass" title="North up">
            <CompassRose />
          </div>
          <div className="surface tool-stack mobile-usa">
            <button onClick={home} title="Show contiguous US" aria-label="US 48">
              <USShape />
            </button>
          </div>
          <div className="surface tool-stack mobile-map-tools">
            <IconButton
              title={
                gps
                  ? 'Last position · ' + zTime(gps.time, true) + ' · ' + accuracyText(gps)
                  : 'Find my location'
              }
              icon={locating ? LoaderCircle : LocateFixed}
              size={21}
              extra={locating ? 'spin' : ''}
              active={!!gps}
              disabled={locating}
              click={findMe}
            />
            <IconButton
              title={titled(prefs.shortcuts, 'Measure distance and bearing', 'M')}
              icon={Ruler}
              active={mode === 'measure'}
              size={21}
              click={() => startMeasure()}
            />
          </div>
          <div className="surface tool-stack">
            <IconButton
              icon={Plus}
              title="Zoom in"
              size={22}
              click={() => port.current?.go({ type: 'zoom', amount: 1 })}
            />
            <IconButton
              icon={Minus}
              title="Zoom out"
              size={22}
              click={() => port.current?.go({ type: 'zoom', amount: -1 })}
            />
          </div>
        </div>
        <div className="lower-map">
          {mode === 'measure' && (
            <div className="measure surface" aria-live="polite">
              <div>
                <Ruler size={18} />
                <strong>
                  {measure.length === 2
                    ? rangeText(distance(measure[0], measure[1]), m.prefs.metric) +
                      ' · ' +
                      (distance(measure[0], measure[1]) < 0.01
                        ? 'Course undefined'
                        : deg(bearing(measure[0], measure[1])) + 'T')
                    : measure.length
                      ? 'Choose the second point'
                      : 'Choose a starting point'}
                </strong>
                {measure.length > 0 && (
                  <IconButton
                    title="Undo point"
                    icon={Undo2}
                    click={() => setMeasure(measure.slice(0, -1))}
                    size={17}
                  />
                )}
                <Close title="End measurement" click={() => startMeasure()} />
              </div>
              {measure.length > 0 && (
                <p>
                  {measure.map((p) => p.id).join('  –  ')}
                  {measure.length === 2 ? ' · Select again to restart' : ''}
                </p>
              )}
            </div>
          )}
          {mode === 'add' && (
            <div className="adding surface">
              <MapPinned size={17} />
              <b>Map adds waypoints</b>
              <button onClick={() => setMode('browse')}>Done</button>
            </div>
          )}
          {profileCursor.marker && !profileVisible && mode === 'browse' && !selection && (
            <div className="map-phase surface">
              <button className="inline-link" onClick={() => toggleProfile(true)} title="Open route profile">
                {phaseInfo(profileCursor.marker, activeUnits(route))}
              </button>
              <Close title="Dismiss phase details" click={profileCursor.clear} />
            </div>
          )}
          {planView && (
            <div
              className={'placed-plan surface' + (!scene.planView ? ' folded' : '')}
              aria-label="Plate overlay controls"
              role="group"
            >
              <div>
                <button
                  className="inline-link plan-caption"
                  onClick={() => openPlate(planView.entry)}
                  title={'Read ' + planView.entry.plate[1]}
                >
                  {planView.entry.airport} · {planView.entry.plate[1]}
                  <small>
                    FAA {planView.entry.cycle} · {scene.planView ? 'Plan crop' : 'Hidden'} · GPS off
                  </small>
                </button>
                <button
                  className="inline-link"
                  aria-label={planView.hidden ? 'Show plate overlay' : 'Hide plate overlay'}
                  disabled={!!overlayReason(planView.entry, now, 1, clockWarning)}
                  onClick={() => place({ ...planView, hidden: !planView.hidden })}
                >
                  {planView.hidden ? 'Show' : 'Hide'}
                </button>
                <Close title="Remove plate overlay" click={() => place(null)} />
              </div>
              {scene.planView ? (
                <>
                  <span title="Bounding box only · insets excluded">
                    {cropExtent(planView.world)} · cropped
                  </span>
                  <div>
                    <button
                      title="Fit plan view"
                      className="inline-link"
                      onClick={() => fit(regionBounds(planView.world), true)}
                    >
                      Fit
                    </button>
                    <input
                      type="range"
                      aria-label="Plate opacity"
                      min="10"
                      max="100"
                      value={Math.round(planView.opacity * 100)}
                      onChange={(e) => place({ ...planView, opacity: +e.target.value / 100 })}
                    />
                    <b>{Math.round(planView.opacity * 100)}%</b>
                    <button
                      className="inline-link"
                      aria-label="Open map legend"
                      aria-expanded={overlay === 'legend'}
                      onClick={() => open(overlay === 'legend' ? null : 'legend')}
                    >
                      Legend
                    </button>
                  </div>
                </>
              ) : (
                overlayReason(planView.entry, now, 1, clockWarning) && (
                  <span role="alert">
                    Overlay off · {overlayReason(planView.entry, now, 1, clockWarning)}. Check the current
                    index.
                  </span>
                )
              )}
            </div>
          )}
          {hasTimeline && <ImageryControls m={m} stamps={stamps} update={updateStamps} />}
          {filterLevel !== null && (
            <button className="filter-indicator surface" onClick={() => cut(null)}>
              <span>
                Filter {number(filterLevel)} ft MSL · Plan {number(route.alt)} ft
                <small>AGL and unknown limits unevaluated</small>
              </span>
              <X size={15} />
            </button>
          )}
          {errors.length > 0 ? (
            <button className="filter-indicator surface warn-inline" onClick={retry}>
              Missing {errors.join(', ')} · Retry
            </button>
          ) : (
            statusError.length > 0 && (
              <button className="filter-indicator surface warn-inline" onClick={() => refresh()}>
                {statusError.join(', ').toUpperCase()} update failed · Retry
              </button>
            )
          )}
          {!scene.planView && <MapKey m={m} expanded={overlay === 'legend'} />}
        </div>
        {hasTimeline && (overlay || (panel && mobileStage === 'full')) && (
          <div className={'panel-radar ' + (overlay ? 'overlay-radar' : '')}>
            <RadarStrip m={m} stamps={stamps} />
          </div>
        )}
        {overlay && (
          <PaneLoader close={() => open(null)}>
            <PanelOverlay
              kind={overlay}
              m={m}
              chooseChart={changeChart}
              changeLayers={setLayers}
              changePrefs={(p) => {
                library.put('prefs', p)
              }}
              level={filterLevel}
              changeLevel={cut}
              clearLocation={clearSample}
              sample={sample}
              locationError={locationError}
              locating={locating}
              gps={gps}
            />
          </PaneLoader>
        )}
        <LibraryWarning m={m} />
        {!!installation.status?.failures.length && overlay !== 'status' && (
          <button className="library-warning" onClick={() => m.open('status')}>
            Local data check failed · Review status
          </button>
        )}
        {(entryError || errors.includes('airports')) && (
          <div className="entry-alert" role="alert">
            <b>
              {errors.includes('airports')
                ? 'Airport data unavailable. ' + (new URLSearchParams(location.search).get('airport') || '')
                : entryError}
            </b>
            <p>Coverage includes the contiguous 48 states and DC.</p>
            <div className="row-actions">
              {errors.includes('airports') ? (
                <button className="secondary" onClick={retry}>
                  Retry loading
                </button>
              ) : (
                <>
                  <button
                    className="primary"
                    onClick={() => {
                      entryProblem('')
                      searchRef.current?.focus()
                    }}
                  >
                    Search airports
                  </button>
                  <button
                    className="secondary"
                    onClick={() => {
                      entryProblem('')
                      const a = cat.indexed.get('KSFO')
                      if (a) show(a, 'Overview', true)
                    }}
                  >
                    Open KSFO
                  </button>
                  <button className="inline-link" onClick={() => entryProblem('')}>
                    Dismiss
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {msg && (
          <div className="toast" role="status">
            {msg}
          </div>
        )}
      </div>
      <Footer m={m} channel={cursorBus} />
      {edit && (
        <InsertPoint
          m={m}
          edit={edit}
          preview={updatePreview}
          close={() => {
            editLeg(null)
            updatePreview(null)
          }}
        />
      )}
      {originalPage && (
        <PaneLoader close={()=>original(null)}>
          <OriginalChart page={originalPage} m={m} />
        </PaneLoader>
      )}
      {plate && (
        <PaneLoader close={() => openPlate(null)}>
          <PlateViewer item={plate} m={m} />
        </PaneLoader>
      )}
      {destination && (
        <PaneLoader close={() => direct(null)}>
          <DirectDialog destination={destination} m={m} gps={gps} close={() => direct(null)} />
        </PaneLoader>
      )}
    </main>
  )
}
