import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { number, zoneStyle } from './core'
import type { Model } from './model'
import { phaseInfo, activeUnits, heightAt } from './performance'
import { relationAt } from './profileSpace'
import { summaryId } from './airspace'
import type { Crossing } from './intersections'
import type { TerrainStudy } from './useTerrainStudy'
import type { TerrainResult } from './terrainRead'
import type { Obstacle } from './obstacles'
import { nameOfPoint } from './waypointEdit'

import { columnPeaks } from './terrainGrid'
import { routeTime } from './performance'
import { project } from './basemap'
function groundPath(
  data: TerrainResult | undefined,
  left: number,
  right: number,
  y: (a: number) => number,
  floor: number,
) {
  if (!data) return ''
  const heights = columnPeaks(data.slices, data.length, right - left)
  let trace = '',
    open = false,
    prev = Infinity
  for (let j = 0; j <= heights.length; j++) {
    const h = heights[j],
      px = left + j
    if (h == null) {
      if (open) trace += 'H' + px + 'V' + floor + 'Z'
      open = false
      continue
    }
    const top = Math.round(y(h) * 10) / 10
    if (!open) trace += 'M' + px + ',' + floor + 'V' + top
    else if (top !== prev) trace += 'H' + px + 'V' + top
    open = true
    prev = top
  }
  return trace
}
export function ProfilePlot({
  m,
  study,
  rows,
  selected,
  pick,
  obstacle,
  chooseObstacle,
}: {
  m: Model
  study: TerrainStudy
  rows: Crossing[]
  selected?: Crossing
  pick: (r: Crossing) => void
  obstacle?: Obstacle
  chooseObstacle: (o: Obstacle) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [size, set] = useState({ w: 520, h: 190 })
  const { log, nm, active, move } = m.profileCursor
  const alt = m.route.alt
  const obstacles = study.obstacle?.data?.items
  useEffect(() => {
    const box = new ResizeObserver(([entry]) =>
      set({
        w: Math.max(220, Math.round(entry.contentRect.width)),
        h: Math.max(76, Math.round(entry.contentRect.height)),
      }),
    )
    box.observe(wrap.current!)
    return () => box.disconnect()
  }, [])
  const { w, h } = size
  const graph = useMemo(() => {
    const bands = rows.map((row) => ({ row, ...relationAt(row.z, alt) }))
    // An isolated high shelf must not flatten the terrain trace. Mark clipped
    // boundaries explicitly and provide the full published limits in the list.
    const top = Math.max(alt, study.facts?.highest?.ft ?? 0, obstacles?.[0]?.ft ?? 0, 1500)
    const scale = Math.max(
      top,
      ...bands.filter((b) => b.lo != null && b.hi != null && b.hi <= top * 1.75).map((b) => b.hi!),
    )
    const step = scale > 23000 ? 10000 : scale > 9500 ? 5000 : scale > 4000 ? 2000 : 1000
    const ceiling = Math.ceil((scale * 1.08) / step) * step
    let floor = 0
    for (const v of study.data?.slices || []) if (v.peak) floor = Math.min(floor, v.peak.ft)
    floor = Math.floor(floor / step) * step
    const left = w < 360 ? 43 : 48,
      right = w - 14,
      bottom = h - (h < 120 ? 22 : 30),
      upper = h < 120 ? 13 : 23
    const x = (n: number) => left + ((right - left) * n) / log.nm
    const y = (ft: number) => bottom - ((ft - floor) * (bottom - upper)) / (ceiling - floor)
    const clip = (n: number) => Math.min(ceiling, Math.max(floor, n))
    const cols = Math.min(8, Math.max(2, Math.floor((w - 60) / 82)))
    const ticks = Array.from({ length: 1 + (ceiling - floor) / step }, (_, j) => floor + j * step)
    const jump = Math.ceil(ticks.length / Math.max(2, Math.floor((bottom - upper) / 17)))
    const path = groundPath(study.data, left, right, y, bottom)
    const knots = [0, ...log.markers.map((p) => p.nm)]
    let d = 0
    const vertices = log.rows.map((row, i) => {
      const start = d
      d += row.nm
      knots.push(d)
      return { at: start, label: nameOfPoint(row.from, i) }
    })
    if (log.rows.length) vertices.push({ at: d, label: nameOfPoint(log.rows.at(-1)!.to, log.rows.length) })
    const curve = log.vertical
      ? knots
          .sort((a, b) => a - b)
          .map((n) => x(n) + ',' + y(heightAt(log, n, alt)!))
          .join(' ')
      : ''
    const yAlt = y(alt)
    let lastLabel = -Infinity
    return {
      x,
      y,
      clip,
      yAlt,
      left,
      upper,
      right,
      bottom,
      ceiling,
      background: (
        <>
          <rect x={left} y={upper} width={right - left} height={bottom - upper} fill="#f3f7fa" />
          {ticks.map((ft, i) => (
            <g key={ft}>
              <line x1={left} x2={right} y1={y(ft)} y2={y(ft)} stroke="#d6e2ea" />
              {((i % jump === 0 && ticks.length - 1 - i >= jump) || i === ticks.length - 1) && (
                <text x={left - 4} y={y(ft) + 3} textAnchor="end">
                  {number(ft)}
                </text>
              )}
            </g>
          ))}
          {h >= 120 && (
            <text x="3" y={13} fontWeight={700}>
              ft MSL
            </text>
          )}
          {Array.from({ length: cols + 1 }, (_, i) => (i * log.nm) / cols).map((n, i) => (
            <g key={i}>
              <line x1={x(n)} x2={x(n)} y1={upper} y2={bottom} stroke="#d4e1ea" strokeDasharray="2 3" />
              <text x={x(n)} y={h - 4} textAnchor={i === cols ? 'end' : i === 0 ? 'start' : 'middle'}>
                {n.toFixed(log.nm < 5 ? 2 : 1)}
                {i === cols ? ' NM' : ''}
              </text>
            </g>
          ))}
          {vertices.map(({ at, label }, i) => {
            const px = x(at),
              end = i === vertices.length - 1
            const name = label.length > 9 ? '#' + (i + 1) : label
            const title = i === 0 || end || (px - lastLabel > 68 && right - px > 73)
            if (title) lastLabel = px
            return (
              <g key={i}>
                <line x1={px} x2={px} y1={upper - 7} y2={bottom} stroke="#90a3b4" strokeDasharray="4 3" />
                {title && h >= 120 && (
                  <text
                    x={px}
                    y={13}
                    textAnchor={end ? 'end' : i ? 'middle' : 'start'}
                    fill="#365168"
                    fontWeight={700}
                  >
                    {name}
                  </text>
                )}
              </g>
            )
          })}
          <path d={path} fill="#a7baa3" stroke="#405f50" strokeWidth={1} pointerEvents="none" />
          {study.facts?.gaps.map((v, i) => (
            <rect
              key={i}
              x={x(v.from)}
              y={upper}
              width={Math.max(1, x(v.to) - x(v.from))}
              height={bottom - upper}
              fill="url(#demMissing)"
              pointerEvents="none"
            />
          ))}
          {study.facts?.affected.map((v, i) => (
            <rect
              key={i}
              x={x(v.from) - 1}
              y={upper}
              width={Math.max(3, x(v.to) - x(v.from) + 2)}
              height={bottom - upper}
              fill="#d43126"
              opacity={0.22}
              pointerEvents="none"
            />
          ))}
        </>
      ),
      bands,
      curve,
    }
  }, [w, h, log, alt, rows, study.data, study.facts, obstacles])
  const { x, y, clip, left, right, bottom, upper, yAlt, ceiling } = graph
  const pos = x(nm)
  const track = useRef<number | undefined>(undefined)
  function point(e: PointerEvent<SVGSVGElement>) {
    const b = e.currentTarget.getBoundingClientRect()
    return Math.min(
      log.nm,
      Math.max(0, ((((e.clientX - b.left) * w) / b.width - left) / (right - left)) * log.nm),
    )
  }
  function hover(e: PointerEvent<SVGSVGElement>) {
    if (
      !e.isPrimary ||
      (!e.buttons && e.pointerType !== 'mouse') ||
      (!e.buttons && e.target instanceof Element && e.target.closest('[data-event]:not(.band-hit)'))
    )
      return
    const n = point(e)
    if (track.current) cancelAnimationFrame(track.current)
    track.current = requestAnimationFrame(() => {
      track.current = undefined
      move(n)
    })
  }
  useEffect(
    () => () => {
      if (track.current) cancelAnimationFrame(track.current)
    },
    [log],
  )
  const high = study.facts?.highest
  function probe(distance: number) {
    if (track.current) cancelAnimationFrame(track.current)
    const d = Math.max(0, Math.min(log.nm, distance))
    move(d)
    // Hover never disturbs the camera. Finish a drag / key step with the
    // cursor on screen, including when the drawer covers part of the map.
    const at = routeTime(log, d)
    if (!m.view || !at) return
    const { x, y } = project(m.view, at.point)
    const drawer = wrap.current?.closest<HTMLElement>('.profile-drawer')?.offsetHeight || 0
    if (x < 19 || x > m.view.width - 43 || y < 18 || y > m.view.height - drawer - 18) m.go(at.point)
  }
  const location = () => {
    if (m.profileCursor.point) m.go(m.profileCursor.point, Math.max(9, m.view?.zoom || 0))
  }
  return (
    <div className="profile-plot" ref={wrap}>
      <svg
        viewBox={'0 0 ' + w + ' ' + h}
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        role="slider"
        tabIndex={0}
        aria-label="Distance along route, NM"
        aria-valuemin={0}
        aria-valuemax={log.nm}
        aria-valuenow={nm}
        aria-valuetext={nm.toFixed(2) + ' NM, leg ' + ((active?.leg ?? 0) + 1)}
        onKeyDown={(e) => {
          const step = (log.nm / 256) * (e.shiftKey ? 10 : 1)
          switch (e.key) {
            case 'ArrowRight':
            case 'ArrowUp':
              probe(nm + step)
              break
            case 'ArrowLeft':
            case 'ArrowDown':
              probe(nm - step)
              break
            case 'Home':
              probe(0)
              break
            case 'End':
              probe(log.nm)
              break
            case 'Enter':
              location()
              break
            default:
              return
          }
          e.preventDefault()
          e.stopPropagation()
        }}
        onPointerMove={hover}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) probe(point(e))
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('[data-event]')) return
          if (track.current) cancelAnimationFrame(track.current)
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.focus({ preventScroll: true })
          move(point(e))
        }}
      >
        <defs>
          <pattern id="demMissing" width="7" height="7" patternUnits="userSpaceOnUse">
            <path d="M-1 1L1 -1M0 7L7 0M6 8L8 6" stroke="#7d8894" strokeWidth="1.6" />
          </pattern>
        </defs>
        {graph.background}
        {graph.bands.map(({ row, lo, hi, relation }, i) => {
          const z = row.z,
            color = zoneStyle(z).color,
            chosen = selected === row,
            area = lo != null && hi != null && lo < hi && !z.ex
          const top = area ? y(clip(hi)) : 0
          const actual = area ? y(clip(lo)) - top : 0
          const lane = z.type === 'class' ? 0 : z.type === 'sua' || z.type === 'tfr' ? 1 : 2
          const bh = area ? Math.max(3, actual) : 4
          const x1 = x(row.nm),
            bw = Math.max(3, x(row.exit) - x1),
            y1 = area ? top : bottom + 1 + lane * (h < 120 ? 3 : 5)
          return (
            <g key={i} className="band-hit" data-event="layer" onClick={() => pick(row)}>
              <title>
                {summaryId(z) +
                  ' · ' +
                  relation +
                  ' · ' +
                  (hi != null && hi > ceiling ? 'Top off scale' : 'Inspect')}
              </title>
              <rect
                x={x1}
                y={y1}
                width={bw}
                height={bh}
                fill={color}
                fillOpacity={chosen ? 0.47 : area ? 0.13 : 0.56}
                stroke={chosen ? '#122133' : color}
                strokeWidth={chosen ? 2 : 1}
                strokeDasharray={!area || z.hx || z.lx ? '4 2' : ''}
              />
              {area && bw > 45 && actual >= 15 && (
                <text x={x1 + 4} y={y1 + 12} fill={color} fontWeight={700}>
                  {z.k.slice(0, 5)}
                  {hi > ceiling ? ' ↑' : ''}
                </text>
              )}
            </g>
          )
        })}
        <line x1={left} x2={right} y1={yAlt} y2={yAlt} stroke="#fff" strokeWidth={4} pointerEvents="none" />
        <line
          x1={left}
          x2={right}
          y1={yAlt}
          y2={yAlt}
          stroke="#a01882"
          strokeWidth={1.8}
          strokeDasharray={graph.curve ? '6 4' : ''}
          pointerEvents="none"
        />
        {graph.curve && (
          <polyline points={graph.curve} stroke="#003c70" strokeWidth={2.5} fill="none" pointerEvents="none" />
        )}
        {obstacles?.map((o, i) => {
          const px = x(o.nm),
            py = y(o.ft)
          return (
            <g key={i} data-event="obstacle" onClick={() => chooseObstacle(o)}>
              <title>
                {o.id + ' · ' + o.kind + ' · ' + o.ft + ' ft MSL' + (o.verified ? '' : ' · unverified')}
              </title>
              <path
                d={'M' + px + ' ' + py + 'l-3 7h6Z M' + px + ' ' + (py + 6) + ' V' + y(clip(o.ft - o.agl))}
                stroke={o === obstacle ? '#ffb400' : '#86210d'}
                fill={o.verified ? '#ac2f12' : 'white'}
                strokeWidth={o === obstacle ? 2.6 : 1}
              />
            </g>
          )
        })}
        {high && (
          <g
            data-event="peak"
            onClick={() => {
              move(high.nm, undefined, high.point)
              m.go(high.point, 11)
            }}
          >
            <circle
              cx={x(high.nm)}
              cy={y(high.ft)}
              r="5"
              fill={high.ft >= alt ? '#b42114' : '#41594b'}
              stroke="white"
              strokeWidth="1.6"
            />
            <title>{number(high.ft) + ' ft highest cell'}</title>
          </g>
        )}
        {log.markers.map((p, i) => {
          const line = x(p.nm),
            tx = Math.max(left + 16, Math.min(right - 16, line))
          const flag = Math.max(upper + 9, Math.min(bottom - 10, yAlt + (i ? 15 : -15)))
          return (
            <g key={p.name} data-event={p.name} onClick={() => m.showPhase(p)}>
              <title>{phaseInfo(p, activeUnits(m.route))}</title>
              <line x1={line} x2={line} y1={upper} y2={bottom} stroke="#00636b" strokeDasharray="2 2" />
              <rect x={tx - 15} y={flag - 8} width="30" height="16" fill="#00636b" />
              <text x={tx} y={flag + 3.5} fill="white" fontWeight={700} textAnchor="middle">
                {p.name}
              </text>
            </g>
          )
        })}
        <g pointerEvents="none">
          <line
            x1={pos}
            x2={pos}
            y1={upper - 6}
            y2={bottom + (h < 120 ? 9 : 15)}
            stroke="#102640"
            strokeWidth="1.6"
          />
          <circle
            cx={pos}
            cy={y(heightAt(log, nm, alt) ?? alt)}
            r="4"
            fill="white"
            stroke="#12385f"
            strokeWidth={2}
          />
        </g>
      </svg>
    </div>
  )
}
