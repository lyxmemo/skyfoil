import test from 'node:test'
import assert from 'node:assert/strict'
import { pointWay, routeLength, type Route } from '../app/core'
import {
  navlog,
  setProfile,
  utcValue,
  clockAt,
  fuelBudget,
  activeUnits,
  galToL,
  lbToKg,
  validAircraft,
  type Aircraft,
} from '../app/performance'
import { copyPlan, isRoute } from '../app/library'
const pts = [-123.02, -122.51, -121.9, -120.85].map((lon) => pointWay({ lat: 37.3, lon }))
const r: Route = { pts, speed: 121, burn: 8.2, alt: 4800, departure: '2026-12-31T23:55' }
const aircraft: Aircraft = {
  name: 'Example',
  ts: 123,
  units: 'US',
  key: 'a',
  modes: [
    {
      name: 'Custom',
      speed: 144,
      burn: 10,
      climb: { minutes: 19, speed: 110, burn: 14 },
      descent: { minutes: 6, speed: 120, burn: 6 },
    },
    { name: 'Lean', speed: 120, burn: 7.8 },
  ],
  capacity: 45,
  emptyLb: 1300,
  grossLb: 1950,
  density: 6,
  source: 'Synthetic fixture',
}
const eq = (v: number, w: number) => assert.ok(Math.abs(v - w) < 1e-8, v + ' vs ' + w)
test('FP11: true courses, full precision totals and cumulative ETA through UTC midnight and New Year', () => {
  const l = navlog(r)
  eq(l.hours, routeLength(pts) / 121)
  eq(l.rows[2].elapsed, l.hours)
  eq(l.fuel, l.hours * r.burn)
  eq(l.rows.at(-1)!.used, l.fuel)
  assert.ok(l.rows.every((p) => p.course! > 85 && p.course! < 95))
  assert.match(clockAt(l.eta), /^2027-01-01 00:/)
  assert.equal(navlog({ ...r, departure: undefined }).eta, undefined)
  assert.equal(utcValue('2027-02-29T01:00'), undefined)
  assert.equal(utcValue('2026-12-31T23:55'), Date.UTC(2026, 11, 31, 23, 55))
  assert.equal(l.rows[0].remaining, undefined)
})
test('FP12: named version, mode selection, climb splitting, descent and short-route fallback', () => {
  assert.ok(validAircraft(aircraft))
  const flight = setProfile(r, aircraft),
    log = navlog(flight)
  const cruise = log.nm - (19 / 60) * 110 - 12
  eq(log.hours, 19 / 60 + cruise / 144 + 0.1)
  eq(log.fuel, (19 / 60) * 14 + (cruise / 144) * 10 + 0.1 * 6)
  assert.equal(log.rows[0].phases[0].phase, 'Climb')
  assert.equal(log.rows[1].phases[0].phase, 'Climb')
  assert.equal(log.rows.at(-1)?.phases.at(-1)?.phase, 'Descent')
  const saved = copyPlan(flight, 'Version')
  const changed = setProfile(r, { ...aircraft, ts: 777, name: 'Other' }, 1)
  assert.equal(saved.profile?.aircraft.name, 'Example')
  assert.notEqual(navlog(changed).hours, log.hours)
  assert.equal(navlog(setProfile(changed)).rows[0].phases[0].phase, 'Simple')
  assert.equal(navlog({ ...flight, pts: pts.slice(0, 2) }).rows[0].phases[0].phase, 'Simple')
  assert.equal(isRoute({ ...flight, profile: { aircraft, power: 66 } }), false)
  assert.equal(isRoute({ ...flight, budget: { reserve: -1 } }), false)
})
test('FP14: unknowns stay unknown. Exact zero, allowance breakdown, kg/L display conversions and overload', () => {
  const flight = setProfile(r, aircraft)
  const partial = fuelBudget({ ...flight, budget: { start: 24 } }, 7)
  assert.equal(partial.arrival, undefined)
  assert.equal(partial.required, undefined)
  assert.equal(partial.weight, undefined)
  const b = { start: 45, taxi: 0, reserve: 5, alternate: 3, payload: 450 }
  const data = navlog({ ...flight, budget: b })
  for (const row of data.rows) eq(row.remaining!, 45 - row.used)
  const calc = fuelBudget({ ...flight, budget: b }, 20)
  assert.equal(calc.arrival, 25)
  assert.equal(calc.required, 28)
  assert.equal(calc.margin, 17)
  assert.equal(calc.weight, 2020)
  assert.equal(calc.massMargin, -70)
  assert.ok(calc.warnings.length)
  const metric = activeUnits(setProfile(r, { ...aircraft, units: 'Metric' }))
  eq(calc.weight! * metric.mass, 2020 * lbToKg)
  eq(calc.arrival! * metric.vol, 25 * galToL)
  assert.equal(fuelBudget({ ...r, budget: { start: 0, taxi: 0 } }, 10).arrival, -10)
  assert.equal(fuelBudget(r, 0).massMargin, undefined)
})

import { routeTime } from '../app/performance'
import { terrainStats, pixelSpacingM } from '../app/profile'
import { tripFields, tripCandidate, tripPlan, optionsForTrip, type TripInputs } from '../app/trip'
import type { Airport } from '../app/core'
import type { FieldInfo } from '../app/fields'
test('FP16: terrain gaps stay disconnected, highest sample tolerates negative heights, time honors climb', () => {
  assert.deepEqual(terrainStats([null, null, -312, -15, null, -180, null]), {
    gaps: 3,
    missing: 4,
    hi: -15,
    at: 3,
  })
  assert.equal(terrainStats([null, null]).hi, undefined)
  assert.equal(pixelSpacingM(39, 9, null), undefined)
  eq(pixelSpacingM(60, 9, 512)! * 2, pixelSpacingM(0, 9, 512)!)
  const log = navlog(setProfile(r, aircraft))
  eq(routeTime(log, 11)!.hours, 0.1)
  eq(routeTime(log, log.nm)!.time!, log.eta!)
  assert.equal(routeTime(log, log.nm + 1), undefined)
  assert.equal(routeTime(navlog({ ...r, departure: undefined }), 10)?.time, undefined)
})
const apt = (id: string, lon: number) =>
  ({ lat: 37.3, lon, pub: true, kind: 'A', id, lid: id, name: id, rwy: 4000, st: 'CA' }) as Airport
const start = apt('AAA', -123),
  stop = apt('MID', -121),
  end = apt('BBB', -119)
const inputs: TripInputs = {
  target: Date.parse('2027-01-01T01:20Z'),
  from: 30,
  to: 25,
  stop: 20,
  waiting: 5,
  limit: 65,
  runway: 2500,
  fuel: '100LL',
}
test('FP17: compare airport and fuel-stop results with explicit waits and separate takeoffs', () => {
  const model = setProfile(r, aircraft, 1)
  const directory = [start, stop, end, { ...stop, id: 'ZZZ', pub: false }]
  const records = { MID: { fuel: '100LL' } as FieldInfo }
  assert.deepEqual(
    tripFields(directory, stop, 2500).map((t) => t.a.id),
    ['MID'],
  )
  assert.equal(optionsForTrip(start, end, directory, undefined, model, inputs).length, 0)
  const result = optionsForTrip(start, end, directory, records, model, inputs)
  assert.equal(result.length, 1)
  const choice = result[0]
  assert.equal(choice.stop, stop)
  eq(choice.total, choice.air + 25 + 55)
  eq(choice.legs[1].takeoff - choice.legs[0].landing, 20 * 60000)
  eq(choice.legs[1].landing, inputs.target - 25 * 60000)
  eq(choice.legs[0].takeoff - choice.start, 35 * 60000)
  assert.equal(choice.legs[0].plan.budget, undefined)
  assert.match(tripPlan(choice.legs[0], inputs.target).departure, /^2026-12-31/)
  assert.equal(tripCandidate([start, start], model, inputs), undefined)
  assert.equal(tripCandidate([start, end], model, { ...inputs, limit: NaN }), undefined)
  assert.equal(optionsForTrip(start, end, directory, records, model, { ...inputs, limit: 180 }).length, 2)
  assert.equal(
    optionsForTrip(start, end, directory, records, model, { ...inputs, limit: 180, fuel: 'Jet A' }).length,
    1,
  )
  assert.equal(r.pts.length, 4)
})
