import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Catalog, cycle, defaultFilters, toWay, type Airport } from '../app/core'
import { inverse, viewAt, worldX, worldY, type Background } from '../app/basemap'
import { ChartTiles, chartLevel, hasChart, chartUrl, chartForScale } from '../app/ChartTiles'
import { lensTiles, lensLayout } from '../app/ChartReader'
import { draw, type Scene } from '../app/draw'
import { emptyWx } from '../app/weather'

const here = { lat: 47.9079, lon: -122.2822 }
const camera = (zoom: number, w = 1048, h = 733) => viewAt(w, h, zoom, here)

test('sectional maps sample enough pixels to read a wide view, within source coverage', () => {
  assert.equal(chartLevel('sectional', camera(8), 2), 10)
  assert.equal(chartLevel('sectional', camera(9), 2), 10)
  assert.equal(chartLevel('sectional', camera(9), 1), 10)
  assert.equal(chartLevel('sectional', camera(9.25), 2), 11)
  assert.equal(chartLevel('sectional', camera(9.75), 2), 11)
  assert.equal(chartLevel('sectional', camera(9, 390, 706), 3), 11)
  assert.equal(chartLevel('sectional', camera(11), 2), 12)
  assert.equal(chartLevel('sectional', camera(14), 2), 12)
  assert.equal(chartLevel('high', camera(10), 2), 9)
  assert.equal(hasChart('sectional', 7), true)
  assert.equal(hasChart('sectional', 6.75), true)
  for (const zoom of [2, 2.25, 3, 4.75, 5.25, 6.5, 7]) {
    assert.equal(hasChart('sectional', zoom), true)
    assert.equal(chartLevel('sectional', camera(zoom), 2), Math.max(3, Math.ceil(zoom)))
    assert.equal(chartForScale('terminal', zoom), 'sectional')
  }
  assert.equal(chartForScale('terminal', 9.25), 'sectional')
  assert.equal(chartForScale('terminal', 9.5), 'terminal')
  assert.equal(chartForScale('aero', 4), 'aero')
  assert.equal(chartForScale('high', 4), 'high')
  assert.equal(chartLevel('sectional', camera(3.75), 3), 5)
  assert.match(chartUrl('sectional', 4, 3, 6), /^\/sectional\/[0-9-]+\/4-3-6\.webp$/)
  assert.equal(hasChart('aero', 11), false)
  assert.equal(hasChart('terminal', 8), false)
  assert.match(chartUrl('sectional', 10, 163, 396), /VFR_Sectional\/MapServer\/tile\/10\/396\/163$/)
})

test('panning a fixed display never switches detail levels at a tile boundary', () => {
  for (const [w, h] of [
    [390, 738],
    [691, 590],
    [1320, 802],
    [1600, 1060],
    [3200, 1800],
  ]) {
    for (const zoom of [2.25, 3, 4, 4.75, 5.5, 6.75, 7, 7.25, 8, 8.5, 9, 9.25, 9.75, 10.5, 12.75]) {
      const v = camera(zoom, w, h)
      const level = chartLevel('sectional', v, 2)
      assert.ok(zoom <= 7 ? level >= 3 && level <= 7 : level >= 8 && level <= 12)
      for (const movement of [-255, -12, 1, 35, 120, 203]) {
        assert.equal(chartLevel('sectional', { ...v, x0: v.x0 + movement, y0: v.y0 - movement }, 2), level)
      }
    }
  }
})

test('lens requests the native chart even from a nationwide overview and centers on the point', () => {
  for (const zoom of [4, 7, 8, 9, 9.25, 11, 12, 14]) {
    const view = camera(zoom),
      w = 330,
      h = 214
    const { tiles, z, scale } = lensTiles(view, 'sectional', here, w, h)
    assert.equal(z, 12)
    assert.ok(scale >= 2)
    const x = worldX(here.lon) * 2 ** z,
      y = worldY(here.lat) * 2 ** z
    const target = tiles.find((t) => t.url === chartUrl('sectional', 12, Math.floor(x), Math.floor(y)))!
    assert.ok(target)
    assert.ok(Math.abs(target.left + (x % 1) * target.width - w / 2) <= 1)
    assert.ok(Math.abs(target.top + (y % 1) * target.height - h / 2) <= 1)
    assert.ok(tiles.length > 0 && tiles.length <= 12)
    const xEdges = [...new Set(tiles.map((t) => t.left))].sort((a, b) => a - b)
    for (let i = 1; i < xEdges.length; i++) {
      const prior = tiles.find((t) => t.left === xEdges[i - 1])!
      assert.equal(xEdges[i], prior.left + prior.width)
    }
    assert.ok(xEdges[0] <= 0 && Math.max(...tiles.map((t) => t.left + t.width)) >= w)
    assert.ok(Math.min(...tiles.map((t) => t.top)) <= 0 && Math.max(...tiles.map((t) => t.top + t.height)) >= h)
  }
})

test('lens keeps a clear target and visible controls on phones, tablets and desktops', () => {
  for (const [w, h, small] of [
    [320, 470, 1],
    [390, 691, 1],
    [691, 575, 1],
    [680, 264, 1],
    [358, 620, 0],
    [1048, 740, 0],
    [1410, 342, 0],
  ]) {
    for (const i of [0.12, 0.5, 0.88])
      for (const j of [0.12, 0.34, 0.5, 0.69, 0.88]) {
        const point = { x: i * w, y: j * h }
        const { left, top, width, height } = lensLayout(camera(9, w, h), point, !!small)
        assert.ok(left >= 0 && top >= 42 && width > 0 && height > 0)
        assert.ok(left + width + 4 <= w - (small ? 54 : 9))
        assert.ok(top + height + 63 <= h - 46)
        assert.ok(
          point.x < left || point.x > left + width + 4 || point.y < top || point.y > top + height + 63,
          JSON.stringify({ point, w, h, left, top, width, height }),
        )
      }
  }
})

test('tile queue is bounded, center first, aligned to device pixels and reused on redraw', async () => {
  const active: Fake[] = []
  class Fake {
    src = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor() {
      active.push(this)
    }
  }
  const renderer = new ChartTiles(() => {})
  const drawn: number[][] = []
  const ratio = 2
  const ctx = {
    getTransform: () => ({ a: ratio }),
    save: () => {},
    restore: () => {},
    drawImage: (_i: unknown, ...v: number[]) => drawn.push(v),
  } as unknown as CanvasRenderingContext2D
  Object.defineProperty(globalThis, 'Image', { configurable: true, value: Fake })
  try {
    const v = camera(9)
    renderer.paint(ctx, v, 'sectional')
    assert.ok(renderer.loading)
    await new Promise((resolve) => setTimeout(resolve, 105))
    const remote = () => active.filter((t) => t.src.startsWith('https://'))
    assert.equal(remote().length, 10)
    assert.ok(active.some((t) => t.src.startsWith('/sectional/')))
    assert.equal(
      remote()[0].src,
      chartUrl('sectional', 10, Math.floor(worldX(here.lon) * 1024), Math.floor(worldY(here.lat) * 1024)),
    )
    // Completion of one tile releases a slot for the next queued image.
    for (const img of active) img.onload!()
    const count = active.length
    assert.ok(count > 10)
    assert.equal(new Set(active.map((i) => i.src)).size, count)
    assert.equal(renderer.paint(ctx, v, 'sectional'), '')
    assert.equal(renderer.loading, false)
    assert.equal(active.length, count)
    assert.equal(drawn.length, count)
    for (const [x, y, w, h] of drawn.slice(-remote().length)) {
      assert.ok(Number.isInteger(x * ratio) && Number.isInteger(y * ratio))
      assert.equal(w * ratio, 256)
      assert.equal(h * ratio, 256)
    }
    const remoteCount = remote().length
    renderer.paint(ctx, camera(8), 'sectional')
    renderer.cancel()
    assert.equal(renderer.loading, false)
    await new Promise((resolve) => setTimeout(resolve, 95))
    assert.equal(remote().length, remoteCount)
  } finally {
    renderer.destroy()
    Reflect.deleteProperty(globalThis, 'Image')
  }
})

test('selected route airport keeps exactly one identifier and printed fields stay tappable with labels off', () => {
  const fields = JSON.parse(
    gunzipSync(readFileSync('public/aero/' + cycle.plateCycle + '/airports.bin')).toString(),
  ) as Airport[]
  const airport = fields.find((p) => p.id === 'KPAE')!
  const catalog = new Catalog()
  catalog.airports = [airport]
  catalog.indexed.set(airport.id, airport)
  const scene: Scene = {
    catalog,
    revision: 1,
    layers: { ...defaultFilters, labels: true },
    chart: 'sectional',
    filterLevel: null,
    focus: { kind: 'airport', id: airport.id, point: airport },
    route: [toWay(airport)],
    measure: [],
    gps: null,
    weather: emptyWx(),
    radar: 0,
    opac: 1,
    now: Date.now(),
    selectedZone: null,
  }
  const bg = { draw: () => [] } as unknown as Background
  const labels: string[] = []
  const ctx = new Proxy(
    { fillText: (t: string) => labels.push(t), measureText: (t: string) => ({ width: t.length * 8 }) },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { matchMedia: () => ({ matches: true }) },
  })
  try {
    draw(ctx, camera(9), scene, bg)
    assert.deepEqual(labels, ['KPAE'])
    labels.length = 0
    const marks = draw(
      ctx,
      camera(9),
      { ...scene, layers: { ...scene.layers, labels: false, altitude: false }, focus: null, route: [] },
      bg,
    )
    assert.equal(labels.length, 0)
    assert.ok(marks.some((t) => t.info.type === 'nav' && t.info.p.id === 'KPAE'))
    draw(ctx, camera(9), { ...scene, focus: null, route: [] }, bg)
    assert.deepEqual(labels, ['KPAE'])
    labels.length = 0
    draw(ctx, camera(11), { ...scene, focus: null, route: [] }, bg)
    assert.equal(labels.length, 0)
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

test('the 2x chart lens matches native tiles and clears a selected airport label on a docked map', () => {
  const v = camera(9, 671, 762)
  const { scale, tiles } = lensTiles(v, 'sectional', here, 336, 212)
  assert.equal(scale, 4)
  assert.ok(tiles.every((t) => t.width * 2 === 256 && t.height * 2 === 256))
  const x = v.width / 2,
    y = v.height / 2
  const inset = lensLayout(v, { x, y }, false)
  assert.ok(
    inset.left > x + 33 ||
      inset.left + inset.width + 4 < x - 33 ||
      inset.top + inset.height + 63 < y - 53 ||
      inset.top > y + 53,
  )
})

test('MP06: aerial imagery uses the USGS tile origin with a source ceiling of 16', () => {
  assert.equal(hasChart('aerial', 3), true)
  assert.equal(chartLevel('aerial', camera(16), 2), 16)
  assert.equal(chartForScale('aerial', 5), 'aerial')
  assert.equal(
    chartUrl('aerial', 16, 10490, 25366),
    'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/16/25366/10490',
  )
})

test('MP05: nearby route labels avoid every later marker at national scale with chart labels disabled', () => {
  const v = camera(4.25)
  const pixels = [
    { x: 534, y: 417 },
    { x: 510, y: 385 },
    { x: 474, y: 384 },
  ]
  const pts = pixels.map((pixel, i) => ({
    ...inverse(v, pixel),
    id: ['KSAV', 'AA', 'KATL'][i],
    name: 'Example',
    kind: 'point' as const,
  }))
  const scene: Scene = {
    catalog: new Catalog(),
    revision: 1,
    layers: { ...defaultFilters, labels: false },
    chart: 'sectional',
    filterLevel: null,
    focus: null,
    route: [...pts, pts[0]],
    measure: [],
    gps: null,
    weather: emptyWx(),
    radar: 0,
    opac: 1,
    now: Date.now(),
    selectedZone: null,
  }
  const bg = { draw: () => [] } as unknown as Background
  const ctx = new Proxy(
    { measureText: (t: string) => ({ width: t.length * 8 }) },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { matchMedia: () => ({ matches: true }) },
  })
  try {
    const labels = draw(ctx, v, scene, bg).filter(
      (h) => h.info.type === 'point' && Math.abs(h.box.bottom - h.box.top - 21) < 0.01,
    )
    assert.deepEqual(labels.map((v) => v.hint).sort(), ['AA', 'KATL', 'KSAV'])
    for (const label of labels)
      for (const { x, y } of pixels)
        assert.ok(
          label.box.right <= x - 16 ||
            label.box.left >= x + 16 ||
            label.box.bottom <= y - 16 ||
            label.box.top >= y + 16,
        )
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})
