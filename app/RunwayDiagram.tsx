import { diagramEnds, surfaceSummary } from './fields'
import { useId } from 'react'
import { type Runway, type Airport, RAD, type RunEnd } from './core'
export default function RunwayDiagram({
  runways,
  airport,
  large = false,
  focus = '',
}: {
  runways: Runway[]
  airport: Airport
  large?: boolean
  focus?: string
}) {
  const prefix = useId().replaceAll(':', '')
  const paths = runways.flatMap((r) => {
    const pair = diagramEnds(r)
    if (!pair.length) return []
    return [
      {
        r,
        pts: pair.slice(0, 2).map((e) => ({
          x: (e.p[1]! - airport.lon) * Math.cos(airport.lat * RAD),
          y: airport.lat - e.p[0]!,
          e,
        })),
      },
    ]
  })
  if (!paths.length) return <div className="diagram-placeholder">No mapped FAA positions</div>
  const points = paths.flatMap((r) => r.pts)
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const xc = (Math.min(...xs) + Math.max(...xs)) / 2,
    yc = (Math.min(...ys) + Math.max(...ys)) / 2
  const w = 320,
    h = large ? 220 : 142
  const scale = Math.min(
    Number.MAX_SAFE_INTEGER,
    (w - 76) / (Math.max(...xs) - Math.min(...xs)),
    (h - 55) / (Math.max(...ys) - Math.min(...ys)),
  )
  if (!Number.isFinite(scale)) return null
  const size = large ? 7.2 : 5.8
  const xy = (p: { x: number; y: number; e: RunEnd }) => ({
    x: (p.x - xc) * scale + w / 2,
    y: (p.y - yc) * scale + h / 2,
    e: p.e,
  })
  const labels: Array<{ x: number; y: number; tx: number; ty: number; id: string; k: string }> = []
  const pads = paths.filter((path) => path.pts.length === 1).map(({ r, pts }) => ({ r, p: xy(pts[0]) }))
  const edges = paths
    .filter((path) => path.pts.length === 2)
    .map(({ r, pts }) => {
      const [a, b] = pts.map(xy)
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      const length = Math.hypot(a.x - b.x, a.y - b.y)
      for (const q of [a, b]) {
        const t = angle + (q === a ? Math.PI : 0)
        let x = 0,
          y = 0
        let best = Infinity
        for (const angleOffset of [0, 0.48, -0.48, 0.88, -0.88, 1.22, -1.22, 1.5, -1.5]) {
          for (const radius of [15, 21, 27, 33]) {
            const tx = Math.max(16, Math.min(w - 16, q.x + Math.cos(t + angleOffset) * radius)),
              ty = Math.max(10, Math.min(h - 10, q.y + Math.sin(t + angleOffset) * (radius - 1)))
            const overlap = labels.some((l) => Math.abs(l.x - tx) < 27 && Math.abs(l.y - ty) < 12.5)
            const block = points.map(xy).some((p) => Math.abs(p.x - tx) < 13 && Math.abs(p.y - ty) < 8)
            const cost = (overlap ? 1000 : 0) + (block ? 200 : 0) + Math.abs(angleOffset) * 13 + radius
            if (cost < best) {
              best = cost
              x = tx
              y = ty
            }
          }
        }
        labels.push({ x, y, tx: q.x, ty: q.y, id: q.e.id, k: r.id })
      }
      return { r, a, b, length, angle }
    })
  return (
    <svg
      className={'diagram' + (large ? ' tall' : '')}
      viewBox={'0 0 ' + w + ' ' + h}
      role="img"
      aria-label={
        airport.id + ' · ' + surfaceSummary(paths.map((v) => v.r)).totals + ' shown. North up. Schematic only.'
      }
    >
      <defs>
        <pattern id={prefix + 'grid'} width="19" height="19" patternUnits="userSpaceOnUse">
          <path d="M19 0H0V19" fill="none" stroke="#c8dbe8" strokeWidth=".8" opacity=".86" />
        </pattern>
      </defs>
      <rect width={w} height={h} fill="#edf4f9" />
      <rect width={w} height={h} fill={'url(#' + prefix + 'grid)'} />
      <g stroke="#b5cddd" fill="none" strokeWidth=".9" opacity=".8">
        <circle cx={w / 2} cy={h / 2} r={h * 0.39} />
        <circle cx={w / 2} cy={h / 2} r={h * 0.65} strokeDasharray="3 5" />
        {Array.from({ length: 36 }, (_, i) => (
          <line
            key={i}
            x1={w / 2}
            y1={h * 0.11}
            x2={w / 2}
            y2={h * 0.11 + (i % 3 ? 2.2 : 4.6)}
            transform={'rotate(' + i * 10 + ' ' + w / 2 + ' ' + h / 2 + ')'}
          />
        ))}
      </g>
      <g transform="translate(19 28)">
        <path d="M0 -8L-5 7L0 3L5 7Z" fill="#365375" />
        <path d="M0 -8L0 3L5 7Z" fill="#829aad" />
        <text fill="#314b66" y="-11" fontSize="10.8" textAnchor="middle" fontWeight="780">
          N
        </text>
      </g>
      {edges.map(({ r, a, length, angle }) => (
        <g
          key={r.id}
          transform={'translate(' + a.x + ' ' + a.y + ') rotate(' + angle / RAD + ')'}
          opacity={focus && focus !== r.id ? 0.38 : 1}
        >
          <rect x="-1" y={-size / 2 - 1} height={size + 2} width={length + 2} rx=".6" fill="white" />
          <rect y={-size / 2} height={size} width={length} fill={focus === r.id ? '#036ddd' : '#364f6b'} />
          <path
            d={
              'M2 ' +
              -size * 0.4 +
              ' v' +
              size * 0.8 +
              ' M' +
              (length - 2) +
              ' ' +
              -size * 0.4 +
              ' v' +
              size * 0.8
            }
            stroke="#fff"
            strokeWidth="1.1"
          />
          <path d={'M5 0H' + (length - 5)} stroke="#fff" strokeWidth="1" strokeDasharray="4 3" />
        </g>
      ))}
      {pads
        .slice()
        .sort((a, b) => Number(a.r.id === focus) - Number(b.r.id === focus))
        .map(({ r, p }) => (
          <g
            key={r.id}
            opacity={focus && focus !== r.id ? 0.38 : 1}
            transform={'translate(' + p.x + ' ' + p.y + ')'}
          >
            <title>{r.id}</title>
            <circle
              r={large ? 4.2 : 3.5}
              stroke="white"
              strokeWidth={1.4}
              fill={focus === r.id ? '#036ddd' : '#087169'}
            />
            {(r.id === focus || (!edges.length && pads.length === 1)) && (
              <text
                y="-14"
                textAnchor="middle"
                fill="#0c4652"
                fontWeight="780"
                fontSize={12}
                stroke="#edf4f9"
                strokeWidth={3.1}
                paintOrder="stroke"
              >
                {r.id}
              </text>
            )}
          </g>
        ))}
      {labels.map((a) => (
        <g opacity={focus && focus !== a.k ? 0.5 : 1} key={a.id + a.k}>
          {Math.hypot(a.x - a.tx, a.y - a.ty) > 18 && (
            <line x1={a.x} y1={a.y} x2={a.tx} y2={a.ty} stroke="#6080a6" strokeWidth="1" />
          )}
          <text
            x={a.x}
            y={a.y + 0.3}
            fontSize={large ? 12 : 11.7}
            fill={focus === a.k ? '#0964c4' : '#143450'}
            fontWeight="790"
            textAnchor="middle"
            dominantBaseline="central"
            stroke="#edf4f9"
            strokeWidth={3.1}
            paintOrder="stroke"
          >
            {a.id}
          </text>
        </g>
      ))}
    </svg>
  )
}
