import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Catalog, unpack } from '../app/core'
import {
  accuracyText,
  altitudeChoice,
  gapSummary,
  requestPosition,
  type LocationSource,
} from '../app/mapChecks'

test('MP08: no silent slider mismatch when starting from a plan at or above 18,000 ft', () => {
  for (const ft of [17900, 18000, 20000, 60000])
    assert.deepEqual(altitudeChoice(ft), { confirm: ft > 18000, level: Math.min(ft, 18000) })
})
for (const edition of ['2612', '2613'])
  test('MP10: ' + edition + ' accounts for every retained or omitted airway link', async () => {
    const c = new Catalog(
      async <T>(key: string) =>
        JSON.parse(unpack(readFileSync('public/aero/' + edition + '/' + key + '.bin'))) as T,
    )
    await c.base()
    await c.add('airways')
    assert.equal(c.airports.length, edition === '2612' ? 18140 : 18141)
    assert.equal(c.ways.length + c.airwayGaps.length, edition === '2612' ? 14267 : 14191)
    assert.equal(c.ways.length, edition === '2612' ? 14038 : 13962)
    assert.deepEqual(
      gapSummary(c.airwayGaps).map((r) => r.count),
      [149, 35, 18, 27],
    )
    const gap = c.airwayGaps[0]
    assert.ok(!c.airways.get(gap.id)?.some((l) => l.from.id === gap.a && l.to.id === gap.b))
  })
test('DA09: no tracking, no access, refused, timed out, outside, sample time and horizontal accuracy', async () => {
  const provider = (code = 0, latitude = 36, accuracy = 12.6): LocationSource => ({
    getCurrentPosition(ok, error, opts) {
      assert.equal(opts?.maximumAge, 0)
      if (code) error?.({ code } as GeolocationPositionError)
      else
        ok({ coords: { latitude, longitude: -122, accuracy }, timestamp: 1700000000000 } as GeolocationPosition)
    },
  })
  await assert.rejects(requestPosition(), /unavailable/)
  await assert.rejects(requestPosition(provider(1)), /denied/)
  await assert.rejects(requestPosition(provider(3)), /timed out/)
  await assert.rejects(requestPosition(provider(0, 62)), /outside/)
  const sample = await requestPosition(provider())
  assert.equal(sample.time, 1700000000000)
  assert.match(accuracyText(sample), /13 m/)
  assert.match(accuracyText(await requestPosition(provider(0, 36, NaN))), /unknown/)
})

import { linkParams, decodeView } from '../app/viewLink'
import { defaultFilters } from '../app/core'
test('UI12: share view omits private data and camera by default. Bounded, opt-in center round trips.', () => {
  const state = {
    chart: 'terminal' as const,
    layers: { ...defaultFilters, fuel: true, points: true, tfr: true },
    level: 1300,
  }
  const entry = linkParams({ ...state, ...{ gps: { lat: 35.11, lon: -114.2 }, route: { pts: [] } } })
  assert.equal(entry.has('lat'), false)
  assert.doesNotMatch(entry.toString(), /gps|route|points|fuel|35.11/)
  assert.equal(decodeView(entry)?.chart, state.chart)
  assert.equal(decodeView(entry)?.layers.points, false)
  const camera = { lat: 37.619, lon: -122.4, zoom: 9.75 }
  assert.deepEqual(decodeView(linkParams({ ...state, camera }))?.camera, camera)
  for (const q of ['lat=', 'level=60000', 'chart=__proto__', 'layers=points', 'us=1', 'gps=unknown']) {
    const p = linkParams({ ...state, camera }),
      [k, v] = q.split('=')
    p.set(k, v)
    assert.throws(() => decodeView(p), /Invalid/)
  }
})
