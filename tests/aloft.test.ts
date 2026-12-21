import test from 'node:test'
import assert from 'node:assert/strict'
import { snapGrid, windVector, gridRun, gridTimes, decodeGrid, validRequest, cruiseSample } from '../app/aloft'
import { gfsUrl, aloftApi } from '../aloft-api'

const t = Date.parse('2026-12-20T07:25:00Z')
const q = { lat: 39.75, lon: -105, run: gridRun(t), time: gridTimes(t)[1] }
const sample =
  'time,alt[unit="Pa"],station,latitude[unit="degrees_north"],longitude[unit="degrees_east"],Geopotential_height_isobaric[unit="gpm"],Temperature_isobaric[unit="K"],u-component_of_wind_isobaric[unit="m/s"],v-component_of_wind_isobaric[unit="m/s"]\n' +
  '2026-12-20T12:00:00Z,80000.0,GRID,39.750,-105.000,1941.0,285.0,4.0,0.0\n' +
  '2026-12-20T12:00:00Z,85000.0,GRID,39.750,-105.000,1441.0,287.0,5.0,1.0\n' +
  'time,station,latitude[unit="degrees_north"],longitude[unit="degrees_east"],Pressure_surface[unit="Pa"]\n' +
  '2026-12-20T12:00:00Z,GRID,39.750,-105.000,83033.05'
test('WX13: grid query uses a specific 6-hour run, time and 0.25° point', async () => {
  assert.equal(validRequest(q, t), true)
  assert.deepEqual(snapGrid({ lat: 39.72, lon: -105.04 }), { lat: 39.75, lon: -105 })
  assert.match(gfsUrl(q).pathname, /GFS_Global_0p25deg_20261220_0000.grib2$/)
  assert.equal(gfsUrl(q).searchParams.get('time'), '2026-12-20T12:00:00Z')
  for (const partial of [{ lat: 39.749 }, { lon: 0 }, { run: q.run - 1 }, { time: t }]) {
    assert.equal(validRequest({ ...q, ...partial }, t), false)
  }
  assert.equal((await aloftApi(new URLSearchParams('lat=0&lon=1'))).status, 400)
})
test('WX13: remove below-terrain data, preserve missing levels and actual zero components', () => {
  const x = decodeGrid(sample, q, t)
  const rows = x.levels
  assert.equal(x.surface, 830.3305)
  assert.deepEqual(
    rows.find((r) => r.pressure === 850),
    { pressure: 850 },
  )
  assert.deepEqual(
    rows.find((r) => r.pressure === 750),
    { pressure: 750 },
  )
  const l = rows.find((r) => r.pressure === 800)!
  assert.equal(l.celsius?.toFixed(2), '11.85')
  assert.equal(windVector(l)?.from, 270)
  assert.equal(windVector(l)?.speed.toFixed(1), '7.8')
  assert.deepEqual(windVector({ ...l, u: 0 }), { speed: 0, from: undefined })
  assert.equal(windVector({ ...l, v: undefined }), undefined)
  assert.equal(windVector(decodeGrid(sample.replace(',4.0,0.0', ',,0.0'), q, t).levels[6]), undefined)
  for (const s of [
    sample.replace('12:00', '13:00'),
    sample.replace('-105', '-106'),
    sample.replace('83033.05', ''),
    sample.replace('"Pa"', '"hPa"'),
  ]) {
    assert.throws(() => decodeGrid(s, q, t))
  }
})
test('FP13: manual constant-wind example distinguishes track, crosswinds, headwinds and unknowns', () => {
  const level = { pressure: 700, height: 3000, u: 0, v: 20 }
  const input = { tas: 100, flow: 8 }
  assert.equal(cruiseSample(level, 0, 120, input)?.fuel, 8)
  assert.equal(cruiseSample(level, 180, 120, input)?.fuel, 12)
  assert.equal(cruiseSample(level, 90, 120, input)?.gs.toFixed(1), '98.0')
  assert.equal(cruiseSample({ ...level, v: 101 }, 90, 120, input), undefined)
  assert.equal(cruiseSample({ ...level, v: undefined }, 90, 120, input), undefined)
  assert.equal(cruiseSample(level, 90, 120, { tas: 0, flow: 0 }), undefined)
  assert.equal(cruiseSample(level, 90, 0, input), undefined)
})
