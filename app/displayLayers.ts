import { localFeed } from './hosting'
import { type Chart, type Filters, type OverlayKey } from './core'
export const densityOptions = ['Sparse', 'Standard', 'Detailed'] as const
export type Density = (typeof densityOptions)[number]
export const validDensity = (v: unknown) => v === undefined || densityOptions.includes(v as Density)
export const labelZoom = (z: number, d?: Density) => z + (d === 'Sparse' ? -0.85 : d === 'Detailed' ? 0.7 : 0)
export const spacing = (gap: number, d?: Density) =>
  d === 'Detailed' ? gap * 0.68 : d === 'Sparse' ? Math.max(16, gap * 1.42) : gap

export function keepAdvisories(old: Filters, next: Filters): Filters {
  return {
    ...next,
    tfr: old.tfr || next.tfr,
    sigmet: old.sigmet || next.sigmet,
    airmet: old.airmet || next.airmet,
    pirep: old.pirep || next.pirep,
  }
}
const titles: Record<OverlayKey, string> = {
  airports: 'Airports',
  private: 'Private',
  heli: 'Heliports',
  water: 'Seaplane bases',
  labels: 'IDs',
  b: 'Class B',
  c: 'Class C',
  d: 'Class D',
  e: 'Class E',
  transition: 'E transition',
  sua: 'Special use',
  altitude: 'Airspace limits',
  nav: 'Navaids',
  fixes: 'Fixes',
  flags: 'VFR checkpoints & waypoints',
  activities: 'Flight activity',
  obstacles: 'Obstacle snapshot',
  places: 'USGS places',
  lowways: 'Low airways',
  highways: 'High airways',
  wx: 'Flight category',
  wind: 'Wind',
  radar: 'Base radar',
  composite: 'Composite radar',
  satellite: 'Satellite',
  lightning: 'Lightning',
  tracks: 'Storm tracks',
  temperature: 'Temperature',
  spread: 'Spread',
  tfr: 'TFRs',
  sigmet: 'SIGMETs',
  airmet: 'G-AIRMETs',
  pirep: 'PIREPs',
  terrain: 'Terrain',
  city: 'Cities',
  roads: 'Roads',
  grid: 'Grid',
  fuel: 'Fuel quotes',
  points: 'User points',
}
export function describeLayers(l: Filters, chart: Chart, z: number, d?: Density) {
  const enabled = Object.keys(titles).filter((k) => !localFeed(k) && l[k as OverlayKey]) as OverlayKey[]
  const scaled: OverlayKey[] = [],
    names: OverlayKey[] = [],
    manual: OverlayKey[] = []
  const vfr = chart === 'sectional' || chart === 'terminal'
  const limit = labelZoom(z, d)
  for (const k of enabled) {
    if (
      (['private', 'heli', 'water'].includes(k) && !l.airports) ||
      (k === 'altitude' && !vfr && !(l.b || l.c || l.d || l.e || l.sua || l.transition))
    )
      manual.push(k)
    else if (
      (['private', 'heli'].includes(k) && limit < 9.1) ||
      (['b', 'c', 'sua'].includes(k) && z < 5.5) ||
      (k === 'd' && z < 6.1) ||
      (['e', 'transition'].includes(k) && z < 7.35) ||
      (k === 'altitude' && z < (vfr ? 7 : 8.1)) ||
      (k === 'nav' && z < 6.5) ||
      ((k === 'fixes' || k === 'flags') && z <= 7.7) ||
      (k === 'activities' && z < 8) ||
      ((k === 'obstacles' || k === 'places') && z < 9.5) ||
      (['lowways', 'highways'].includes(k) && z < 7.2) ||
      (k === 'city' && chart !== 'aero' && chart !== 'street')
    )
      scaled.push(k)
    else names.push(k)
  }
  const list = (keys: OverlayKey[]) => keys.map((k) => titles[k])
  return { enabled: list(names), scaled: list(scaled), inactive: list(manual) }
}
