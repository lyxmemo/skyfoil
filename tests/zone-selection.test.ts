import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { unpack, type Zone, rings } from '../app/core'
import { viewAt, project } from '../app/basemap'
import { airspaceResults, pickedLayers, labelPoint, zoneLimits } from '../app/airspace'
import { zoneKey, sameZone } from '../app/intersections'
import { boundaryHit } from '../app/boundaryHit'
import { readSchedule, checkSchedule } from '../app/reservations'
import { getReservations } from '../study-api'
const zones: Zone[] = JSON.parse(unpack(readFileSync('public/aero/2612/sua.bin')))
zones.forEach((z) => (z.type = 'sua'))
const warning = zones.find((z) => z.n === 'W-237A')!
const moa = zones.find((z) => z.n === 'OLYMPIC MOA')!
test('R07 + R08: distinct subareas, label search and explicit selections outrank weather', () => {
  assert.equal(new Set(zones.map(zoneKey)).size, zones.length)
  assert.deepEqual(airspaceResults(zones, 'W237A'), [warning])
  assert.deepEqual(airspaceResults(zones, 'W-237A'), [warning])
  assert.deepEqual(airspaceResults(zones, 'olympic moa'), [moa])
  assert.equal(zoneLimits(moa), '6,000 ft MSL – below FL180')
  assert.equal(zoneLimits(warning), 'SFC – below FL500')
  assert.equal(sameZone(moa, { ...moa, s: 'B' }), false)
  const mix = [
    { ...moa, type: 'airmet' as const },
    { ...moa, type: 'sigmet' as const },
    { ...moa, type: 'tfr' as const },
    { ...moa, type: 'class' as const },
    moa,
  ]
  const s = pickedLayers(mix, labelPoint(moa))
  assert.deepEqual(
    s.all.map((z) => z.type),
    ['sua', 'tfr', 'class', 'airmet', 'sigmet'],
  )
  assert.equal(s.weather.length, 2)
  assert.equal(s.general.length, 1)
  for (const z of mix) assert.equal(pickedLayers(mix, labelPoint(moa), { ...z }).lead, z)
  const old = pickedLayers(mix, labelPoint(moa), warning)
  assert.equal(old.archived, true)
  assert.equal(old.lead, warning)
  assert.equal(old.all.length, 6)
})
test('R08: actual boundary, polygon holes and line endpoints', () => {
  const p = labelPoint(warning)
  const v = viewAt(1440, 800, 9, p)
  const [lon, lat] = rings(warning)[0]
  assert.equal(boundaryHit([warning], v, project(v, { lat, lon })), warning)
  assert.equal(boundaryHit([warning], v, project(v, p)), undefined)
  const area = {
    ...warning,
    b: [-126, 47, -124, 48],
    paths: [
      [-126, 47, -124, 47, -124, 48, -126, 48],
      [-125.2, 47.3, -125, 47.3, -125, 47.6, -125.2, 47.6],
    ],
  }
  assert.equal(boundaryHit([area], v, project(v, { lat: 47.5, lon: -125 })), area)
  const line = { ...area, paths: [area.paths[0]], lineOnly: true }
  assert.equal(boundaryHit([line], v, project(v, { lat: 47.5, lon: -126 })), undefined)
})
const now = Date.parse('2026-12-20T19:45:20Z')
const raw = [
  '[5] Sun Dec 20 19:45:18 2026 UTC',
  '# QA fixtures only',
  '#[20/Dec/2026:19:45:00 +0000]',
  '821|34|W|W|W237A|2026/1220 20:00|2026/1220 21:15|000|500|A',
  '822|35|H|M|OLYMPIC MOA|2026/1220 19:30|2026/1220 20:15|060|180| ',
  '# Test only',
].join('\r\n')
test('R09: strict UTC windows and schedule states never imply inactivity', () => {
  const data = readSchedule(raw, now, 'File')
  const at = Date.parse('2026-12-20T21:15Z')
  assert.equal(checkSchedule(warning, data, now, at - 1).overlapping.length, 1)
  assert.equal(checkSchedule(warning, data, now, at).overlapping.length, 0)
  assert.equal(checkSchedule(warning, data, now).overlapping.length, 0)
  assert.equal(checkSchedule(warning, data, now, now, at).overlapping.length, 1)
  assert.equal(checkSchedule(moa, data, now).overlapping[0]?.state, 'H')
  assert.match(checkSchedule(warning, data, now + 5 * 60000).reason, /stale/)
  assert.match(checkSchedule(warning, data, now, now + 86400000).reason, /Outside/)
  assert.match(checkSchedule(warning, undefined, now).headline, /unknown/)
  assert.equal(checkSchedule(moa, data, now).headline, 'Activity unknown')
  assert.throws(() => readSchedule(raw.replace('[5]', '[6]'), now, 'Gateway'))
  assert.throws(() => readSchedule(raw.replace('12' + '20 21', '0231 21'), now, 'Gateway'))
  assert.throws(() => readSchedule(raw.replace('822', '821'), now, 'File'))
})
test('R09: server gateway requires configuration and never forwards credentials or upstream failures', async () => {
  const env = { SKYFOIL_SUA_USER: 'demo', SKYFOIL_SUA_PASSWORD: 'sample' }
  assert.equal((await getReservations({})).status, 503)
  const r = await getReservations(env, async (u) => {
    assert.equal(new URL(String(u)).hostname, 'sua.faa.gov')
    return new Response(raw)
  })
  assert.equal((await r.json()).raw, raw)
  const error = await getReservations(env, async (u) => {
    throw Error(String(u))
  })
  assert.equal(error.status, 502)
  assert.doesNotMatch(await error.text(), /pwd|sample|demo/)
})
