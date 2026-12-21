import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { ChartTiles, chartLevel, chartUrl } from '../app/ChartTiles'
import { minimumZoom } from '../app/ChartMap'
import { sectional, selectSectional, sectionalInDate } from '../app/SectionalOverview'
import { worldX, worldY, viewAt } from '../app/basemap'
import editions from '../app/sectional.json'
import releases from '../app/cycles.json'
import { airportRank, Catalog, defaultFilters, cycle, type Airport } from '../app/core'
import { draw, hit, type Scene } from '../app/draw'
import { project, type Background } from '../app/basemap'
import { emptyWx } from '../app/weather'

const national = { lat: 38.0141, lon: -96.4533 }
const overview = viewAt(1402, 762, 4.75, national)

test('sectional mosaics switch at the publication boundary, independent of NASR', () => {
  assert.ok(editions.length > 0)
  for (const [index, edition] of editions.entries()) {
    const start = Date.parse(edition.effective + 'T09:01:00Z')
    const end = Date.parse(edition.next + 'T09:01:00Z')
    assert.equal(selectSectional(start), edition)
    assert.equal(selectSectional(end - 1), edition)
    assert.equal(end - start, 56 * 86400000)
    if (index > 0) {
      assert.equal(editions[index - 1].next, edition.effective)
      assert.equal(selectSectional(start - 1), editions[index - 1])
    }
  }
  assert.equal(sectionalInDate(Date.parse(sectional.effective + 'T09:00:59Z')), false)
  assert.equal(sectionalInDate(Date.parse(sectional.effective + 'T09:01:00Z')), true)
  assert.equal(sectionalInDate(Date.parse(sectional.next + 'T09:01:00Z')), false)
})

function imageSize(bytes: Buffer) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length)
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
  const header = bytes.toString('ascii', 12, 16)
  if (header === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
  assert.equal(header, 'VP8 ')
  return [bytes.readUInt16LE(26) & 16383, bytes.readUInt16LE(28) & 16383]
}

test('each 2x tile is present and every US airport has chart data at all five wide scales', () => {
  const catalogs = releases.map(
    (r) =>
      JSON.parse(
        gunzipSync(readFileSync('public/aero/' + r.plateCycle + '/airports.bin')).toString(),
      ) as Airport[],
  )
  for (const { effective, tiles } of editions) {
    const keys = new Set(tiles)
    const dir = 'public/sectional/' + effective + '/'
    const entries = readdirSync(dir)
      .filter((n) => n.endsWith('.webp'))
      .sort()
    assert.deepEqual(entries, tiles.map((k) => k + '.webp').sort())
    assert.equal(keys.size, tiles.length)
    for (const key of keys) {
      const [z, x, y] = key.split('-').map(Number)
      assert.ok(z >= 3 && z <= 7 && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z)
      if (z > 3) assert(keys.has([z - 1, x >> 1, y >> 1].join('-')), 'Missing parent of ' + key)
      assert.deepEqual(imageSize(readFileSync(dir + key + '.webp')), [512, 512])
    }
    for (const catalog of catalogs)
      for (const a of catalog) {
        const x = worldX(a.lon),
          y = worldY(a.lat)
        for (let z = 3; z <= 7; ++z) {
          const key = [z, Math.floor(x * 2 ** z), Math.floor(y * 2 ** z)].join('-')
          if (!keys.has(key)) assert.fail('Missing tile ' + key + ' at ' + a.id)
        }
      }
  }
})

test('minimum zoom leaves room for the lower 48 in portrait, landscape and ultrawide windows', () => {
  for (const [w, h] of [
    [320, 520],
    [390, 680],
    [690, 310],
    [826, 263],
    [1024, 590],
    [1440, 710],
    [2400, 375],
    [3200, 890],
  ]) {
    const z = minimumZoom(w, h)
    const scale = 256 * 2 ** z
    assert((worldX(-66.5) - worldX(-125.1)) * scale <= w - (w <= 720 ? 54 : 77))
    assert((worldY(24.05) - worldY(49.65)) * scale <= h - 93)
  }
})

test('returning to US 48 bypasses pending online tiles and requests only local US chart cells', async () => {
  const requests: MockImage[] = []
  class MockImage {
    src = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 512
    constructor() {
      requests.push(this)
    }
  }
  const cells: { url: string; coords: number[] }[] = []
  const ctx = {
    save() {},
    restore() {},
    getTransform: () => ({ a: 2 }),
    drawImage: (img: MockImage, ...coords: number[]) => cells.push({ url: img.src, coords }),
  } as unknown as CanvasRenderingContext2D
  const grid = new ChartTiles(() => {})
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Image')
  Object.defineProperty(globalThis, 'Image', { configurable: true, value: MockImage })
  try {
    grid.paint(ctx, viewAt(1100, 724, 10, { lat: 47.9, lon: -122.28 }), 'sectional')
    await new Promise((r) => setTimeout(r, 105))
    assert.equal(requests.length, 10)
    assert(requests.every((i) => i.src.startsWith('https:')))
    assert.equal(grid.paint(ctx, overview, 'sectional'), '')
    assert(grid.loading)
    assert(requests.length > 10)
    const local = requests.filter((i) => i.src.startsWith('/sectional/'))
    assert(local.length > 0)
    for (const req of requests) {
      if (req.src.startsWith('https:')) continue
      assert.match(req.src, /\/5-\d+-\d+\.webp$/)
      req.onload!()
    }
    assert.equal(grid.paint(ctx, overview, 'sectional'), '')
    assert.equal(grid.loading, false)
    const urls = new Set(cells.map((c) => c.url))
    assert.equal(urls.size, requests.length - 10)
    assert(urls.size <= 24)
    const z = chartLevel('sectional', overview, 2)
    const size = overview.scale / 2 ** z
    for (const { url, coords } of cells) {
      const [q, x, y] = url.split('/').at(-1)!.slice(0, -5).split('-').map(Number)
      assert.equal(q, z)
      assert.equal(url, chartUrl('sectional', z, x, y))
      const [left, top, width, height] = coords
      const snap = (n: number) => Math.round(n * 2) / 2
      assert.equal(left, snap(x * size - overview.x0))
      assert.equal(top, snap(y * size - overview.y0))
      assert.equal(left + width, snap((x + 1) * size - overview.x0))
      assert.equal(top + height, snap((y + 1) * size - overview.y0))
    }
    for (const req of requests.slice(0, 10)) req.onerror!()
    assert.equal(grid.paint(ctx, overview, 'sectional'), '')
    assert.equal(requests.length, urls.size + 10)
    assert.equal(
      grid.paint(ctx, viewAt(300, 250, 7, { lat: 34, lon: -144 }), 'sectional'),
      'Outside sectional coverage',
    )
    assert.equal(requests.length, urls.size + 10)
  } finally {
    grid.destroy()
    if (previous) Object.defineProperty(globalThis, 'Image', previous)
    else Reflect.deleteProperty(globalThis, 'Image')
  }
})

test('nationwide VFR labels and airport symbols both select their own facility', () => {
  const catalog = new Catalog()
  const raw = gunzipSync(readFileSync('public/aero/' + cycle.plateCycle + '/airports.bin'))
  catalog.airports = (JSON.parse(raw.toString()) as Airport[]).sort((a, b) => airportRank(b) - airportRank(a))
  for (const field of catalog.airports) catalog.indexed.set(field.id, field)
  const scene: Scene = {
    chart: 'sectional',
    layers: {
      ...defaultFilters,
      altitude: true,
      labels: true,
      b: false,
      c: false,
      d: false,
      e: false,
      sua: false,
    },
    catalog,
    revision: 1,
    route: [],
    focus: null,
    weather: emptyWx(),
    radar: 0,
    opac: 1,
    now: Date.now(),
    measure: [],
    gps: null,
    filterLevel: null,
    selectedZone: null,
  }
  const labeled = new Map<string, [number, number]>()
  const ctx = new Proxy(
    {
      fillText: (label: string, x: number, y: number) => labeled.set(label, [x, y]),
      measureText: (label: string) => ({ width: label.length * 7.8 }),
    },
    { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  const bg = { draw: () => [] } as unknown as Background
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { matchMedia: () => ({ matches: true }) },
    })
    const marks = draw(ctx, overview, scene, bg)
    const at = (x: number, y: number) => {
      const p = marks.find((mark) => hit(mark.box, x, y))?.info
      return p?.type === 'nav' ? p.p.id : undefined
    }
    assert.ok(labeled.size >= 25 && labeled.size <= 60)
    for (const hub of ['KSFO', 'KLAX', 'KSEA', 'KJFK', 'KDEN', 'KORD', 'KDFW', 'KMIA'])
      assert.ok(labeled.has(hub), hub)
    for (const [id, [x, y]] of labeled) {
      const p = project(overview, catalog.indexed.get(id)!)
      assert.equal(at(p.x, p.y), id)
      assert.equal(at(x, y), id)
    }
    for (const view of [overview, ...[7.5, 8.7].map((z) => viewAt(1360, 820, z, { lat: 37.6, lon: -122.1 }))]) {
      const counts = ['Sparse', 'Standard', 'Detailed'].map((d) => {
        labeled.clear()
        draw(ctx, view, { ...scene, density: d as Scene['density'] }, bg)
        return labeled.size
      })
      // At z8.7 Standard may already show every eligible public airport.
      assert.ok(counts[0] < counts[1] && counts[1] <= counts[2], view.zoom + ' · ' + counts.join('/'))
      if (view.zoom < 8) assert.ok(counts[1] < counts[2])
      for (const d of ['Sparse', 'Standard', 'Detailed'] as const) {
        const target = catalog.indexed.get('KHAF')!
        const visible = draw(
          ctx,
          view,
          { ...scene, focus: { id: target.id, kind: 'airport', point: target }, density: d },
          bg,
        )
        assert.ok(visible.some((h) => h.info.type === 'nav' && h.info.p.id === 'KHAF'))
      }
    }
    labeled.clear()
    const raw = draw(
      ctx,
      overview,
      { ...scene, layers: { ...scene.layers, labels: false, altitude: false } },
      bg,
    )
    assert.equal(labeled.size, 0)
    for (const hub of ['KSFO', 'KDEN', 'KJFK', 'KMIA']) {
      const p = project(overview, catalog.indexed.get(hub)!)
      const target = raw.find((mark) => hit(mark.box, p.x, p.y))?.info
      assert.equal(target?.type === 'nav' ? target.p.id : undefined, hub)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
