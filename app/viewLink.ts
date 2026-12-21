import { charts, defaultFilters, validPos, type Camera, type Chart, type Filters } from './core'
import { filterMax } from './mapChecks'
const isPublic = (key: string) => key !== 'points' && key !== 'fuel' && Object.hasOwn(defaultFilters, key)
export type LinkView = { chart: Chart; layers: Filters; level: number | null; camera?: Camera }
const publicFields = (Object.keys(defaultFilters) as (keyof Filters)[]).filter(isPublic)
export function linkParams(s: LinkView) {
  const params = new URLSearchParams()
  params.set('view', '1')
  params.set('chart', s.chart)
  params.set('layers', publicFields.filter((k) => s.layers[k]).join(','))
  if (s.level != null) params.set('level', String(s.level))
  if (s.camera) {
    params.set('lat', s.camera.lat.toFixed(5))
    params.set('lon', s.camera.lon.toFixed(5))
    params.set('zoom', s.camera.zoom.toFixed(2))
  } else params.set('us', '1')
  return params
}
export function decodeView(params: URLSearchParams): LinkView | undefined {
  if (!params.has('view')) return
  const chart = params.get('chart') as Chart
  const fail = () => {
    throw Error('Invalid map link. Check chart, layers, location and altitude filter.')
  }
  if (params.get('view') !== '1' || !Object.hasOwn(charts, chart) || !params.has('layers')) fail()
  for (const key of params.keys())
    if (
      !['view', 'chart', 'layers', 'level', 'lat', 'lon', 'zoom', 'us'].includes(key) ||
      params.getAll(key).length !== 1
    )
      fail()
  const keys = (params.get('layers') || '').split(',').filter(Boolean)
  if (keys.some((k) => !isPublic(k))) fail()
  const layers = { ...defaultFilters, points: false, fuel: false }
  for (const key of publicFields) layers[key] = keys.includes(key)
  function read(key: string) {
    const v = params.get(key) || ''
    if (!/^-?\d+(?:\.\d+)?$/.test(v) || !Number.isFinite(+v)) fail()
    return +v
  }
  const level = params.has('level') ? read('level') : null
  if (level != null && (level < 0 || level > filterMax || !Number.isInteger(level))) fail()
  if (params.get('us') === '1') {
    if (['lat', 'lon', 'zoom'].some((k) => params.has(k))) fail()
    return { chart, layers, level }
  }
  const camera = { lat: read('lat'), lon: read('lon'), zoom: read('zoom') }
  if (!validPos(camera) || camera.zoom < 1 || camera.zoom > 16) fail()
  return { chart, layers, level, camera }
}
