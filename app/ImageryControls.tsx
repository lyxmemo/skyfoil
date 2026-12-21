import { useState, useEffect, type Dispatch, type SetStateAction } from 'react'
import { Map as MapIcon, Play, Pause } from 'lucide-react'
import { zTime, coords, type Filters } from './core'
import type { Model } from './model'
import { freshnessLabel } from './imageLabel'
import {
  sources,
  imageProducts,
  layerTitle,
  legendUrl,
  pickedTime,
  timedLayers,
  type ImageProduct,
  type ImageTimes,
  type TimedLayer,
} from './imagery'
import { stormTracks } from './stormHistory'
import { External, Close, IconButton } from './ui'
import { Feed } from './WeatherTools'
import { quantity } from './units'

type Props = { m: Model; stamps: ImageTimes }
const enabled = (layers: Filters) => timedLayers.filter((k) => layers[k])
function frameLabel(m: Model, stamps: ImageTimes, k: TimedLayer) {
  const t = k === 'tracks' ? m.wx.tracks.at(-1)?.time : pickedTime(m.wx[k], stamps[k])
  return freshnessLabel(t, m.status[k], m.now)
}
export function RadarStrip({ m, stamps }: Props) {
  const active = enabled(m.layers)
  return (
    <div className="radar-strip" role="status">
      <div className="strip-times">
        {active.map((k) => (
          <button key={k} title={'Hide ' + layerTitle(k)} onClick={() => m.layer(k, false)}>
            <b>{layerTitle(k)}</b> {frameLabel(m, stamps, k)} ×
          </button>
        ))}
      </div>
      <button
        onClick={() => {
          m.open(null)
          m.choose(null)
        }}
      >
        <MapIcon size={14} />
        View map
      </button>
    </div>
  )
}
export function ImageryControls({
  m,
  stamps,
  update,
}: Props & { update: Dispatch<SetStateAction<ImageTimes>> }) {
  const products = enabled(m.layers),
    images = products.filter((k): k is ImageProduct => k !== 'tracks')
  const [selected, pick] = useState<ImageProduct>('radar')
  const k = images.includes(selected) ? selected : images[0]
  const [playing, start] = useState<ImageProduct>()
  const seq = k ? m.wx[k] : [],
    time = pickedTime(seq, stamps[k]),
    index = seq.indexOf(time)
  const setTime = (ms: number | undefined) => update((prev) => ({ ...prev, [k]: ms }))
  const play = !!k && playing === k && seq.length > 1
  useEffect(() => {
    if (!play || !m.layers[k]) return
    const timer = window.setTimeout(
      () => {
        update((prev) => ({ ...prev, [k]: seq[(index + 1) % seq.length] }))
      },
      index === seq.length - 1 ? 1800 : 1350,
    )
    return () => clearTimeout(timer)
  }, [play, seq, index, k, update, m.layers])
  if (!products.length) return null
  return (
    <div className="radar-time surface imagery-clock">
      {products.length > 1 && (
        <div className="imagery-tabs">
          {products.map((product) => (
            <button
              key={product}
              aria-pressed={product === k}
              title={product === 'tracks' ? 'Hide tracks' : 'Adjust ' + layerTitle(product)}
              onClick={() => {
                if (product === 'tracks') {
                  m.layer(product, false)
                  return
                }
                pick(product)
                start(undefined)
              }}
            >
              {layerTitle(product)} {frameLabel(m, stamps, product)} {product === 'tracks' ? '×' : ''}
            </button>
          ))}
        </div>
      )}
      {k ? (
        <>
          <div>
            <b>{layerTitle(k)}</b>
            {time > 0 && seq.length > 1 && (
              <>
                <IconButton
                  title={play ? 'Pause ' + layerTitle(k) : 'Play ' + layerTitle(k) + ' history'}
                  icon={play ? Pause : Play}
                  click={() => start(play ? undefined : k)}
                  size={16}
                />
                <input
                  type="range"
                  aria-label={layerTitle(k) + ' frame'}
                  aria-valuetext={zTime(time, true)}
                  min={0}
                  max={seq.length - 1}
                  value={index}
                  onChange={(e) => {
                    start(undefined)
                    setTime(seq[+e.currentTarget.value])
                  }}
                />
              </>
            )}
            <strong title={time ? zTime(time, true) : undefined}>{frameLabel(m, stamps, k)}</strong>
            <Close
              click={() => {
                start(undefined)
                m.layer(k, false)
              }}
              title={'Hide ' + layerTitle(k)}
            />
          </div>
          <div className="subtle">
            <span>{sources[k].name}</span>
            {time > 0 ? (
              <button
                className="inline-link"
                onClick={() => {
                  start(undefined)
                  setTime(undefined)
                }}
              >
                {index === seq.length - 1 ? 'Latest' : 'Latest →'}
              </button>
            ) : (
              <button className="inline-link" disabled={m.status[k]?.busy} onClick={() => m.refresh(k)}>
                Retry
              </button>
            )}
            <button className="inline-link" onClick={() => m.open('legend')}>
              Key
            </button>
          </div>
        </>
      ) : (
        <div>
          <b>Tracks</b>
          <span>ProbSevere</span>
          <strong>{frameLabel(m, stamps, 'tracks')}</strong>
          <Close title="Hide tracks" click={() => m.layer('tracks', false)} />
        </div>
      )}
    </div>
  )
}
export function StormSummary({ m }: { m: Model }) {
  const frames = m.wx.tracks
  const current = frames.at(-1)
  const all = stormTracks(frames)
  return (
    <div className="storm-points">
      <Feed k="tracks" m={m} always />
      {current ? (
        <details className="transfer">
          <summary>
            {quantity(all.length, 'object')} · {zTime(current.time, true)}
          </summary>
          <p>
            NOAA MRMS ProbSevere 3.0 · published {zTime(current.published, true)}. Sampled centers of model
            polygons, not a forecast track.
          </p>
          <p className="muted">
            {quantity(frames.length, 'frame')} available ·{' '}
            {quantity(
              frames.reduce((n, f) => n + f.skipped, 0),
              'shape',
            )}{' '}
            omitted. No line through gaps or changed IDs.
          </p>
          {all.map((track) => (
            <details className="study-item" key={track.id}>
              <summary>
                #{track.id} · {quantity(track.points.length, 'point')}
              </summary>
              {track.points.map((p) => (
                <button
                  className="study-link"
                  key={p.time}
                  onClick={() => {
                    m.fit(track.points.length === 1 ? [p] : track.points)
                    m.open(null)
                    m.choose(null)
                    if (track.points.length === 1) m.go(p, 8)
                  }}
                >
                  {zTime(p.time, true)} · {coords(p, 3, m.prefs.dms)}
                </button>
              ))}
            </details>
          ))}
        </details>
      ) : (
        <p className="muted">No recent history available.</p>
      )}
    </div>
  )
}
function LegendImage({ k }: { k: ImageProduct }) {
  const [failed, set] = useState(false)
  return failed ? (
    <p className="muted">
      Scale unavailable.{' '}
      <button className="inline-link" onClick={() => set(false)}>
        Retry
      </button>
    </p>
  ) : (
    <div className="wx-scale">
      <img
        loading="lazy"
        alt={sources[k].name + ' · publisher scale'}
        src={legendUrl(k)}
        onError={() => set(true)}
      />
    </div>
  )
}
export function ImageryLegend({ layers }: { layers: Filters }) {
  return (
    <>
      <h4>Station labels</h4>
      <p className="muted">
        V · VFR, M · MVFR, I · IFR, L · LIFR, ? · unknown. T is air temperature and Δ is temperature minus dew
        point. A dash means missing. Select a station for the raw METAR.
      </p>
      <h4>Radar reflectivity · dBZ</h4>
      <LegendImage k={layers.composite ? 'composite' : 'radar'} />
      <p className="muted">
        NOAA MRMS. Base and composite reflectivity have separate frame times. The two use the same scale.
        Composite uses reflectivity through the column. Missing returns may indicate a gap in coverage.
      </p>
      <h4>GOES East &amp; West · IR</h4>
      <p className="muted">
        NOAA nowCOAST band 14 · 11.2 μm. Grayscale longwave imagery at 2 km resolution. No cloud height is
        implied.
      </p>
      <h4>Lightning strike density</h4>
      <LegendImage k="lightning" />
      <p className="muted">
        NOAA OPC via nowCOAST · 15-minute accumulation on an 8 km grid. Strikes per km² per minute × 1,000.
        Derived from Vaisala NLDN and GLD360. The grid does not locate individual strikes.
      </p>
      <External href="https://ocean.weather.gov/lightning/lightning_pdd.php">Product description</External>
      <h4>Storm object history</h4>
      <p className="muted">
        Plum square · latest center. Dots and lines join consecutive footprints of the same ProbSevere ID.
        Position is approximate. No future motion shown.
      </p>
      <External href="https://mrms.ncep.noaa.gov/ProbSevere/PROBSEVERE/">NOAA · MRMS source</External>
      {imageProducts.filter((k) => layers[k]).length > 1 && (
        <p className="warn-inline">
          Overlapping layers can obscure each other. Compare their individual UTC times.
        </p>
      )}
    </>
  )
}
