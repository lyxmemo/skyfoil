import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { unpack, toWay, type Airport, type Waypoint } from '../app/core'
import { emptyWx, obs, forecastAt, type Metar } from '../app/weather'
import { currentWeather } from '../app/freshness'
import { study, type Flight, type Section } from '../app/flights'

const airports: Airport[] = JSON.parse(unpack(readFileSync('public/aero/2612/airports.bin')))
const airport = (id: string) => airports.find((a) => a.id === id)!
const now = Date.parse('2026-12-20T19:30:00Z')
const status = {
  metar: { time: now, busy: false, error: false },
  taf: { time: now, busy: false, error: false },
}
const A = toWay(airport('KPAE')),
  B = toWay(airport('0S9')),
  C = toWay(airport('KSEA'))
const routes: [Section, Waypoint[], Waypoint?][] = [
  ['Departure', [B, A]],
  ['Destination', [A, B]],
  ['En route', [A, B, C]],
  ['Alternate', [A, C], B],
]
const flight = (pts: Waypoint[], alternate?: Waypoint): Flight => ({
  key: 'QA',
  title: 'TEST',
  version: 'A',
  cycle: '2612',
  updated: now,
  route: { pts, departure: '2026-12-20T21:00', alt: 5500, speed: 120, burn: 9 },
  alternate,
  rules: 'VFR',
  buffer: 20,
  withdrawn: false,
  watch: false,
})
const station = (id: string, age = 15, offset = 0) =>
  ({
    id,
    lat: B.lat + offset,
    lon: B.lon,
    ms: now - age * 60000,
    cat: 'MVFR',
    raw: 'QA FIXTURE ONLY ' + id,
  }) as Metar
for (const [label, report, expect] of [
  ['alias', station('K0S9'), true],
  ['direct', station('0S9'), true],
  ['expired', station('K0S9', 91), false],
  ['far', station('K0S9', 15, 1), false],
  ['at limit', station('K0S9', 90), false],
  ['future', station('K0S9', -1), false],
  ['unrelated', station('ZZZZ', 15, 1), false],
] as const)
  test('R02: field and four flight roles agree on ' + label, () => {
    const rawWx = emptyWx()
    rawWx.metar[report.id] = report
    const currentWx = currentWeather(rawWx, status, now)
    assert.equal(obs(airport('0S9'), currentWx)?.id, expect ? report.id : undefined)
    for (const [area, pts, alternate] of routes) {
      const { rows } = study(flight(pts, alternate), { currentWx, rawWx, status, now, tfrDetails: {} }, [])
      const hits = rows.filter((r) => r.raw === report.raw)
      assert.deepEqual(
        hits.map((h) => h.area),
        expect ? [area] : [],
      )
      assert.equal(
        rows.some((r) => r.area === area && r.missing && r.key === 'metar/0S9'),
        !expect,
      )
      if (expect) assert.ok(hits[0].label.includes(report.id))
    }
  })
test('R02: valid direct report wins, alternate ID is deduplicated, TAF validity is independent', () => {
  const rawWx = emptyWx()
  rawWx.metar = { '0S9': station('0S9'), K0S9: station('K0S9') }
  const t = (rawWx.taf.K0S9 = {
    id: 'K0S9',
    location: { lat: B.lat, lon: B.lon },
    ms: now - 120000,
    from: now - 360000,
    to: now + 10000000,
    raw: 'TEST FORECAST',
  })
  function run() {
    const currentWx = currentWeather(rawWx, status, now)
    return study(flight([A, B]), { currentWx, rawWx, status, now, tfrDetails: {} }, []).rows
  }
  assert.deepEqual(
    run()
      .filter((r) => r.raw.startsWith('QA FIXTURE'))
      .map((r) => r.key),
    ['metar/0S9'],
  )
  assert.equal(run().find((r) => r.raw === t.raw)?.area, 'Destination')
  rawWx.metar['0S9'] = station('0S9', 3, 1)
  t.location.lat += 1
  assert.equal(forecastAt(B, rawWx), undefined)
  assert.ok(run().some((r) => r.key === 'metar/K0S9' && r.area === 'Destination'))
  assert.equal(
    run().some((r) => r.raw === t.raw),
    false,
  )
  assert.ok(run().some((r) => r.key === 'taf/0S9' && r.missing))
})
