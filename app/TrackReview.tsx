import { memo, useRef, useState, useEffect, useMemo, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Play, Pause, Upload, Minus, Plus } from 'lucide-react'
import { coords, distance, geodesic, type Airport, type Coord } from './core'
import { type Model } from './model'
import {
  type View,
  type Pixel,
  tileInBundle,
  localRelief,
  worldX,
  worldY,
  unY,
  viewAt,
  onMap,
  project,
  inverse,
} from './basemap'
import { sectional, sectionalInDate, overviewLevel, hasSectionalTile, overviewUrl } from './SectionalOverview'
import {
  type Track,
  type TrackPoint,
  trackFile,
  trackBounds,
  formatSample,
  cursorAt,
  trackGPX,
} from './trackData'
import { download } from './transfer'
import { quantity } from './units'
import { Close, IconButton } from './ui'

function fit(points: Coord[], w: number, h: number) {
  const { west, south, east, north } = trackBounds(points)
  const zoom = Math.log2(
    Math.min(
      Math.max(80, w - 95) / (worldX(east) - worldX(west)),
      Math.max(65, h - 70) / (worldY(south) - worldY(north)),
    ) / 256,
  )
  return {
    center: { lon: (west + east) / 2, lat: unY((worldY(south) + worldY(north)) / 2) },
    zoom: Math.max(2, Math.min(14, zoom)),
  }
}
function localGrid(v: View) {
  const size = v.scale / 512
  const cells = []
  if (v.zoom >= 8.65 && v.zoom <= 12.3) {
    for (let x = Math.floor(v.x0 / size); x <= (v.x0 + v.width) / size; x++)
      for (let y = Math.floor(v.y0 / size); y <= (v.y0 + v.height) / size; y++)
        if (tileInBundle(9, x, y)) cells.push({ x, y, size, left: x * size - v.x0, top: y * size - v.y0 })
  }
  return cells
}
function TerrainCell({ cell }: { cell: ReturnType<typeof localGrid>[number] }) {
  const root = useRef<HTMLDivElement>(null)
  const { x, y, size, left, top } = cell
  useEffect(() => {
    const node = root.current!
    let active = true
    localRelief(x, y)
      .then((image) => {
        if (active) node.replaceChildren(image)
      })
      .catch(() => {
        if (active) node.innerText = 'Local map unavailable'
      })
    return () => {
      active = false
      node.replaceChildren()
    }
  }, [x, y])
  return (
    <div className="local-terrain" ref={root} style={{ width: size + 0.3, height: size + 0.3, left, top }} />
  )
}
function tiles(v: View) {
  if (v.zoom > 9.5 || localGrid(v).length) return []
  const level = overviewLevel(v.zoom, 2),
    size = 256 * 2 ** (v.zoom - level)
  const result = []
  for (let x = Math.floor(v.x0 / size); x <= Math.floor((v.x0 + v.width) / size); x++) {
    for (let y = Math.floor(v.y0 / size); y <= Math.floor((v.y0 + v.height) / size); y++) {
      if (hasSectionalTile(level, x, y))
        result.push({ src: overviewUrl(level, x, y), x: size * x - v.x0, y: size * y - v.y0, size })
    }
  }
  return result
}
function polyline(points: TrackPoint[], v: View) {
  let prev: Pixel | undefined,
    body = ''
  for (const [i, p] of points.entries()) {
    const q = project(v, p)
    if (
      prev &&
      !p.breakBefore &&
      points[i + 1] &&
      !points[i + 1].breakBefore &&
      Math.abs(q.x - prev.x) + Math.abs(q.y - prev.y) < 0.7
    )
      continue
    body += (p.breakBefore ? 'M' : 'L') + q.x.toFixed(1) + ' ' + q.y.toFixed(1)
    prev = q
  }
  return body
}
function planned(v: View, pts: Coord[]) {
  return pts
    .flatMap((b, i) => {
      const a = pts[i - 1]
      if (!a) {
        const q = project(v, b)
        return ['M' + q.x + ' ' + q.y]
      }
      const count = Math.max(1, Math.ceil(distance(a, b) / 10))
      return Array.from({ length: count }, (_, k) => {
        const q = project(v, geodesic(a, b, (k + 1) / count))
        return 'L' + q.x + ' ' + q.y
      })
    })
    .join('')
}
const TrackBase = memo(function TrackBase({
  v,
  track,
  airports,
  plan,
}: {
  v: View
  track: Track
  airports: Airport[]
  plan: Coord[] | null
}) {
  const grid = tiles(v),
    line = polyline(track.points, v)
  const seen: Pixel[] = []
  const labels = []
  for (const a of airports) {
    if (!onMap(v, a) || !a.pub) continue
    const q = project(v, a)
    // Keep the whole ID in the viewport, outside the top legend, tools and scale.
    if (
      q.x < 7 ||
      q.x > v.width - 48 ||
      q.y < 12 ||
      q.y > v.height - 12 ||
      (q.y < 62 && q.x < 355) ||
      (q.y < 188 && q.x > v.width - 104) ||
      (q.y > v.height - 46 && q.x < 165)
    )
      continue
    if (seen.some((r) => Math.abs(r.x - q.x) < 65 && Math.abs(r.y - q.y) < 24)) continue
    seen.push(q)
    labels.push(
      <g key={a.id} transform={'translate(' + q.x + ' ' + q.y + ')'}>
        <circle r={4.5} stroke="white" strokeWidth={1.4} fill={a.tw ? '#084b90' : '#8f2179'} />
        <text
          x={7}
          y={4}
          strokeWidth={3}
          stroke="white"
          paintOrder="stroke"
          fontWeight={650}
          fontSize={11.5}
          fill={a.tw ? '#084b90' : '#8f2179'}
        >
          {a.id}
        </text>
      </g>,
    )
    if (seen.length >= 75) break
  }
  return (
    <g>
      {grid.map((t) => (
        <image
          key={t.src}
          href={t.src}
          x={t.x}
          y={t.y}
          width={t.size + 0.35}
          height={t.size + 0.35}
          opacity=".7"
        />
      ))}
      {labels}
      {plan && (
        <path d={planned(v, plan)} fill="none" stroke="#ab1678" strokeWidth={3.7} strokeDasharray="10 6" />
      )}
      <path d={line} fill="none" stroke="#fff" strokeWidth={5.6} strokeLinejoin="round" />
      <path d={line} fill="none" stroke="#075990" strokeWidth={3.3} strokeLinejoin="round" />
      {track.points
        .filter((p, i) => p.breakBefore || !track.points[i + 1] || track.points[i + 1].breakBefore)
        .slice(0, 300)
        .map((p, i) => {
          const pos = project(v, p)
          return <circle key={i} cx={pos.x} cy={pos.y} r={3.3} stroke="#fff" strokeWidth={1.5} fill="#075990" />
        })}
    </g>
  )
})
type Camera = { center: Coord; zoom: number }
function TrackMap({
  m,
  track,
  point,
  seek,
  compare,
}: {
  m: Model
  track: Track
  point?: TrackPoint
  seek: (time: number) => void
  compare: boolean
}) {
  const root = useRef<HTMLDivElement>(null),
    drag = useRef<{ initial: Pixel; v: View } | null>(null)
  const [size, measure] = useState({ width: 400, height: 280 }),
    [manual, set] = useState<Camera>()
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      measure({
        width: Math.max(1, Math.round(entry.contentRect.width)),
        height: Math.max(1, Math.round(entry.contentRect.height)),
      }),
    )
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  const v = useMemo(() => {
    const c = manual || fit(track.points, size.width, size.height)
    return viewAt(size.width, size.height, c.zoom, c.center)
  }, [size, track, manual])
  function zoom(delta: number) {
    set({ zoom: Math.min(16, Math.max(2, v.zoom + delta)), center: v.center })
  }
  function loc(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    if (!drag.current) return
    const p = loc(e),
      start = drag.current.initial
    drag.current = null
    if (Math.hypot(p.x - start.x, p.y - start.y) > 5) return
    let best = 25,
      time = 0
    for (const sample of track.points) {
      const q = project(v, sample),
        d = Math.hypot(p.x - q.x, p.y - q.y)
      if (d < best) {
        time = sample.time
        best = d
      }
    }
    if (best < 25) seek(time)
  }
  const mark = point && project(v, point)
  const scale = distance(inverse(v, { x: 0, y: v.height / 2 }), inverse(v, { x: 60, y: v.height / 2 }))
  const relief = localGrid(v)
  const showGrid = !tiles(v).length
  return (
    <div ref={root} className="track-map">
      {relief.map((cell) => (
        <TerrainCell key={cell.x + '-' + cell.y} cell={cell} />
      ))}
      <svg
        width="100%"
        height="100%"
        aria-label="Recorded track, north up"
        role="img"
        onPointerDown={(e) => {
          if (e.button === 0) {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { initial: loc(e), v }
          }
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={up}
        onPointerMove={(e) => {
          if (!drag.current) return
          const { initial, v } = drag.current,
            p = loc(e)
          const center = inverse(v, { x: v.width / 2 + initial.x - p.x, y: v.height / 2 + initial.y - p.y })
          center.lat = Math.min(53, Math.max(20, center.lat))
          center.lon = Math.min(-59, Math.max(-132, center.lon))
          set({ zoom: v.zoom, center })
        }}
      >
        <TrackBase v={v} track={track} plan={compare ? m.route.pts : null} airports={m.cat.airports} />
        {mark && (
          <g transform={'translate(' + mark.x + ' ' + mark.y + ')'}>
            <circle r="11" stroke="#163842" strokeWidth={2} fill="#ffc342" />
            <circle r="4" fill="#163842" />
          </g>
        )}
      </svg>
      <div className="track-tags">
        {relief.length
          ? 'Local relief · Bay Area sample'
          : showGrid
            ? 'FAA airport locations'
            : 'Sectional overview · ' +
              sectional.effective +
              (sectionalInDate(m.now) ? '' : ' · Out of date')}{' '}
        · N ↑
      </div>
      <div className="track-scale">
        <span />
        {+scale.toFixed(scale > 10 ? 0 : 2)} NM
      </div>
      <div className="track-map-tools">
        <button onClick={() => set(undefined)}>Fit</button>
        <IconButton icon={Plus} title="Zoom into track" click={() => zoom(1)} />
        <IconButton icon={Minus} title="Zoom out of track" click={() => zoom(-1)} />
        <button disabled={!point} onClick={() => point && set({ center: point, zoom: v.zoom })}>
          Find
        </button>
      </div>
    </div>
  )
}
function plot(points: TrackPoint[], k: 'meters' | 'speed') {
  const start = points[0].time,
    span = points.at(-1)!.time - start
  const value = (p: TrackPoint) => (k === 'meters' ? (p.meters == null ? null : p.meters / 0.3048) : p.speed)
  let min = Infinity,
    max = -Infinity,
    n = 0
  for (const p of points) {
    const y = value(p)
    if (y !== null) {
      min = Math.min(min, y)
      max = Math.max(max, y)
      n++
    }
  }
  if (!n) return null
  let body = '',
    prev = false
  for (const p of points) {
    const y = value(p)
    if (y === null) {
      prev = false
      continue
    }
    const x = ((p.time - start) / span) * 1000,
      py = max === min ? 50 : 92 - ((y - min) / (max - min)) * 84
    const startSegment = p.breakBefore || !prev
    body += (startSegment ? 'M' : 'L') + x.toFixed(2) + ' ' + py.toFixed(2) + (startSegment ? 'h.01' : '')
    prev = true
  }
  return { min, max, body }
}
function TrackPlot({
  points,
  time,
  seek,
}: {
  points: TrackPoint[]
  time: number
  seek: (time: number) => void
}) {
  const start = points[0].time,
    span = points.at(-1)!.time - start
  const plots = useMemo(() => [plot(points, 'meters'), plot(points, 'speed')], [points])
  function scrub(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    seek(start + Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * span)
  }
  return (
    <div className="track-graphs">
      {plots.map((p, i) => (
        <div key={i}>
          <div>
            <b>{i ? 'Speed · kt' : 'Elev · ft'}</b>
            <span>{p ? Math.round(p.min) + ' – ' + Math.round(p.max) : 'No samples'}</span>
          </div>
          <div
            className="track-plot"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              scrub(e)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
            }}
          >
            <svg
              viewBox="0 0 1000 100"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {p && (
                <path
                  d={p.body}
                  fill="none"
                  stroke={i ? '#0b795c' : '#1265a4'}
                  strokeWidth={1.8}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              )}
            </svg>
            <i style={{ left: (100 * (time - start)) / span + '%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function Viewer({ m, track, close }: { m: Model; track: Track; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { points, issues } = track
  const [rate, change] = useState(10),
    [playing, play] = useState(false),
    [time, set] = useState(points[0].time)
  const [compare, show] = useState(false)
  const [first, begin] = useState(0),
    [last, end] = useState(points.length - 1)
  const start = points[0].time,
    finish = points.at(-1)!.time
  const a = points[first],
    b = points[last]
  const { index, point: p, gap } = cursorAt(points, time)
  function seek(timestamp: number) {
    play(false)
    set(Math.round(timestamp))
  }
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    const hidden = () => {
      if (document.hidden) play(false)
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      d.close()
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  useEffect(() => {
    if (!playing) return
    const anchor = performance.now(),
      first = time
    const id = setInterval(() => {
      const t = first + (performance.now() - anchor) * rate
      set(Math.min(t, b.time))
      if (t >= b.time) play(false)
    }, 66)
    return () => clearInterval(id)
  }, [playing, rate, b.time])
  function toggle() {
    if (!playing && (time < a.time || time >= b.time)) set(a.time)
    play(!playing)
  }
  const [warnings, more] = useState(30)
  return (
    <dialog
      ref={ref}
      className="track-viewer"
      aria-label="Private track review"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.target as Element).matches('input,button,select,summary')) return
        if (e.key === 'ArrowLeft') seek(points[Math.max(0, index - 1)].time)
        if (e.key === 'ArrowRight') seek(points[Math.min(points.length - 1, index + 1)].time)
      }}
    >
      <header>
        <span className="grow">
          <b>{track.name}</b>
          <small>Local track · {quantity(points.length, 'sample')} · no sharing</small>
        </span>
        <Close click={close} title="Close track review" />
      </header>
      <TrackMap track={track} m={m} point={gap ? undefined : p} seek={seek} compare={compare} />
      <div className="track-body">
        <div className="sample-reading">
          <b>{formatSample(gap ? time : p.time)}</b>
          {gap ? (
            <span>Gap · no position</span>
          ) : (
            <>
              <span>
                {p.meters == null
                  ? 'Elevation unknown'
                  : Math.round(p.meters / 0.3048).toLocaleString('en-US') + ' ft'}
              </span>
              <span>{p.speed === null ? 'Speed unknown' : p.speed.toFixed(1) + ' kt'}</span>
              <span>{coords(p, 4, m.prefs.dms)}</span>
            </>
          )}
          <span>{p.nm.toFixed(1)} NM traced</span>
        </div>
        <TrackPlot points={points} time={time} seek={seek} />
        <div className="track-play">
          <IconButton
            title="Previous sample"
            icon={ChevronLeft}
            disabled={index <= 0 && !gap}
            click={() => seek(points[gap ? index : index - 1].time)}
          />
          <IconButton
            title={playing ? 'Pause playback' : 'Play recording'}
            icon={playing ? Pause : Play}
            click={toggle}
          />
          <IconButton
            title="Next sample"
            icon={ChevronRight}
            disabled={index + 1 === points.length}
            click={() => seek(points[index + 1].time)}
          />
          <input
            type="range"
            min={start}
            max={finish}
            step={1}
            aria-label="Playback time"
            aria-valuetext={formatSample(time)}
            value={time}
            onChange={(e) => seek(+e.target.value)}
          />
          <select aria-label="Playback rate" value={rate} onChange={(e) => change(+e.target.value)}>
            {[1, 5, 10, 30, 60, 120].map((r) => (
              <option value={r} key={r}>
                {r}×
              </option>
            ))}
          </select>
        </div>
        <div className="track-actions">
          <label>
            <input
              type="checkbox"
              checked={compare}
              disabled={m.route.pts.length < 2}
              onChange={(e) => show(e.target.checked)}
            />{' '}
            Compare FPL <i />{' '}
          </label>
          <span>
            <i /> Recorded track
          </span>
          <span>Drag either graph or select a map sample.</span>
        </div>
        {!!issues.length && (
          <details className="track-issues">
            <summary>
              {quantity(issues.length, 'flag')} · {track.skipped} skipped
            </summary>
            {issues.slice(0, warnings).map((w, i) => (
              <button key={i} className="inline-link" onClick={() => seek(points[w.index].time)}>
                Point {w.row} · {w.reason} · nearest retained sample
              </button>
            ))}
            {warnings < issues.length && (
              <button className="inline-link" onClick={() => more(warnings + 30)}>
                More flags
              </button>
            )}
          </details>
        )}
        <details>
          <summary>Export interval · {quantity(last - first + 1, 'sample')}</summary>
          <div className="track-actions">
            <button
              className="secondary"
              disabled={gap || index >= last}
              onClick={() => {
                play(false)
                begin(index)
              }}
            >
              Start here
            </button>{' '}
            {formatSample(a.time)}
            <button
              className="secondary"
              disabled={gap || index <= first}
              onClick={() => {
                play(false)
                end(index)
              }}
            >
              End here
            </button>{' '}
            {formatSample(b.time)}
            <button
              className="inline-link"
              onClick={() => {
                begin(0)
                end(points.length - 1)
              }}
            >
              Reset
            </button>
            <button
              className="primary"
              onClick={() => download('Skyfoil-track.gpx', trackGPX(track, first, last), 'application/gpx+xml')}
            >
              Export GPX
            </button>
          </div>
          <p>
            Export includes selected valid samples with UTC time and location. Elevation is preserved when
            known. Gaps stay split. The original file is unchanged.
          </p>
        </details>
        <p>
          FAA airport directory and Sectional overview. Local relief where available · OpenFreeMap, ©
          OpenMapTiles, © OpenStreetMap contributors, © Mapterhorn.{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OSM credits
          </a>{' '}
          ·{' '}
          <a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">
            Terrain credits
          </a>
        </p>
        <p>
          GPX elevations converted from meters. Datum unknown. Speed is derived from successive sampled
          locations. Gaps over 5 min, jumps over 900 kt and invalid samples break the trace. These are review
          flags only.
        </p>
      </div>
    </dialog>
  )
}
export default function TrackReview({ m }: { m: Model }) {
  const [tracks, set] = useState<Track[]>([]),
    [error, fail] = useState(''),
    [current, open] = useState<Track>(),
    [loading, read] = useState(false)
  async function load(f?: File) {
    if (!f) return
    read(true)
    fail('')
    try {
      if (f.size > 16 * 1024 * 1024) throw Error('GPX exceeds 16 MB.')
      set(trackFile(await f.text()))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      read(false)
    }
  }
  return (
    <div className="personal-tools">
      <b>Review a recorded flight</b>
      <p>
        Choose a GPX track with timestamps. Uses the map area for the lower 48 states. Playback uses the local
        chart overview, airport locations and limited terrain data.
      </p>
      <p className="muted">
        This tab only. No upload or tracking. Clear the recording or reload to remove it. 16 MB and 80,000
        samples maximum.
      </p>
      <div className="row-actions">
        <label className="secondary input-file">
          <Upload size={15} /> {tracks.length ? 'Replace GPX' : 'Open GPX'}
          <input
            type="file"
            aria-label="Open GPX recording"
            accept=".gpx,application/gpx+xml"
            disabled={loading}
            onChange={(e) => {
              void load(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        {!!tracks.length && (
          <button
            className="inline-link"
            onClick={() => {
              set([])
              open(undefined)
              fail('')
            }}
          >
            Clear recording
          </button>
        )}
      </div>
      {loading && <p role="status">Checking times and locations…</p>}
      {error && (
        <p role="alert" className="warn-inline">
          {error}
        </p>
      )}
      {tracks.map((t, i) => (
        <section className="revision" key={i}>
          <b>{t.name}</b>
          <p>
            {quantity(t.points.length, 'sample')} · {quantity(t.issues.length, 'flag')} · {t.skipped} skipped
          </p>
          {t.points.length < 2 ? (
            <p>Too few valid timed samples.</p>
          ) : (
            <>
              <p>
                {formatSample(t.points[0].time)} – {formatSample(t.points.at(-1)!.time)}
              </p>
              <button className="primary" onClick={() => open(t)}>
                Review track
              </button>
            </>
          )}
        </section>
      ))}
      {current && <Viewer track={current} m={m} close={() => open(undefined)} />}
    </div>
  )
}
