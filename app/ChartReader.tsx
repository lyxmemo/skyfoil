'use client'
import { SheetImage } from './SheetImage'
import { pageTiles, sheetAt, pixelScale } from './atlas'
import { locationFor } from './paper'
import { MapSources } from './SourceReview'
import { titled } from './keyboard'
import { useState } from 'react'
import { EyeOff, ZoomIn, CaseSensitive, X, Focus, LoaderCircle } from 'lucide-react'
import { charts, coords, type Chart, type Coord } from './core'
import { project, worldX, worldY, type View, type Pixel } from './basemap'
import { type Model } from './model'
import { chartState, tacAirports } from './chartState'
import { chartForScale, chartUrl, blankChart } from './ChartTiles'
import { sectional, sectionalInDate } from './SectionalOverview'

const editionLabel = new Date(sectional.effective + 'T00:00:00Z').toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})

type Props = {
  view: View
  chart: Chart
  point: Coord | null
  setPoint: (p: Coord | null) => void
  toggle: () => void
  labels: boolean
  toggleLabels: () => void
  loading: boolean
  showChart: () => void
  m: Model
  switchChart: (k: Chart) => void
  retry: () => void
}

// Request a second viewport from the chart source. No pixels are copied from
// the already reduced main map and no map labels cover the printed detail.
export function lensTiles(view: View, chart: Chart, p: Coord, width: number, height: number) {
  const ch = charts[chart]
  // A 256-pixel tile occupies 128 CSS pixels on a 2x display. Scale with
  // the native pixels at wide views, with a 2x minimum for close inspection.
  const ratio = typeof window === 'undefined' ? 2 : Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const scale = Math.max(2, 2 ** (ch.max - view.zoom) / ratio)
  const target = view.zoom + Math.log2(scale)
  const z = Math.max(ch.min, Math.min(ch.max, Math.ceil(target + 0.35)))
  const size = 256 * 2 ** (target - z)
  const u = worldX(p.lon) * 2 ** z,
    v = worldY(p.lat) * 2 ** z
  const tiles = []
  for (let x = Math.floor(u - width / 2 / size); x <= Math.floor(u + width / 2 / size); x++) {
    for (let y = Math.floor(v - height / 2 / size); y <= Math.floor(v + height / 2 / size); y++) {
      const left = Math.round(width / 2 + (x - u) * size),
        top = Math.round(height / 2 + (y - v) * size)
      tiles.push({
        url: chartUrl(chart, z, x, y),
        left,
        top,
        width: Math.round(width / 2 + (x + 1 - u) * size) - left,
        height: Math.round(height / 2 + (y + 1 - v) * size) - top,
      })
    }
  }
  return { tiles, scale, z }
}

export function localLens(view: View, chart: Chart, point: Coord, width: number, height: number) {
  const panel = sheetAt(point, chart === 'terminal')
  if (!panel) return { tiles: [], scale: 1, name: 'Outside local coverage' }
  const center = panel.xy(point), size = pixelScale(panel, view)
  const zoom = Math.max(1, size * 2)
  const a = center.x + 0.5 - width / 2 / zoom
  const b = center.y + 0.5 - height / 2 / zoom
  const tiles = pageTiles(panel.sheet,1,[a, b, a+width/zoom, b+height/zoom]).map((t) => {
    const left = Math.round((t.x - a) * zoom), top = Math.round((t.y - b) * zoom)
    return {
      url: t.url, left, top,
      width: Math.round((t.x+t.w-a)*zoom)-left,
      height: Math.round((t.y+t.h-b)*zoom)-top,
    }
  })
  return { tiles, scale: zoom / size, name: panel.name }
}
function LensImage({
  dms,
  native,
  view,
  chart,
  point,
  width,
  height,
}: {
  view: View
  chart: Chart
  point: Coord
  native: boolean
  dms: boolean
  width: number
  height: number
}) {
  const { tiles } = (native ? localLens : lensTiles)(view, chart, point, width, height)
  const [broken, fail] = useState(new Set<string>())
  return (
    <div
      className="lens-tiles"
      style={{ width, height }}
      role="img"
      aria-label={'Magnified ' + charts[chart].name + ' at ' + coords(point, 3, dms)}
    >
      {tiles.map(({ url, ...style }) => native?<SheetImage key={url} src={url} style={style} onError={()=>fail(old=>new Set(old).add(url))}/>:(
        <img
          key={url}
          alt=""
          src={url}
          crossOrigin={chart === 'terminal' || chart === 'aerial' ? 'anonymous' : undefined}
          onLoad={(e) => {
            if (!native && (chart === 'terminal' || chart === 'aerial') && blankChart(e.currentTarget))
              fail((old) => new Set(old).add(url))
          }}
          draggable={false}
          style={style}
          onError={() => fail((old) => new Set(old).add(url))}
        />
      ))}
      <div className="lens-reticle" />
      {(!tiles.length || tiles.some((t) => broken.has(t.url))) && <span className="lens-missing">Incomplete chart coverage</span>}
    </div>
  )
}
// Fit the inset on the side with room for the most printed detail. Let its
// dimensions shrink before covering the selected point on narrow screens.
export function lensLayout(v: View, point: Pixel, small: boolean) {
  const margin = 9,
    top = 48,
    foot = 49,
    chrome = 63
  const right = v.width - (small ? 54 : margin)
  const w = Math.min(336, right - margin - 4)
  const h = Math.min(225, Math.max(55, v.height - top - foot - chrome))
  const x = Math.min(Math.max(0, point.x), v.width)
  const y = Math.min(Math.max(0, point.y), v.height)
  function option(wMax: number, hMax: number, left: boolean, below: boolean) {
    const width = Math.floor(Math.min(w, wMax)),
      height = Math.floor(Math.min(h, hMax, width * 0.69))
    const score = width >= 202 && height > 45 ? width * height : 0
    return {
      width,
      height,
      score,
      left: left ? margin : right - width - 4,
      top: below ? v.height - foot - height - chrome : top,
    }
  }
  const options = [
    option(right - x - 44, h, false, false),
    option(x - margin - 44, h, true, false),
    option(w, y - top - chrome - 58, false, false),
    option(w, v.height - foot - y - chrome - 58, false, true),
  ]
  const chosen = options.sort((a, b) => b.score - a.score)[0]
  if (chosen.score > 0) return chosen
  const compact = [
    option(right - x - 22, h, false, false),
    option(x - margin - 22, h, true, false),
    option(w, y - top - chrome - 18, false, false),
    option(w, v.height - foot - y - chrome - 18, false, true),
  ].sort((a, b) => b.score - a.score)[0]
  return compact.score > 0 ? compact : option(w, h, x > v.width / 2, y < v.height / 2)
}

export function ChartReader({
  view: v,
  chart,
  point: p,
  setPoint,
  toggle,
  labels,
  toggleLabels,
  loading,
  showChart,
  m,
  switchChart,
  retry,
}: Props) {
  const xy = p ? project(v, p) : null
  const { width, height, top, left } = lensLayout(
    v,
    xy ?? { x: v.width / 2, y: v.height / 2 },
    window.matchMedia('(max-width:720px)').matches,
  )
  const state = chartState(chart, v.zoom, m.health, m.now)
  const displayed = state.shown === 'aero' ? chartForScale(chart, v.zoom) : state.shown
  const [opened, expand] = useState<Chart | null>(null)
  const details = opened === chart && !p
  const show = (state: boolean) => expand(state ? chart : null)
  const native = !!m.health.native && (chart === 'sectional' || chart === 'terminal')
  const detail = p && native ? localLens(v, displayed, p, width, height) : undefined
  const scale = p ? (detail ?? lensTiles(v, displayed, p, width, height)).scale : 1
  const labelsAllowed = (chart === 'sectional' || chart === 'terminal') && v.zoom < 10.5
  const current = sectionalInDate(m.now)
  const issue = state.reason + (state.shown !== chart ? ' · Showing ' + charts[state.shown].name : '')
  const showCross = xy && xy.x >= 0 && xy.x < v.width && xy.y >= 0 && xy.y < v.height
  return (
    <div className="chart-reader">
      <div className="reader-tools">
        {!!m.route.pts.length && (
          <button
            className="quiet-route"
            aria-pressed={m.quietRoute}
            title={m.quietRoute ? 'Restore route labels' : 'Hide route labels to read the chart'}
            aria-label="Hide route labels"
            onClick={m.toggleRouteLabels}
          >
            <EyeOff size={16} />
            <span>{m.quietRoute ? 'Restore' : 'Route'}</span>
          </button>
        )}
        {labelsAllowed && (
          <button
            aria-label="Enhanced chart labels"
            aria-pressed={labels}
            onClick={toggleLabels}
            title="Airport IDs and airspace limits"
          >
            <CaseSensitive size={18} />
            Labels
          </button>
        )}
        <button
          onClick={toggle}
          aria-pressed={!!p}
          title={titled(m.prefs.shortcuts, 'Read the original chart at higher resolution', 'Z')}
          aria-label="Chart lens"
        >
          <ZoomIn size={16} />
          Lens
        </button>
        {native&& <button title="Browse original FAA sectionals and TACs" aria-label="Open original chart" onClick={()=>m.original(locationFor(m,p||v.center))}><Focus size={15}/>Sheet</button>}
        {loading && (
          <span title="Loading higher-resolution chart" role="status">
            <LoaderCircle size={14} className="spin" />
            Loading
          </span>
        )}
        <button
          className={'reader-edition' + ((state.local || state.mixed) && !current ? ' stale-overview' : '')}
          aria-expanded={details}
          title={charts[state.shown].name + ' · ' + state.edition}
          onClick={() => (p ? m.open('status') : show(!details))}
        >
          {state.mixed
            ? current
              ? 'FAA ' + editionLabel + ' + online ?'
              : 'Expired + online ?'
            : state.shown === 'aerial'
              ? 'USGS · Jun 2024'
              : state.local
                ? current
                  ? 'FAA ' + editionLabel
                  : 'Out of date'
                : charts[state.shown].server
                  ? 'Edition unknown'
                  : 'Base map'}
        </button>
      </div>
      {!p && state.reason && !details && (
        <button
          className="chart-issue"
          aria-label={issue + ' · Details'}
          onClick={() => show(true)}
          aria-expanded={false}
        >
          <span role="status">{issue}</span> <span>Details</span>
        </button>
      )}
      {details && (
        <div className="chart-status">
          <b>
            {charts[chart].name}
            {state.shown !== chart ? ' → ' + charts[state.shown].name : ''}
          </b>
          <MapSources m={m} />
          {chart === 'aerial' && (
            <span>
              USGS The National Map · USDA NAIP coverage from 2017–2021 for the contiguous US. Regional imagery
              includes Landsat and Blue Marble. Local capture date unknown. Verify current conditions.
            </span>
          )}
          {chart === 'terminal' && <span>Terminal charts cover selected metro areas.</span>}
          <div className="chart-actions">
            {state.wide && <button onClick={showChart}>Restore {charts[chart].name}</button>}
            {chart === 'terminal' && (
              <>
                <select
                  aria-label="Show available terminal area"
                  value=""
                  onChange={(e) => {
                    const a = m.cat.indexed.get(e.target.value)
                    if (a) {
                      m.go(a, 10.5)
                      show(false)
                    }
                  }}
                >
                  <option value="">Terminal areas…</option>
                  {tacAirports
                    .map((k) => m.cat.indexed.get(k))
                    .map(
                      (a) =>
                        a && (
                          <option key={a.id} value={a.id}>
                            {a.city}, {a.st} · {a.id}
                          </option>
                        ),
                    )}
                </select>
                <button onClick={() => switchChart('sectional')}>Use Sectional</button>
              </>
            )}
            {state.reason && !state.wide && <button onClick={retry}>Retry</button>}
            <button
              onClick={() => {
                show(false)
                m.open('status')
              }}
            >
              Compare sources
            </button>
            <button onClick={() => show(false)}>Done</button>
          </div>
        </div>
      )}
      {p && (
        <>
          {showCross && (
            <div className="lens-locator" style={{ left: xy.x, top: xy.y }}>
              <Focus size={28} />
            </div>
          )}
          <div className="lens-frame" style={{ width: width + 4, top, left }}>
            <div className="lens-head">
              <b>{scale.toFixed(1)}×</b>
              <span>{coords(p, 3, m.prefs.dms)}</span>
              <button onClick={toggle} aria-label="Close chart lens">
                <X size={18} />
              </button>
            </div>
            <LensImage native={native} dms={m.prefs.dms} view={v} point={p} width={width} height={height} chart={displayed} />
            <div className="lens-note">
              <button
                className="lens-dates"
                title="Review Lens and chart dates"
                onClick={() => m.open('status')}
              >
                {detail ? detail.name + ' · ' + (current ? editionLabel : 'Expired') :
                  charts[displayed].name + ' · ' + (displayed === 'aerial' ? 'USGS · mixed dates' : 'Edition unknown')}
              </button>
              {native&&<button onClick={()=>m.original(locationFor(m,p))}>Original</button>}
              <button onClick={() => setPoint(v.center)}>Map center</button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
