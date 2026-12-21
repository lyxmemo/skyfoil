import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshFrames, readImagery, pickedTime } from '../app/imagery'
import { reduceStorms, stormTracks, stormFiles, recentStormFrames } from '../app/stormHistory'
import { temperature, spread, stationReading, quantity } from '../app/units'
import { radarUrl } from '../app/basemap'
const now = Date.parse('2026-12-20T07:10Z'),
  m = 60_000
const layer = (key: string, back: number) =>
  '<Layer queryable="1"><Name>' +
  key +
  '</Name><Dimension name="time" units="ISO8601">' +
  [back + 60, back + 45, back + 30, back + 15, back].map((n) => new Date(now - n * m).toISOString()).join(',') +
  '</Dimension></Layer>'
test('WX11/WX12: choose only the named WMS layer, UTC samples and correct product', () => {
  const xml =
    layer('global_longwave_imagery_mosaic', 60) +
    layer('goes_longwave_imagery', 7) +
    layer('ldn_lightning_strike_density', 25)
  const sat = readImagery(xml, 'satellite'),
    light = readImagery(xml, 'lightning')
  assert.equal(sat.at(-1), now - 7 * m)
  assert.equal(light.at(-1), now - 25 * m)
  assert.equal(pickedTime(sat, light.at(-1)), sat.at(-1))
  assert.equal(pickedTime(light, light[1]), light[1])
  assert.throws(() => readImagery(xml, 'radar'))
  assert.deepEqual(freshFrames(sat, now + 28 * m, 'satellite'), [])
  assert.deepEqual(freshFrames(light, now + 24 * m, 'lightning'), light)
  assert.deepEqual(freshFrames(light, now + 25 * m, 'lightning'), [])
  assert.deepEqual(freshFrames([now, now + m], now, 'composite'), [now])
  for (const [key, layer] of [
    ['satellite', 'goes_longwave_imagery'],
    ['lightning', 'ldn_lightning_strike_density'],
    ['composite', 'conus_cref_qcd'],
    ['radar', 'conus_bref_qcd'],
  ] as const) {
    const u = new URL(radarUrl(6, 11, 19, now, key))
    assert.ok(u.hostname.endsWith('noaa.gov'))
    assert.equal(u.searchParams.get('LAYERS'), layer)
    assert.equal(u.searchParams.get('TIME'), new Date(now).toISOString())
  }
})
const obj = (id: string) => ({
  properties: { ID: id },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-119, 45],
        [-118, 45],
        [-118, 46],
        [-119, 46],
        [-119, 45],
      ],
    ],
  },
})
const frame = (min: string, ids: string[]) =>
  reduceStorms(
    JSON.stringify({
      product: 'ProbSevere 3.0',
      validTime: '20261220_07' + min + '00 UTC',
      productionTime: '20261220_07' + min + '12 UTC',
      type: 'FeatureCollection',
      features: ids.map(obj),
    }),
  )
test('WX11: ProbSevere history joins consecutive centers only and expires missing or ambiguous objects', () => {
  const a = frame('00', ['11', '22', '22']),
    b = frame('02', ['11', '22']),
    c = frame('04', ['22']),
    d = frame('06', ['11', '22'])
  assert.deepEqual(a.centers, [{ id: '11', lat: 45.5, lon: -118.5 }])
  assert.equal(a.skipped, 2)
  assert.deepEqual(
    stormTracks([a, b, c, d]).map((t) => t.points.length),
    [1, 3],
  )
  assert.deepEqual(
    stormTracks([a, b, d]).map((t) => t.points.length),
    [1, 1],
  )
  assert.deepEqual(recentStormFrames([a, b, c, d], now + 11 * m), [])
  assert.deepEqual(recentStormFrames([a, d], now - 7 * m), [a])
  assert.deepEqual(
    stormFiles(
      '<a href="MRMS_PROBSEVERE_20261220_070436.json"></a><a href="MRMS_PROBSEVERE_20261220_071236.json"></a>',
      now,
    ),
    ['20261220_070436'],
  )
  assert.throws(() => reduceStorms('{}'))
})
test('WX12 / UI13: temperature and spread conversions share the same unmodified Celsius inputs', () => {
  const w = { temp: 10, dew: 5 }
  assert.equal(temperature(spread(w.temp, w.dew), true, true), '9°F')
  assert.equal(stationReading(w, { temperature: true, spread: true }, true), 'T 50°F  Δ 9°F')
  assert.equal(stationReading(w, { temperature: true, spread: true }, false), 'T 10°C  Δ 5°C')
  assert.equal(stationReading({ ...w, dew: null }, { temperature: false, spread: true }, true), 'Δ —')
  assert.equal(temperature(spread(10, 10), true, true), '0°F')
  assert.deepEqual(w, { temp: 10, dew: 5 })
  assert.deepEqual(
    [0, 1, 2].map((n) => quantity(n, 'frame')),
    ['0 frames', '1 frame', '2 frames'],
  )
})

import { draw, hit, type Scene } from '../app/draw'
import { viewAt, type Background } from '../app/basemap'
import { emptyWx, type Metar } from '../app/weather'
import { Catalog, defaultFilters, type Airport } from '../app/core'
test('WX12: temperature and spread labels clear their own airport symbol and open its weather', () => {
  const a = {
    id: 'KXYZ',
    lid: 'XYZ',
    pub: true,
    tw: true,
    kind: 'A',
    lat: 36,
    lon: -98,
    rwy: 9000,
    dirs: [],
  } as unknown as Airport
  const catalog = new Catalog()
  catalog.airports = [a]
  catalog.indexed.set(a.id, a)
  const w = emptyWx()
  w.metar[a.id] = { ...a, cat: 'VFR', ms: now, temp: 10, dew: 5, dir: 0, speed: 0 } as unknown as Metar
  const scene: Scene = {
    chart: 'sectional',
    layers: { ...defaultFilters, temperature: true, spread: true, wx: true },
    catalog,
    revision: 1,
    route: [],
    focus: null,
    weather: w,
    radar: 0,
    opac: 1,
    now,
    measure: [],
    gps: null,
    filterLevel: null,
    selectedZone: null,
  }
  const labels = new Map<string, [number, number]>()
  const ctx = new Proxy(
    {
      measureText: (s: string) => ({ width: s.length * 8 }),
      fillText: (s: string, x: number, y: number) => labels.set(s, [x, y]),
    },
    { get: (o, k) => Reflect.get(o, k) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { matchMedia: () => ({ matches: true }) },
  })
  try {
    for (const zoom of [4, 7, 10]) {
      labels.clear()
      const marks = draw(ctx, viewAt(940, 640, zoom, a), scene, { draw: () => [] } as unknown as Background)
      const xy = labels.get('T 10°C  Δ 5°C')
      assert.ok(xy)
      assert.ok(
        marks.some(
          (h) => hit(h.box, ...xy) && h.info.type === 'nav' && h.info.p === a && h.info.tab === 'Weather',
        ),
      )
    }
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})
