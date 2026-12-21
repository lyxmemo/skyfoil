import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { type Background, viewAt } from '../app/basemap'
import { Catalog, defaultFilters, type Filters, unpack } from '../app/core'
import { describeLayers } from '../app/displayLayers'
import { chartActivities, regionUrl, type OverlayReference } from '../app/referenceLayers'
import { activityCodes, activities } from '../app/activities'
import { sheetAt } from '../app/atlas'
import { draw, type Scene, standaloneVfr } from '../app/draw'
import { request } from '../app/mapQuery'
import { emptyWx } from '../app/weather'
import { decodeView, linkParams } from '../app/viewLink'

const center = { lat: 46.898, lon: -119.619 }
const options = { ...defaultFilters, obstacles: true, places: true, activities: true }
test('Map reference toggles respect the viewport, independent scales and public view links', () => {
  assert.equal(regionUrl(viewAt(1000, 760, 11, center), defaultFilters), '')
  assert.equal(regionUrl(viewAt(1000, 760, 9.4, center), options), '')
  const v = viewAt(1100, 800, 10.25, center)
  const uri = regionUrl(v, options)
  const q = request(new URL(uri, 'https://test.invalid'))
  assert.deepEqual([...q.kinds], ['dof', 'names'])
  assert.ok(q.north >= v.north && q.east >= v.east && q.south <= v.south && q.west <= v.west)
  assert.equal(q.mode, 'view')
  const layers = decodeView(linkParams({ layers: options, level: null, chart: 'aero' }))!.layers
  assert.ok(layers.places && layers.activities && layers.obstacles)
  for (const title of ['USGS places', 'Obstacle snapshot', 'Flight activity']) {
    assert.ok(describeLayers(layers, 'aero', 6).scaled.includes(title))
    assert.ok(describeLayers(layers, 'aero', 11).enabled.includes(title))
  }
})

test('Each activity type can be inspected on the correct sectional or terminal chart', () => {
  const seen = new Set<string>()
  for (const item of activities()) {
    if (seen.has(item.activity)) continue
    const terminal = item.sheet.endsWith('_TAC')
    if (sheetAt(item, terminal)?.sheet.id !== item.sheet) continue
    assert.ok(chartActivities(viewAt(990, 660, 12, item), terminal ? 'terminal' : 'sectional').includes(item))
    seen.add(item.activity)
  }
  assert.deepEqual(seen, new Set(activityCodes))
})

function render(catalog: Catalog, layers: Filters, references: OverlayReference[], p = center) {
  const labels: string[] = []
  const ctx = new Proxy(
    { fillText: (s: string) => labels.push(s), measureText: (s: string) => ({ width: s.length * 7 }) },
    { get: (o, k) => Reflect.get(o, k) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  const bg = { draw: () => [] } as unknown as Background
  const scene: Scene = {
    catalog,
    layers,
    references: { rows: references },
    chart: 'aero',
    focus: null,
    revision: 1,
    route: [],
    measure: [],
    gps: null,
    weather: emptyWx(),
    radar: 0,
    opac: 1,
    now: Date.now(),
    filterLevel: null,
    selectedZone: null,
  }
  Object.defineProperty(globalThis, 'window', {
    value: { matchMedia: () => ({ matches: true }) },
    configurable: true,
  })
  try {
    return { hits: draw(ctx, viewAt(840, 540, 12.5, p), scene, bg), labels }
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
}
test('A VP fix without a flag appears in the VFR layer and a linked flag is never duplicated', async () => {
  const cat = new Catalog(async (k) => JSON.parse(unpack(readFileSync('public/aero/2612/' + k + '.bin'))))
  await cat.add('fixes')
  const points = standaloneVfr(cat.fixes)
  assert.ok(points.length >= 325 && points.length <= 326)
  assert.ok(points.every((p) => p.type === 'VFR' && !('visual' in p)))
  const point = points.find((p) => p.id === 'VPSLC')!
  assert.ok(point)
  const enabled = render(cat, { ...defaultFilters, fixes: false, flags: true }, [], point)
  assert.ok(enabled.labels.includes(point.id))
  assert.ok(enabled.hits.some((h) => h.info.p === point))
  const off = render(cat, { ...defaultFilters, fixes: false, flags: false }, [], point)
  assert.ok(!off.hits.some((h) => h.info.p === point))
})
test('Geographic labels and elevations select their own record and do not create navigation IDs', () => {
  const place: OverlayReference = {
    ...center,
    name: 'Sample place',
    id: 1,
    source: 'names',
    st: 'WA',
    county: 'Grant',
    kind: 'Lake',
    importance: 2,
  }
  const tower: OverlayReference = {
    ...center,
    lat: center.lat + 0.035,
    kind: 'Tower',
    source: 'dof',
    st: 'WA',
    city: 'Sample',
    msl: 1201,
    agl: 201,
    qty: 1,
    verified: 1,
    lighting: 'R',
    accuracy: '1A',
    marking: 'N',
    study: null,
    updated: '',
    oas: '00-000001',
  }
  const { labels, hits } = render(new Catalog(), { ...options, flags: false }, [place, tower])
  assert.ok(labels.includes('Sample place') && labels.includes('1,201'))
  for (const p of [place, tower]) {
    const matching = hits.filter((h) => h.info.p === p)
    assert.equal(matching.length, 2)
    assert.ok(matching.every((h) => h.info.type === 'reference'))
  }
})
