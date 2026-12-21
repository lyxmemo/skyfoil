import { pages } from './hosting'
import { mapSource } from './chartObjects'
import { useState } from 'react'
import { clockAt, quantity } from './units'
import { cycle, number, zoneName, zoneStyle, coords, type Zone } from './core'
import type { Model } from './model'
import type { Peak, Interval } from './terrainGrid'
import { pixelSpacingM } from './profile'
import type { TerrainStudy } from './useTerrainStudy'
import { dofState, obstacleSource, obstacleSpec, type Obstacle } from './obstacles'
import { type Crossing, zoneKey } from './intersections'
import { crossingTimes, layerSource, relationAt } from './profileSpace'
import { zoneLimits } from './airspace'
import { activeUnits, phaseInfo } from './performance'
import { feedState } from './freshness'
import { External } from './ui'

export const nmText = (nm: number) => nm.toFixed(2) + ' NM'
const span = (s: Interval) => s.from.toFixed(2) + ' – ' + nmText(s.to)
export function excess(ft: number, alt: number) {
  const over = ft - alt
  return over === 0
    ? 'At input line'
    : number(Math.abs(over)) + ' ft ' + (over > 0 ? 'above' : 'below') + ' input line'
}
export const peakText = (peak: Peak, alt: number) =>
  number(peak.ft) + ' ft · ' + excess(peak.ft, alt) + ' · ' + nmText(peak.nm)
function RangeList({ m, items, title }: { m: Model; items: Interval[]; title: string }) {
  const [more, set] = useState(20)
  if (!items.length) return null
  return (
    <details>
      <summary>
        {title} · {items.length}
      </summary>
      {items.slice(0, more).map((s, i) => (
        <button
          className="band-link"
          key={i}
          onClick={() => {
            m.profileCursor.move((s.from + s.to) / 2)
            const at = m.profileCursor.log
            // Keep the whole interval on screen.
            const a = routeTime(at, s.from)?.point,
              b = routeTime(at, s.to)?.point
            if (a && b) m.fit([a, b])
          }}
        >
          {span(s)}
        </button>
      ))}
      {items.length > more && (
        <button className="inline-link" onClick={() => set(more + 20)}>
          Show more
        </button>
      )}
    </details>
  )
}
import { routeTime } from './performance'
export function ElevationReport({
  m,
  study,
  jump,
}: {
  m: Model
  study: TerrainStudy
  jump: (p: Peak) => void
}) {
  const { data, facts, width, error } = study
  const alt = m.route.alt
  const high = facts?.highest
  const spacing = data && pixelSpacingM((high?.point || m.route.pts[0]).lat, data.z, 512)
  const sample = facts?.legacy
  return (
    <>
      <div className="profile-line">
        <b>Mapterhorn DEM</b>
        <button className="inline-link" onClick={study.retry} disabled={study.busy}>
          Refresh
        </button>
      </div>
      <label className="profile-check">
        <input type="checkbox" checked={study.fine} onChange={(e) => study.higher(e.target.checked)} />
        Request z11 · up to 42 tiles
      </label>
      {study.busy && <p role="status">Recalculating terrain…</p>}
      {error && <p className="profile-warn">{error}</p>}
      {data && facts && (
        <>
          {high ? (
            <button className={'band-link' + (high.ft >= alt ? ' risk' : '')} onClick={() => jump(high)}>
              <b>Highest {width ? 'corridor' : 'track'} cell</b>
              <span>{peakText(high, alt)}</span>
              <span>
                {coords(high.point, 4, m.prefs.dms)} · {high.offsetNM?.toFixed(2)} NM offset
              </span>
            </button>
          ) : (
            <p className="profile-warn">Terrain coverage unavailable.</p>
          )}
          {facts.first && (
            <button className="band-link risk" onClick={() => jump(facts.first!)}>
              First bin at or above line · {nmText(facts.first.nm)}
            </button>
          )}
          {high && !facts.first && <p>No exceedance in checked cells. Unobserved terrain may be higher.</p>}
          <RangeList m={m} items={facts.affected} title="Affected bins" />
          {!!facts.gaps.length && (
            <p className="profile-warn">
              Gaps · {data.missingTiles.length} missing tiles. Incomplete bins are hatched.
            </p>
          )}
          <RangeList m={m} items={facts.gaps} title="Missing ranges" />
          {sample && (
            <button className={'band-link' + (sample.ft >= alt ? ' risk' : '')} onClick={() => jump(sample)}>
              <b>
                Highest sample · {data.samples.filter(Boolean).length} / {data.samples.length}
              </b>
              <span>{peakText(sample, alt)}</span>
              <span>Legacy centerline · {Math.round((data.length * 1852) / 256)} m steps</span>
            </button>
          )}
          {facts.firstSample && (
            <button className="band-link risk" onClick={() => jump(facts.firstSample!)}>
              First sample at or above line · {nmText(facts.firstSample.nm)}
            </button>
          )}
          <p>
            {number(data.valid)} / {number(data.cells)} cells · z{data.z} · {data.tiles} tiles · ~
            {spacing?.toFixed(0)} m grid near peak.{' '}
            {data.limited ? 'Lower zoom used to limit tile requests.' : ''}
          </p>
          <p>
            Read {clockAt(data.read)}. Survey date and vertical uncertainty unknown. Cell spacing does not
            establish accuracy.{' '}
            {width > 0 ? 'Corridor includes cells touching its edge plus a conservative rounding margin. ' : ''}
            Ranges are display bins.
          </p>
        </>
      )}
      <p>
        Comparison uses the horizontal input line. Neither the rate estimate nor this grid establishes
        clearance.
      </p>
      <External href="https://mapterhorn.com/attribution">Terrain sources</External>
    </>
  )
}

function sourceName(z: Zone) {
  if (z.type === 'class') return 'FAA directory ' + cycle.plateCycle
  if (z.type === 'sua') return 'FAA SUA · ' + cycle.suaUpdated + ' · Activity unknown'
  if (z.type === 'tfr') return 'FAA TFR · ' + (z.phase || 'Check time and original notice')
  return 'AWC · ' + (z.forecast ? 'Forecast ' + clockAt(z.forecast) : 'Issued ' + clockAt(z.issued))
}
export function BandReport({
  m,
  rows,
  selected,
  pick,
}: {
  m: Model
  rows: Crossing[]
  selected?: Crossing
  pick: (r: Crossing) => void
}) {
  const [only, filter] = useState(false)
  const { log, nm } = m.profileCursor
  const items = only ? rows.filter((r) => r.nm <= nm + 1e-6 && r.exit >= nm - 1e-6) : rows
  const gaps = [
    ...['controlled', 'transitions', 'sua'].filter((k) => !m.cat.extensions.has(k)),
    ...(['tfr', 'airmet', 'sigmet'] as const).filter((k) => feedState(m.status[k], m.now) !== 'Ready'),
  ]
  return (
    <>
      <div className="profile-line">
        <b>{quantity(items.length, 'crossing')}</b>
        <label className="profile-check">
          <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
          At cursor
        </label>
      </div>
      {!!gaps.length && <p className="profile-warn">Check sources · {gaps.join(', ')}</p>}
      <p>
        Position of {number(m.route.alt)} ft MSL. Unscaled strips mark other references. Horizontal boundaries
        are approximate.
      </p>
      {items.map((r) => {
        const { z } = r,
          picked = r === selected
        const test = relationAt(z, m.route.alt)
        return (
          <div
            key={zoneKey(z) + '/' + r.nm}
            data-zone={zoneKey(z)}
            className={'space-band' + (picked ? ' picked' : '')}
          >
            <button
              className="band-link"
              style={{ borderLeftColor: zoneStyle(z).color }}
              aria-expanded={picked}
              onClick={() => pick(r)}
            >
              <b>
                {zoneName(z)} · {test.relation}
              </b>
              <span>{[z.n, z.s].filter(Boolean).join(' · ')}</span>
              <span>
                {zoneLimits(z)} · {r.touch ? 'Touch at ' + nmText(r.nm) : span({ from: r.nm, to: r.exit })}
              </span>
              <span>{crossingTimes(r, log)}</span>
              {test.why && <span>{test.why}</span>}
            </button>
            {picked && (
              <div className="band-text">
                <b>{sourceName(z)}</b>
                <p>{layerSource(z)}</p>
                <button className="inline-link" onClick={() => m.locateZone(z, r.p)}>
                  Open area on map
                </button>
              </div>
            )}
          </div>
        )
      })}
      {!items.length && <p>No crossing in loaded layers at this selection. Verify coverage and activity.</p>}
    </>
  )
}
export function ObstacleReport({
  m,
  study,
  selected,
  pick,
}: {
  m: Model
  study: TerrainStudy
  selected?: Obstacle
  pick: (r: Obstacle) => void
}) {
  const [take, set] = useState(15)
  const obs = study.obstacle,
    data = obs?.data,
    loading = obs && !data && !obs.error
  const list =
    selected && data?.items.includes(selected)
      ? [selected, ...data.items.filter((x) => x !== selected)]
      : data?.items
  return (
    <>
      <div className="profile-line">
        <b>{pages ? 'FAA DOF snapshot' : 'FAA Daily DOF'}</b>
        <button className="inline-link" disabled={loading} onClick={study.loadObstacles}>
          {loading ? 'Reading…' : data ? 'Recheck file' : 'Load obstacles'}
        </button>
      </div>
      <p>
        {pages
          ? 'Regional files · ' +
            mapSource.dof.date +
            '. Your browser checks the route against this historical snapshot. Verify the current Daily DOF.'
          : 'Fixed FAA download · about 20 MB. Route stays local. File retained in server memory for up to 30 min.'}
      </p>
      {obs?.error && <p className="profile-warn">{obs.error}</p>}
      {!data && <p className="profile-warn">Obstacles unchecked. Clearance unknown.</p>}
      {data && list && (
        <>
          <p className="profile-warn">
            {pages
              ? 'Archive · ' + mapSource.dof.date + ' · Not live'
              : dofState(data, m.now, m.clockWarning) + ' · File modified ' + clockAt(data.modified)}
            . Retrieved {clockAt(data.read)}. Validity unknown.
          </p>
          <b>
            {number(data.matches)} leg matches · {number(data.unverified)} unverified
          </b>
          <p>
            Each leg checked within {nmText(study.width)} per side plus known horizontal tolerance.{' '}
            {number(data.uncertain)} matches have unknown tolerances. Unbounded uncertainty outside this search
            is unresolved.
          </p>
          <p>
            {number(data.records)} {pages ? 'regional' : 'file'} records · {number(data.ignored)} unreadable.{' '}
            {data.matches > list.length ? 'Showing the highest ' + list.length + ' only.' : ''} Heights are
            published values. No clearance determination.
          </p>
          {list.slice(0, take).map((o) => (
            <div className={'space-band' + (selected === o ? ' picked' : '')} key={o.id + '-' + o.leg}>
              <button className={'band-link' + (o.ft >= m.route.alt ? ' risk' : '')} onClick={() => pick(o)}>
                <b>
                  {o.id} · {o.kind} · {number(o.ft)} ft MSL
                </b>
                <span>
                  {o.verified ? 'Verified' : 'Unverified'} · {number(o.agl)} ft AGL ·{' '}
                  {o.edge ? 'Tolerance edge' : 'Leg ' + (o.leg + 1)} · {nmText(o.nm)}
                </span>
              </button>
              {selected === o && (
                <div className="band-text">
                  <p>
                    {coords(o.point, 5, m.prefs.dms)} · {nmText(o.offset)} offset
                  </p>
                  <p>
                    Code {o.accuracy} · horizontal{' '}
                    {o.horizontal == null ? 'unknown' : '±' + o.horizontal.toFixed(3) + ' NM'} · vertical{' '}
                    {o.vertical == null ? 'unknown' : '±' + o.vertical + ' ft'}
                  </p>
                  <p>{o.raw}</p>
                </div>
              )}
            </div>
          ))}
          {take < list.length && (
            <button className="inline-link" onClick={() => set(take + 20)}>
              More obstacles
            </button>
          )}
        </>
      )}
      <p>
        <External href={obstacleSource}>FAA file</External> ·{' '}
        <External href={obstacleSpec}>Accuracy codes</External>
      </p>
    </>
  )
}

export function PerformanceReport({ m }: { m: Model }) {
  const { log } = m.profileCursor
  return (
    <>
      <b>{log.model}</b>
      {log.warning && <p className="profile-warn">{log.warning}</p>}
      <p>{log.assumptions}</p>
      <p>{log.source}</p>
      {log.markers.map((p) => (
        <button key={p.name} className="band-link" onClick={() => m.showPhase(p)}>
          {phaseInfo(p, activeUnits(m.route))} · Leg {p.leg + 1}
        </button>
      ))}
      {!log.markers.length && <p>Use Flight plan → Aircraft to review climb and descent.</p>}
      <p>
        Magenta line · entered MSL reference.{' '}
        {log.vertical ? 'Blue line · rate study.' : 'No vertical path calculated.'}
      </p>
    </>
  )
}
