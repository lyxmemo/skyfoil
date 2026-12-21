'use client'
import { useEffect, useRef, useState } from 'react'
import { pages } from './hosting'
import { boundaryHit } from './boundaryHit'
import { summaryId } from './airspace'
import { routeHit, type Drop } from './legEdit'
import { bindRouteGesture } from './routeGesture'
import { legDelta, signedNM } from './waypointEdit'
import { printedFlag } from './flagGeometry'
import { pixelScale, sheetAt } from './atlas'
import { PrintedBlocks, printedTarget, isVfrChart } from './chartLookup'
import { chartPoint } from './checkpoints'
import { inverse } from './basemap'
import { chartForScale } from './ChartTiles'
import type { TileHealth } from './ChartTiles'
import type { Map as LMap, LeafletMouseEvent } from 'leaflet'
import { type Zone, type Coord, type Camera, charts, validPos, coords } from './core'
import { Background, viewAt, worldY, unY, project, type View } from './basemap'
import {
  draw,
  strokeCourse,
  type Hit,
  type HitData,
  hit,
  type Scene,
  type MapPort,
  type MapIntent,
} from './draw'
export type MapProps = {
  scene: Scene
  dms: boolean
  port: { current: MapPort | null }
  onClick: (p: Coord, h: HitData | undefined) => void
  onMove: (v: View) => void
  onLoading: (v: boolean) => void
  onHealth: (v: TileHealth, backdrop: TileHealth, native: boolean) => void
  lensActive: boolean
  onCursor: (p: Coord | null) => void
  initial?: Camera
  mode: 'browse' | 'measure' | 'add'
  edit: Drop | null
  allowDrag: boolean
  release: (drop: Drop) => void
  inspect: () => void
}
const smallScreen = () => window.matchMedia('(max-width:720px)').matches
// A wide, short window can run out of room vertically before hitting the
// normal width-based zoom limit. Keep a full-country fit reachable there too.
export function minimumZoom(width: number, height: number) {
  const byWidth = Math.log2(((Math.max(250, width - 128) / 57) * 360) / 256) - 0.85
  const byHeight = Math.log2(Math.max(110, height - 93) / (256 * (worldY(24.05) - worldY(49.65)))) - 0.25
  return Math.max(2, Math.min(byWidth, byHeight))
}
function mapOffset(h: number) {
  return smallScreen() ? { x: 0, y: Math.round(-Math.min(h * 0.205, 184)) } : { x: 0, y: 0 }
}
export default function ChartMap(props: MapProps) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const state = useRef(props)
  state.current = props
  const health = useRef('')
  const [keyboard, crosshair] = useState(false)
  const [warning, warn] = useState('')
  const [error, fail] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let disposed = false,
      m: LMap | undefined,
      observer: ResizeObserver | undefined,
      bg: Background | undefined
    const panel = host.current!,
      out = canvas.current!,
      ctx = out.getContext('2d', { alpha: false })!
    const tip = tooltip.current!
    const printed = new PrintedBlocks()
    let clickId=0
    const showTarget = () => {
      panel.focus()
      crosshair(true)
    }
    let frame = 0,
      hits: Hit[] = [],
      edges: Zone[] = [],
      view: View | undefined,
      dragging = false
    const gesture = bindRouteGesture(panel, {
      view: () => view,
      editableRoute: () => (!disposed && state.current.allowDrag ? state.current.scene.route : undefined),
      phaseHit: (pos) => hits.some((h) => h.info.type === 'phase' && hit(h.box, pos.x, pos.y)),
      pan: (enabled) => {
        if (enabled) m?.dragging.enable()
        else m?.dragging.disable()
      },
      hideTip: () => {
        tip.hidden = true
      },
      refresh,
      review: (drop) => state.current.release(drop),
    })
    function refresh() {
      if (!disposed && !frame) frame = requestAnimationFrame(paint)
    }
    let previous = '',
      loading = false
    function paint() {
      frame = 0
      if (!m || !bg || disposed) return
      const size = m.getSize(),
        center = m.getCenter()
      if (!size.x || !size.y) return
      const maxRatio = charts[state.current.scene.chart].server && size.x * size.y <= 740000 ? 3 : 2
      const r = Math.min(window.devicePixelRatio || 1, maxRatio)
      if (out.width !== Math.round(size.x * r) || out.height !== Math.round(size.y * r)) {
        out.width = Math.round(size.x * r)
        out.height = Math.round(size.y * r)
      }
      const v = viewAt(size.x, size.y, m.getZoom(), { lat: center.lat, lon: center.lng })
      ctx.setTransform(r, 0, 0, r, 0, 0)
      edges = []
      hits = draw(ctx, v, state.current.scene, bg, edges)
      edges.reverse()
      const pts = state.current.scene.route
      const ghost = gesture.preview() || state.current.edit
      if (ghost && pts[ghost.at]) {
        const { at, point, replace } = ghost
        const a = pts[at - 1],
          b = pts[at + Number(!!replace)]
        if (a) strokeCourse(ctx, a, point, v, '#922193', 3, true)
        if (b) strokeCourse(ctx, point, b, v, '#922193', 3, true)
        if (replace) strokeCourse(ctx, pts[at], point, v, '#35536c', 1.5, true)
        const loc = project(v, point)
        ctx.save()
        ctx.beginPath()
        ctx.arc(loc.x, loc.y, 8, 0, Math.PI * 2)
        ctx.lineWidth = 3
        ctx.strokeStyle = '#a42d98'
        ctx.fillStyle = 'white'
        ctx.fill()
        ctx.stroke()
        const text = (replace ? '#' + (at + 1) + ' ' : '') + signedNM(legDelta(pts, ghost))
        ctx.font = 'bold 13px Inter, sans-serif'
        ctx.textAlign = 'center'
        const x = Math.max(55, Math.min(v.width - 55, loc.x)),
          y = Math.max(30, loc.y - 25)
        ctx.fillStyle = '#6b1469'
        ctx.fillRect(x - 52, y - 14, 104, 25)
        ctx.fillStyle = 'white'
        ctx.fillText(text, x, y + 3)
        ctx.restore()
      }
      if (
        !view ||
        view.zoom !== v.zoom ||
        view.x0 !== v.x0 ||
        view.y0 !== v.y0 ||
        view.width !== v.width ||
        view.height !== v.height
      )
        state.current.onMove(v)
      view = v
      if (loading !== bg.chartTiles.loading) {
        loading = bg.chartTiles.loading
        state.current.onLoading(loading)
      }
      const next = state.current.scene.chart + '/' + bg.chartTiles.health + '/' + bg.chartTiles.fallbackHealth + '/' + bg.chartTiles.native
      if (next !== health.current) {
        health.current = next
        state.current.onHealth(bg.chartTiles.health, bg.chartTiles.fallbackHealth, bg.chartTiles.native)
      }
      if (previous !== bg.warning) {
        previous = bg.warning
        warn(previous)
      }
    }
    function go(intent: MapIntent) {
      if (!m) return
      m.invalidateSize({ animate: false })
      m.stop()
      const { y: h } = m.getSize()
      const sheet = panel.closest('.workspace')?.querySelector<HTMLElement>('.inspector:not([hidden])')
      const graph =
        panel.closest('.workspace')?.querySelector<HTMLElement>('.profile-drawer')?.offsetHeight || 0
      const inset = graph
        ? Math.min(graph, h - 80)
        : smallScreen() && sheet
          ? Math.max(0, Math.min(sheet.offsetHeight, h - 95))
          : 0
      const offset = inset > 0 && inset < h * 0.85 ? { x: 0, y: Math.round(-inset / 2) } : mapOffset(h)
      if (intent.type === 'us' || intent.type === 'fit') {
        const pts =
          intent.type === 'us'
            ? [
                { lat: 49.65, lon: -125.1 },
                { lat: 24.05, lon: -66.5 },
              ]
            : intent.pts
        if (!pts.length) return
        if (pts.length === 1) {
          go({ type: 'camera', pos: { ...pts[0], zoom: 9.75 }, offset: intent.type === 'fit' && intent.offset })
          return
        }
        const left = smallScreen() ? 0 : 30
        const avoid =
          panel.closest('.workspace')?.querySelector<HTMLElement>('.placed-plan:not(.folded)')?.offsetHeight ||
          0
        const bottom = Math.max(
          0,
          Math.min(
            h - 95,
            (intent.type === 'fit' && (graph || intent.offset) ? inset : 0) + Math.max(0, avoid - 22),
          ),
        )
        const extra = intent.type === 'us' ? 0 : Math.min(25, Math.floor((h - bottom) * 0.05))
        const pt = pts.map((a) => [a.lat, a.lon] as [number, number])
        m.fitBounds(pt, {
          animate: false,
          paddingTopLeft: [21 + left + extra, (intent.type === 'us' ? 48 : h - bottom > 165 ? 54 : 27) + extra],
          paddingBottomRight: [
            smallScreen() ? 33 + extra : 26 + extra,
            (h - bottom > 165 ? 45 : 25) + bottom + extra,
          ],
          maxZoom: 12,
        })
      } else if (intent.type === 'zoom') {
        m.setZoom(m.getZoom() + intent.amount, { animate: false })
      } else {
        const target = intent.pos
        const zoom = intent.type === 'camera' ? intent.pos.zoom : m.getZoom()
        const scale = 256 * 2 ** zoom
        const delta = intent.offset ? offset : { x: 0, y: 0 }
        const pos = {
          lat: unY(worldY(target.lat) - delta.y / scale),
          lon: target.lon - (delta.x * 360) / scale,
        }
        m.setView([pos.lat, pos.lon], zoom, { animate: false })
      }
      refresh()
    }
    const sheetPoint=(x:number,y:number)=>{
      const {chart}=state.current.scene
      if(!view||!isVfrChart(chart)||view.zoom<8||state.current.lensActive||
        !bg?.chartTiles.native||bg.chartTiles.health==='error'||state.current.scene.planView)return
      const terminal=chartForScale(chart,view.zoom)==='terminal'
      const here=inverse(view,{x,y})
      const page=sheetAt(here,terminal)
      if(!page)return
      const loc=page.xy(here)
      return {page,loc,here,terminal,scale:pixelScale(page,view)}
    }
    const targetAt = (x: number, y: number, touch = false, load=true) => {
      const symbol = hits.find((h) => hit(h.box, x, y))
      if(!view || state.current.lensActive || symbol?.info.type==='phase')return symbol
      const {catalog}=state.current.scene
      const hitPage=sheetPoint(x,y)
      if(hitPage){
        const {here,terminal,page,loc,scale}=hitPage
        const pad=Math.max(1.5,Math.min(14,(touch?7:2.4)/scale))
        const flag=printedFlag(here,terminal,pad)
        const p=flag && chartPoint(catalog,flag.site.key)
        if(p)return {info:{type:'nav' as const,p},hint:p.name+' · '+p.st+' · '+(flag.site.code || 'Visual checkpoint')}
        if(!symbol && state.current.mode==='browse' && view.zoom>=8.75){
          const records=printed.peek(page.sheet.id,loc)
          if(!records&&load)void printed.read(page.sheet.id,loc)
          const paper=printedTarget(catalog,page,here,terminal,pad,records||[],view.zoom>=9.5)
          if(paper) {
            if(paper.info.type==='reference'&&paper.info.p.source==='print'&&!paper.info.p.link&&!paper.info.p.glyph&&paper.info.p.id>0){
              const zone=boundaryHit(edges,view,{x,y},touch?10:4)
              if(zone)return {info:{type:'airspace' as const,p:zone},hint:summaryId(zone)}
            }
            return paper
          }
        }
      }
      if(symbol||state.current.mode!=='browse')return symbol
      const z = boundaryHit(edges, view, { x, y }, touch ? 11 : 5)
      if (z) return { info: { type: 'airspace' as const, p: z }, hint: summaryId(z) }
    }
    const hover = (e: LeafletMouseEvent) => {
      if (!m || !view || dragging || gesture.preview()) return
      const { x, y } = e.containerPoint,
        select = targetAt(x, y)
      state.current.onCursor({ lat: e.latlng.lat, lon: e.latlng.lng })
      const interactive = state.current.mode === 'browse' && !state.current.lensActive
      if (
        select?.info.type !== 'phase' &&
        state.current.allowDrag &&
        routeHit(view, state.current.scene.route, { x, y })
      ) {
        panel.style.cursor = 'move'
        tip.hidden = true
        return
      }
      panel.style.cursor = interactive ? (select ? 'pointer' : 'grab') : 'crosshair'
      if (!select || !interactive || window.matchMedia('(pointer:coarse)').matches) {
        tip.hidden = true
        return
      }
      tip.textContent = select.hint
      tip.hidden = false
      tip.style.left = Math.max(6, Math.min(view.width - tip.offsetWidth - 10, x + 15)) + 'px'
      tip.style.top = Math.max(8, y - tip.offsetHeight - 15) + 'px'
    }
    const cancel = () => {
      tip.hidden = true
      state.current.onCursor(null)
    }
    import('leaflet')
      .then((L) => {
        if (disposed) return
        const w = panel.clientWidth,
          h = panel.clientHeight
        const min = () => minimumZoom(panel.clientWidth, panel.clientHeight)
        m = L.map(panel, {
          attributionControl: false,
          zoomControl: false,
          keyboard: true,
          zoomSnap: 0.25,
          zoomDelta: 0.75,
          wheelPxPerZoomLevel: 115,
          wheelDebounceTime: 28,
          minZoom: min(),
          maxZoom: 16,
          zoomAnimation: false,
          fadeAnimation: false,
          inertia: true,
          maxBounds: [
            [11, -147],
            [62, -43],
          ],
          maxBoundsViscosity: 0.85,
        })
        bg = new Background(refresh)
        m.on('move zoom resize viewreset', refresh)
        m.on('dragstart', () => {
          gesture.cancelHold()
          dragging = true
          tip.hidden = true
        })
        m.on('dragend', () => {
          dragging = false
        })
        m.on('movestart', () => {
          clickId++
          tip.hidden = true
        })
        m.on('mousemove', hover)
        m.on('mouseout', cancel)
        m.on('click', async (e: LeafletMouseEvent) => {
          if (!m || gesture.blockClick()) return
          const id=++clickId
          const { x, y } = e.containerPoint
          const source=sheetPoint(x,y)
          tip.hidden = true
          if(source&&!hits.some(h=>hit(h.box,x,y))&&state.current.mode==='browse'&&view&&view.zoom>=8.75&&!printed.peek(source.page.sheet.id,source.loc)) {
            const before=state.current.scene.chart
            await printed.read(source.page.sheet.id,source.loc)
            if(disposed||clickId!==id||before!==state.current.scene.chart||state.current.mode!=='browse'||state.current.lensActive)return
          }
          const a = targetAt(x,y,window.matchMedia('(pointer:coarse)').matches,false)
          state.current.onClick({ lat: e.latlng.lat, lon: e.latlng.lng }, a?.info)
        })
        const port: MapPort = {
          go,
          getView: () => view,
          refresh,
          retry: () => {
            bg?.chartTiles.retry()
            refresh()
          },
          focus: showTarget,
        }
        state.current.port.current = port
        const init = state.current.initial
        const mobile = smallScreen()
        if (init) m.setView([init.lat, init.lon], init.zoom, { animate: false })
        else if(pages){
          // Start with the 48 states before the directory resolves any deep link.
          m.setView([38.9,-96],4,{animate:false})
          go({type:'us'})
        } else {
          const z = mobile ? 9.25 : w < 920 ? 9.5 : w > 1500 || h > 965 ? 10.25 : 9.75
          const center = { lat: 37.635, lon: -122.235 }
          const delta = mapOffset(h)
          const scale = 256 * 2 ** z
          m.setView(
            [
              unY(worldY(center.lat) - delta.y / scale),
              mobile ? -122.28 : center.lon - (delta.x * 360) / scale,
            ],
            z,
          )
        }
        observer = new ResizeObserver(() => {
          if (!m || disposed) return
          m.invalidateSize({ animate: false })
          m.setMinZoom(min())
          refresh()
        })
        observer.observe(panel)
        document.fonts?.ready.then(refresh)
        refresh()
        setReady(true)
      })
      .catch(() => fail(true))
    return () => {
      disposed = true
      printed.dispose()
      gesture.dispose()
      state.current.port.current = null
      observer?.disconnect()
      cancelAnimationFrame(frame)
      bg?.destroy()
      m?.remove()
    }
  }, [])
  useEffect(() => {
    props.port.current?.refresh()
  }, [props.scene, props.port, props.edit])
  return (
    <div className={'chart-wrap ' + (props.lensActive || props.mode !== 'browse' ? 'precision' : '')}>
      <div
        ref={host}
        className="map-touch"
        role="application"
        tabIndex={0}
        onFocus={(e) => crosshair(e.currentTarget.matches(':focus-visible'))}
        onPointerDown={() => crosshair(false)}
        onBlur={() => crosshair(false)}
        onKeyDown={(e) => {
          crosshair(true)
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            props.inspect()
          }
          if (e.key === 'Escape' && props.mode === 'browse') {
            e.stopPropagation()
            e.currentTarget.blur()
          }
        }}
        aria-label="Interactive aviation map. Arrow keys pan. Plus and minus zoom. Enter selects the center."
      />
      {keyboard && props.port.current?.getView()?.center && (
        <div className="keyboard-target" aria-live="polite">
          <span>
            Keyboard center ·{' '}
            {validPos(props.port.current.getView()!.center)
              ? coords(props.port.current.getView()!.center, 4, props.dms)
              : 'Outside coverage'}{' '}
            · Enter to {props.mode === 'measure' ? 'measure' : props.mode === 'add' ? 'review' : 'inspect'}
          </span>
        </div>
      )}
      <canvas className="map-canvas" ref={canvas} aria-hidden="true" />
      <div className="map-tip" ref={tooltip} hidden />
      {(warning || props.scene.references?.warning) && (
        <div className="map-warning" role="status">
          {warning || props.scene.references?.warning}
        </div>
      )}
      {!ready && (
        <div className="map-status" role="status">
          {error ? (
            <button onClick={() => location.reload()}>Map unavailable. Reload</button>
          ) : (
            'Opening chart…'
          )}
        </div>
      )}
    </div>
  )
}
