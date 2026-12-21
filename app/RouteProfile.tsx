'use client'
import './profileStudy.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MountainSnow, ChevronDown, MapPin, Scan, Expand, Shrink } from 'lucide-react'
import type { Model } from './model'
import { cycle, number } from './core'
import { heightText } from './units'
import { crossings, zoneKey, type Crossing } from './intersections'
import { activeUnits, heightAt } from './performance'
import { nameOfPoint } from './waypointEdit'
import { useTerrainStudy, type TerrainStudy } from './useTerrainStudy'
import { type Peak } from './terrainGrid'
import type { Obstacle } from './obstacles'
import {
  nmText,
  excess,
  ElevationReport,
  BandReport,
  ObstacleReport,
  PerformanceReport,
} from './ProfileReports'
import { ProfilePlot } from './ProfilePlot'
import { Close, IconButton } from './ui'

export function RouteProfile({ m }: { m: Model }) {
  const study = useTerrainStudy(m)
  const { open } = m.profileCursor
  const host = document.getElementById('profile-host')
  const high = study.facts?.highest
  const target = m.route.alt
  const count = study.facts?.gaps.length
  const range = study.width ? 'Corridor' : 'Track'
  const status = study.busy
    ? 'Recalculating terrain…'
    : study.error
      ? 'Terrain unavailable'
      : study.stale
        ? 'Route changed · recalculate'
        : high
          ? (high.ft >= target ? range + ' · ' + excess(high.ft, target) : 'No exceedance in checked cells') +
            (count ? ' · gaps' : '')
          : study.data
            ? 'Terrain unavailable'
            : ''
  return (
    <div className="route-profile">
      <button
        className="profile-expander"
        aria-expanded={open}
        aria-controls={open ? 'profile-drawer' : undefined}
        onClick={() => m.toggleProfile(!open)}
      >
        <MountainSnow size={17} />
        Profile<span>{heightText(target, m.prefs.metric, 'MSL')}</span>
        <ChevronDown size={16} />
      </button>
      {status && (
        <button
          className={'profile-recall' + (study.error || !high || high.ft >= target || count ? ' flagged' : '')}
          onClick={() => m.toggleProfile(true)}
        >
          {status}
          {high ? ' · ' + nmText(high.nm) : ''}
          {study.facts?.legacy && study.facts.legacy.ft >= target && (
            <small>
              Highest sample · {excess(study.facts.legacy.ft, target)} · {nmText(study.facts.legacy.nm)}
            </small>
          )}
          <small>
            {study.obstacle?.data ? 'Limited obstacle file' : 'Obstacles unchecked'} · Clearance unknown
          </small>
        </button>
      )}
      {open && host && createPortal(<ProfileDrawer m={m} study={study} />, host)}
    </div>
  )
}
const tabs = ['Terrain', 'Airspace', 'Obstacles', 'Phases'] as const
type Page = (typeof tabs)[number]
function ProfileDrawer({ m, study }: { m: Model; study: TerrainStudy }) {
  const { log, active, nm, move, point, marker } = m.profileCursor
  const [full, expand] = useState(false),
    [page, set] = useState<Page>('Terrain')
  const [details, inspect] = useState(false)
  const [zone, select] = useState<string>()
  const [obstacle, show] = useState<Obstacle>()
  const pane = useRef<HTMLDivElement>(null),
    root = useRef<HTMLElement>(null)
  const rows = useMemo(
    () => crossings(m.route.pts, [...m.cat.zones, ...m.wx.tfr, ...m.wx.sigmet, ...m.wx.airmet]),
    [m.route.pts, m.cat, m.rev, m.wx.tfr, m.wx.sigmet, m.wx.airmet],
  )
  const selected = rows.find((r) => zoneKey(r.z) + '/' + r.nm === zone)
  const high = study.facts?.highest,
    alt = m.route.alt
  const vertical = heightAt(log, nm, alt)
  const u = activeUnits(m.route)
  const cell = study.data?.slices.find((s) => s.from <= nm + 1e-8 && s.to >= nm - 1e-8)
  useEffect(() => {
    root.current?.querySelector<SVGElement>('svg[role=slider]')?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0
  }, [page, study.id])
  function tab(next: Page) {
    inspect(true)
    set(next)
    if (next !== 'Airspace') select(undefined)
    if (next !== 'Obstacles') show(undefined)
  }
  function jump(p: Peak) {
    move(p.nm, undefined, p.point)
    m.go(p.point, 11)
    tab('Terrain')
    inspect(false)
  }
  function band(r: Crossing) {
    tab('Airspace')
    const id = zoneKey(r.z) + '/' + r.nm
    select(id)
    move(r.nm)
    m.go(r.p, 10)
    requestAnimationFrame(() => {
      const active = pane.current?.querySelector<HTMLElement>('.space-band.picked')
      if (active && pane.current)
        pane.current.scrollTop += active.getBoundingClientRect().top - pane.current.getBoundingClientRect().top
    })
  }
  function choose(o: Obstacle) {
    tab('Obstacles')
    show(o)
    move(o.nm, undefined, o.point)
    m.go(o.point, 12)
    if (pane.current) pane.current.scrollTop = 0
  }
  const leg = active?.leg ?? 0
  const read = active ? nameOfPoint(active.row.from, leg) + ' → ' + nameOfPoint(active.row.to, leg + 1) : '—'
  const stale = study.error || !study.data
  return (
    <section
      id="profile-drawer"
      ref={root}
      className={'profile-drawer' + (full ? ' tall' : '') + (details ? ' reading' : '')}
      aria-label="Route profile"
    >
      <div className="plot-toolbar">
        <b>Profile</b>
        <button
          type="button"
          className={'plot-switch' + (high && high.ft >= alt ? ' hazard' : '')}
          aria-expanded={details}
          title={details ? 'Show graph' : 'Show profile details'}
          onClick={() => {
            inspect(!details)
            if (details)
              requestAnimationFrame(() =>
                root.current?.querySelector<SVGElement>('svg[role=slider]')?.focus({ preventScroll: true }),
              )
          }}
        >
          {details ? 'Graph' : 'Details'}
          {!details && high && high.ft >= alt ? ' !' : ''}
        </button>
        <span className="plot-total">
          {nmText(log.nm)} · {number(alt)} ft MSL
        </span>
        <label>
          <span>Each side</span>
          <select
            aria-label="Terrain and obstacle corridor each side"
            value={study.width}
            onChange={(e) => {
              study.selectWidth(+e.target.value)
              tab('Terrain')
              inspect(false)
            }}
          >
            {[0, 0.25, 0.5, 1, 2, 5].map((v) => (
              <option key={v} value={v}>
                {v ? '±' + v + ' NM' : 'Centerline'}
              </option>
            ))}
          </select>
        </label>
        <div className="grow" />
        <IconButton title="Fit route above profile" icon={Scan} click={() => m.fit(m.route.pts, false)} />
        <IconButton
          title={full ? 'Reduce profile' : 'Expand profile'}
          icon={full ? Shrink : Expand}
          click={() => {
            expand(!full)
            requestAnimationFrame(() => m.fit(m.route.pts, false))
          }}
        />
        <Close title="Close profile" click={() => m.toggleProfile(false)} />
      </div>
      <div className="plot-scroll">
        <div className="plot-body">
          <div className="plot-chart">
            <div className="probe-line">
              <button
                className="inline-link"
                disabled={!point}
                title="Center map on profile cursor"
                onClick={() => point && m.go(point, Math.max(9, m.view?.zoom || 0))}
              >
                <MapPin size={13} />
                {marker?.name || ''} {nmText(nm)}
              </button>
              <strong title={read}>
                L{leg + 1}
                <span> · {read}</span>
              </strong>
              <span className="probe-grid">
                Grid {cell?.peak && !cell.missing ? number(cell.peak.ft) + ' ft' : '—'}
              </span>
              {active && (
                <span>
                  {(active.hours * 60).toFixed(2)} min · {(active.fuel * u.vol).toFixed(3)} {u.volName}
                  {active.time != null
                    ? ' · ' + new Date(Math.round(active.time / 1000) * 1000).toISOString().slice(11, 19) + 'Z'
                    : ''}
                </span>
              )}
              {vertical != null && <span>Rate {number(Math.round(vertical))} ft</span>}
            </div>
            <ProfilePlot
              m={m}
              study={study}
              rows={rows}
              selected={selected}
              pick={band}
              obstacle={obstacle}
              chooseObstacle={choose}
            />
            <div
              className={
                'plot-summary' +
                (stale || (high && high.ft >= alt) || study.facts?.gaps.length ? ' warning' : '')
              }
            >
              <button
                onClick={() => {
                  if (high) jump(high)
                  else tab('Terrain')
                }}
              >
                {study.busy
                  ? 'Recalculating…'
                  : high
                    ? number(high.ft) +
                      ' ft peak · ' +
                      excess(high.ft, alt) +
                      (study.facts?.gaps.length ? ' · gaps' : '')
                    : 'No terrain data'}
              </button>
              <button onClick={() => tab('Obstacles')}>
                {study.obstacle?.data ? 'Limited obstacles' : 'Obstacles unchecked'} · Clearance unknown
              </button>
            </div>
          </div>
          <div className="plot-reports">
            <nav aria-label="Profile information">
              {tabs.map((t) => (
                <button key={t} aria-pressed={page === t} onClick={() => tab(t)}>
                  {t}
                  {t === 'Airspace' ? ' ' + rows.length : ''}
                </button>
              ))}
            </nav>
            <div ref={pane} className="plot-readings" tabIndex={0} aria-label={page + ' detail'}>
              {page === 'Terrain' && <ElevationReport m={m} study={study} jump={jump} />}
              {page === 'Airspace' && <BandReport m={m} rows={rows} selected={selected} pick={band} />}
              {page === 'Obstacles' && <ObstacleReport m={m} study={study} selected={obstacle} pick={choose} />}
              {page === 'Phases' && <PerformanceReport m={m} />}
              <button className="inline-link" onClick={() => m.open('status')}>
                Data status · {cycle.plateCycle}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
