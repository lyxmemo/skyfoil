import { type Chart, type Filters, defaultFilters, charts } from './core'
import { chartForScale, hasChart, type TileHealth } from './ChartTiles'
import { isOverview, sectional, sectionalInDate } from './SectionalOverview'

export type Health = { primary: TileHealth; fallback: TileHealth; native?: boolean }
export const clearHealth: Health = { primary: 'ok', fallback: 'ok' }
export const tacAirports =
  'KATL KBWI KDCA KIAD KBOS KCLT KORD KCVG KCLE KDFW KDEN KDTW KIAH KMCI KLAS KLAX KMEM KMIA KMSP KMSY KJFK KPHL KPHX KPIT KSTL KSLC KSAN KSFO KSEA KPDX KCOS KTPA KMCO'.split(
    ' ',
  )
const unavailable = (s: TileHealth) => s === 'outside' || s === 'error'
export function chartState(selected: Chart, zoom: number, health = clearHealth, now = Date.now()) {
  const source = chartForScale(selected, zoom)
  const wide = source !== selected || (!!charts[source].server && !hasChart(source, zoom))
  let shown: Chart = hasChart(source, zoom) || !charts[source].server ? source : 'aero'
  let reason = wide ? 'Wide view' : ''
  const regional = source === 'sectional' && !isOverview(source, zoom) && zoom <= 9.5
  const detailDown = unavailable(health.primary)
  const previewDown = unavailable(health.fallback)
  const native = !!health.native && (source === 'sectional' || source === 'terminal')
  const mixed = !native && regional && !detailDown && !previewDown && health.primary !== 'ok'
  if (charts[shown].server && detailDown) {
    if (shown === 'terminal') {
      shown = previewDown ? 'aero' : 'sectional'
      reason = health.primary === 'outside' ? 'Outside terminal coverage' : 'Terminal request failed'
      if (previewDown) reason += ' · Sectional unavailable'
      else if (health.fallback === 'partial') reason += ' · Partial Sectional'
    } else if (regional && !previewDown) {
      reason = native ? 'Local detail unavailable · showing overview' :
        health.fallback === 'partial'
          ? 'Online tiles missing · partial local preview'
          : health.fallback === 'loading'
            ? 'Loading local preview'
            : 'Online tiles missing · local preview'
    } else {
      reason = health.primary === 'outside' ? 'Outside coverage' : 'Chart request failed'
      if (regional) reason += ' · No local preview'
      shown = 'aero'
    }
  } else if (health.primary === 'partial')
    reason =
      shown === 'terminal'
        ? 'Partial terminal coverage'
        : mixed
          ? 'Partial online coverage · local overview underneath'
          : 'Partial coverage'
  const local = (native && (shown === 'terminal' || shown === 'sectional')) || isOverview(shown, zoom) || (shown === 'sectional' && regional && detailDown && !previewDown)
  const dated =
    (sectionalInDate(now) ? '' : 'Expired · ') + sectional.effective + ' to ' + sectional.next + ' 0901Z'
  const edition =
    shown === 'aerial'
      ? 'USGS + USDA · service refreshed Jun 2024 · source dates vary'
      : mixed
        ? 'Online · edition unknown / Local · ' + dated
        : local
          ? dated
          : charts[shown].server
            ? 'Online · edition unknown'
            : 'Base map'
  return { selected, shown, wide, reason, edition, local, mixed }
}
export function layerDefaults(k: Chart): Filters {
  const vfr = k === 'sectional' || k === 'terminal'
  return !charts[k].server
    ? { ...defaultFilters }
    : {
        ...defaultFilters,
        b: false,
        c: false,
        d: false,
        e: false,
        transition: false,
        sua: false,
        altitude: vfr,
        labels: vfr || k === 'aerial',
        nav: false,
        fixes: false,
        flags: vfr,
        lowways: false,
        highways: false,
      }
}
export function layersFor(k: Chart, stored: Partial<Record<Chart, Filters>> | undefined, last: Filters) {
  const base = { ...layerDefaults(k), ...stored?.[k] }
  return {
    ...base,
    wx: last.wx,
    composite: last.composite,
    lightning: last.lightning,
    satellite: last.satellite,
    tracks: last.tracks,
    temperature: last.temperature,
    spread: last.spread,
    radar: last.radar,
    wind: last.wind,
    tfr: last.tfr,
    sigmet: last.sigmet,
    airmet: last.airmet,
    pirep: last.pirep,
  }
}
export function validLayers(value: unknown) {
  return (
    typeof value === 'object' &&
    !!value &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0 &&
    Object.entries(value).every(([k, v]) => Object.hasOwn(defaultFilters, k) && typeof v === 'boolean')
  )
}
