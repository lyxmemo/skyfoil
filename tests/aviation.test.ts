import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import {
  Catalog,
  type Airport,
  type Zone,
  type Details,
  type Plate,
  bearing,
  distance,
  geodesic,
  toWay,
  contains,
  cycle,
  deg,
  fmtFreq,
  freqUse,
  selectCycle,
  gpxtxt,
  routeLength,
  states,
  validPos,
  defaultFilters,
  rings,
} from '../app/core'
import { zoneVisible } from '../app/draw'
import { viewAt, project, inverse, radarUrl } from '../app/basemap'
import {
  geometry,
  parseMetars,
  parseTafs,
  parsePireps,
  parseTfr,
  parseRadar,
  parseSigmet,
  stale,
  nearestObs,
  emptyWx,
  wind,
  windParts,
  ceil,
  csv,
} from '../app/weather'
import { sampleRoute, profileTiles, terrariumHeight } from '../app/profile'
import { GET } from '../app/api/briefing/route'
import cycles from '../app/cycles.json'

const dir = join(process.cwd(), 'public', 'aero')
const load = <T>(key: string, id = cycle.plateCycle): T =>
  JSON.parse(gunzipSync(readFileSync(join(dir, id, key + '.bin'))).toString('utf8'))
const fields = load<Airport[]>('airports')
const field = (id: string) => fields.find((p) => p.id === id)!
const check = (a: number, b: number, e = 0.000001) =>
  assert.ok(Math.abs(a - b) <= e, String(a) + ' should be near ' + String(b))
const sfo = field('KSFO'),
  jfk = field('KJFK')

for (const meta of cycles) {
  const bundle = <T>(key: string) => load<T>(key, meta.plateCycle)
  test('FAA ' + meta.plateCycle + ' covers every contiguous state, DC, and every airport detail block', () => {
    const rows = bundle<Airport[]>('airports')
    assert.equal(rows.length, meta.facilities)
    assert.equal(rows.filter((a) => a.kind === 'A').length, meta.airports)
    assert.equal(rows.filter((a) => a.pub && a.kind === 'A').length, meta.public)
    assert.equal(new Set(rows.map((a) => a.id)).size, rows.length)
    assert.equal(new Set(rows.map((a) => a.lid)).size, rows.length)
    assert.ok(rows.length > 17000 && rows.every(validPos))
    assert.equal(Object.keys(states).length, 49)
    assert.deepEqual(new Set(rows.map((a) => a.st)), new Set(Object.keys(states)))
    const plateIndex = bundle<Record<string, Plate[]>>('plates')
    let runways = 0,
      frequencies = 0,
      plates = 0
    for (const st of Object.keys(states)) {
      const details = bundle<Record<string, Details>>(st)
      const local = rows.filter((p) => p.st === st)
      assert.equal(Object.keys(details).length, local.length, st)
      for (const a of local) {
        const d = details[a.id]
        assert.ok(d, a.id)
        assert.equal(a.rwy, Math.max(0, ...d.r.map((r) => r.length)), a.id)
        runways += d.r.length
        plates += d.plates.length
        frequencies += d.f.length
        if (d.plates.length) assert.deepEqual(d.plates, plateIndex[a.id])
      }
    }
    assert.deepEqual(
      { runways, plates, frequencies },
      { runways: meta.runways, plates: meta.plates, frequencies: meta.frequencies },
    )
    const ca = bundle<Record<string, Details>>('CA')
    assert.equal(ca.KSFO.r.length, 4)
    assert.ok(ca.KSFO.r.some((r) => r.id.includes('28L') && r.ends.length === 2))
    assert.ok(ca.KSFO.f.some((v) => freqUse(v[0]) === 'Tower' && fmtFreq(v[1]) === '120.500'))
    assert.ok(ca.KSFO.plates.some(([k, n]) => k === 'IAP' && n.includes('28L')))
    assert.ok(plateIndex.KJFK.some(([k]) => k === 'APD'))
    assert.ok(plateIndex.KDFW.some(([k]) => k === 'STR'))
  })
  test('FAA ' + meta.plateCycle + ' has coherent airspace geometry, including shelves at KSFO and KJFK', () => {
    for (const key of ['controlled', 'transitions', 'sua'] as const) {
      const zones = bundle<Zone[]>(key)
      assert.equal(zones.length, meta.airspace[key])
      assert.ok(zones.every((z) => z.lo && z.hi && z.b.length === 4 && z.rings.length))
      for (const z of zones) {
        for (const path of rings(z)) {
          assert.ok(path.length >= 6 && path.length % 2 === 0 && path.every(Number.isFinite), z.n)
          assert.ok(path[0] >= z.b[0] - 0.0001 && path[0] <= z.b[2] + 0.0001, z.n)
        }
      }
      if (key === 'controlled') {
        assert.ok(zones.some((z) => z.lo === 'SFC' && z.hi === '10000 MSL' && z.k === 'B' && contains(z, sfo)))
        assert.ok(zones.some((z) => z.k === 'B' && z.lo === 'SFC' && contains(z, jfk)))
      }
    }
  })
}
test('cycle switches only at 09:01 UTC and never advances to unpublished data', () => {
  for (const [i, item] of cycles.entries()) {
    const at = Date.parse(item.effective + 'T09:01:00Z')
    assert.equal(selectCycle(at).plateCycle, item.plateCycle)
    if (i) {
      assert.equal(cycles[i - 1].next, item.effective)
      assert.equal(selectCycle(at - 1).plateCycle, cycles[i - 1].plateCycle)
    }
  }
  assert.equal(selectCycle(Date.UTC(2099, 1)).plateCycle, cycles.at(-1)!.plateCycle)
})
test('catalog uses airport IDs ahead of local navaids and only resolves plausible airway segments', async () => {
  const before = globalThis.fetch
  const cat = new Catalog()
  globalThis.fetch = async (input) => {
    const file = String(input).split('?')[0]
    assert.ok(/^\/aero\/[0-9]{4}\/[a-z]+\.bin$/.test(file))
    return new Response(new Uint8Array(readFileSync(join('public', file))))
  }
  try {
    await cat.base()
    await cat.add('airways')
    assert.equal(cat.find('sfo')[0].id, 'KSFO')
    assert.equal(cat.find('jfk')[0].id, 'KJFK')
    assert.equal(cat.find('  san   francisco ')[0].id, 'KSFO')
    assert.ok(cat.find('SFO').some((a) => 'freq' in a))
    assert.ok(cat.ways.length > 8000 && cat.ways.some((w) => /^V\d/.test(w.id)))
    assert.equal(cat.navs.length, cycle.navs)
    assert.equal(cat.fixes.length, cycle.fixes)
    assert.ok(cat.find('MENLO').some((p) => p.id === 'MENLO'))
  } finally {
    globalThis.fetch = before
  }
})
test('airspace holes, altitude exclusions and AGL uncertainty', () => {
  const zone = geometry(
    [
      [0, 0, 10, 0, 10, 10, 0, 10],
      [2, 2, 8, 2, 8, 8, 2, 8],
    ],
    { k: 'D', type: 'class', lo: 'SFC', hi: '2500 MSL', hx: true },
  )
  assert.ok(contains(zone, { lon: 1, lat: 1 }))
  assert.ok(!contains(zone, { lon: 5, lat: 5 }))
  assert.ok(!contains(zone, { lon: 55, lat: 1 }))
  assert.ok(zoneVisible(zone, defaultFilters, 2499))
  assert.ok(!zoneVisible(zone, defaultFilters, 2500))
  assert.ok(!zoneVisible(zone, { ...defaultFilters, d: false }, null))
  assert.ok(zoneVisible({ ...zone, lo: '700 AGL' }, defaultFilters, 500))
  assert.ok(!zoneVisible({ ...zone, lo: '1000 MSL', lx: true }, defaultFilters, 1000))
})
test('geodesic courses, route distances and Mercator projection round trip', () => {
  check(distance(sfo, jfk), 2242, 6)
  check(distance(jfk, sfo), distance(sfo, jfk))
  check(bearing(sfo, jfk), 69.8, 1)
  check(bearing({ lat: 0, lon: 1 }, { lat: 0, lon: 4 }), 90)
  assert.equal(deg(359.8), '000°')
  const mid = geodesic(sfo, jfk, 0.5)
  check(distance(mid, sfo), distance(mid, jfk))
  for (const zoom of [3.5, 9.75, 14]) {
    const view = viewAt(1248, 826, zoom, sfo)
    for (const f of [sfo, jfk, field('KORD')]) {
      const p = inverse(view, project(view, f))
      check(p.lat, f.lat)
      check(p.lon, f.lon)
    }
  }
  const pts = ['KPAO', 'KHAF', 'KMRY'].map(field)
  check(routeLength(pts), 82.6, 0.1)
  const s = sampleRoute(pts)
  assert.equal(s.points.length, 257)
  check(distance(s.points[0], pts[0]), 0)
  check(distance(s.points.at(-1)!, pts.at(-1)!), 0)
  check(distance(s.points[0], s.points[1]), s.len / 256)
})
test('GPX preserves waypoint order, decimal coordinates and escaped text', () => {
  const str = gpxtxt({
    pts: [{ ...toWay(sfo), name: 'A & B < C' }, toWay(jfk)],
    speed: 120,
    burn: 9,
    alt: 7500,
  })
  assert.match(str, /A &amp; B &lt; C/)
  assert.ok(str.indexOf('<name>KSFO<') < str.indexOf('<name>KJFK<'))
  assert.ok(str.includes('lat="' + sfo.lat + '" lon="' + sfo.lon + '"'))
  assert.equal(str.match(/<rtept /g)?.length, 2)
})
test('terrain profile uses valid 512-pixel Terrarium values and bounded tile requests', () => {
  check(terrariumHeight(128, 0, 0), 0)
  check(terrariumHeight(129, 10, 128), 266.5)
  for (const pts of [
    [sfo, jfk],
    [sfo, field('KPAO')],
    [jfk, field('KORD'), field('KLAX')],
  ]) {
    const profile = sampleRoute(pts)
    const { tiles } = profileTiles(profile.points)
    assert.ok(tiles.length > 0 && tiles.length <= 11)
    const samples = tiles.flatMap((t) => t.samples)
    assert.equal(samples.length, 257)
    assert.ok(samples.every((s) => s.u >= 0 && s.u < 1 && s.v >= 0 && s.v < 1))
  }
})
test('METAR, time limits, wind components, and nearby observation handling', () => {
  assert.deepEqual(csv('"Sunny, no ""risk""",10,,'), ['Sunny, no "risk"', '10', '', ''])
  const now = Date.now(),
    date = new Date(now).toISOString()
  const fields =
    'raw_text,station_id,observation_time,latitude,longitude,flight_category,wind_dir_degrees,wind_speed_kt,wind_gust_kt,sky_cover,cloud_base_ft_agl,sky_cover,cloud_base_ft_agl'
  const row = 'KSFO TEST,KSFO,' + date + ',37.62,-122.37,MVFR,180,12,25,SCT,900,BKN,2000'
  const reports = parseMetars([fields, row, row.replace(date, '2000-01-01T00:00:00Z')].join('\n'))
  const m = reports.KSFO
  assert.equal(m.ms, now)
  assert.equal(ceil(m), '2,000 ft')
  assert.equal(wind(m), '180° 12G25 kt')
  assert.equal(windParts(m, 90)?.cross, 12)
  assert.equal(windParts(m, 180)?.head, 12)
  assert.equal(windParts({ ...m, dir: null }, 123), null)
  assert.ok(stale(m, now + 91 * 60000))
  assert.ok(stale(m, now - 11 * 60000))
  assert.equal(nearestObs(jfk, { ...emptyWx(), metar: reports }, now), undefined)
  assert.equal(nearestObs(sfo, { ...emptyWx(), metar: reports }, now)?.a.id, 'KSFO')
  assert.throws(() => parseMetars('<html>upstream error</html>'))
})
test('TAF text, PIREPs and radar frames retain source timestamps', () => {
  const ta = parseTafs(
    '<TAF><station_id>KJFK</station_id><latitude>40.6</latitude><longitude>-73.7</longitude><issue_time>2026-12-20T00:00:00Z</issue_time><raw_text><![CDATA[TEST TAF]]></raw_text><forecast></forecast></TAF>',
  )
  assert.equal(ta.KJFK.raw, 'TEST TAF')
  const pi = parsePireps(
    'report_type,observation_time,latitude,longitude,turbulence_intensity,raw_text\nUrgent PIREP,2026-12-20T00:00:00Z,40,-85,SEV,TEST',
  )
  assert.equal(pi[0].urgent, true)
  assert.equal(pi[0].kind, 'Turbulence')
  const times = Array.from({ length: 37 }, (_, i) => new Date(Date.UTC(2026, 11, 20, 0, i * 2)).toISOString())
  const result = parseRadar('<Dimension name="time">' + times.join(',') + '</Dimension>')
  assert.equal(result.length, 7)
  assert.equal(result.at(-1)! - result[0], 3600 * 1000)
  const url = new URL(radarUrl(7, 20, 49, result.at(-1)!))
  assert.equal(url.searchParams.get('TIME'), times.at(-1))
  assert.equal(url.searchParams.get('SRS'), 'EPSG:3857')
})
test('published TFRs and SIGMETs respect longitude and latitude order', () => {
  const coords = [
    [-123, 37],
    [-122, 37],
    [-122, 38],
    [-123, 38],
    [-123, 37],
  ]
  const [t] = parseTfr(
    JSON.stringify({
      features: [
        {
          properties: { TITLE: 'Sample', NOTAM_KEY: '6/0012-1-FDC-F' },
          geometry: { type: 'Polygon', coordinates: [coords] },
        },
      ],
    }),
  )
  assert.equal(t.id, '6/0012')
  assert.ok(contains(t, sfo))
  const [s] = parseSigmet(
    JSON.stringify([{ coords: coords.map(([lon, lat]) => ({ lon, lat })), hazard: 'TURB', top: 23000 }]),
  )
  assert.ok(contains(s, sfo))
  assert.equal(s.hi, '23,000 ft')
})
test('weather endpoint accepts only predefined data products', async () => {
  for (const product of ['', 'unknown', 'constructor']) {
    const response = await GET(new Request('https://localhost/api/briefing?product=' + product))
    assert.equal(response.status, 400)
  }
})
