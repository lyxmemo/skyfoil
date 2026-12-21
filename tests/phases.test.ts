import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Catalog, unpack, toWay, pointWay, gpxtxt, routeLength, type Route } from '../app/core'
import { heightAt, navlog, routeTime, setProfile, type Aircraft, galToL } from '../app/performance'
import { studyEnds, type VerticalStudy } from '../app/phaseModel'
import { studyTable, phaseTable } from '../app/navlogExport'
import { isRoute, copyPlan } from '../app/library'
import { trackSpeed } from '../app/groundspeed'
const cat = new Catalog(async (key) => JSON.parse(unpack(readFileSync('public/aero/2612/' + key + '.bin'))))
await cat.base()
const tri: Route = {
  pts: [
    toWay(cat.indexed.get('KPAE')!),
    pointWay({ lat: 48.038, lon: -122.403 }),
    toWay(cat.indexed.get('0S9')!),
  ],
  speed: 120,
  burn: 9,
  alt: 5500,
  departure: '2026-12-31T23:55',
}
const mock: Aircraft = {
  name: 'QA 16',
  key: 'stage',
  ts: 1,
  source: 'Synthetic, test only',
  units: 'US',
  modes: [
    {
      name: 'Example',
      speed: 120,
      burn: 9,
      climb: { minutes: 6, speed: 100, burn: 12 },
      descent: { minutes: 4, speed: 90, burn: 6 },
    },
  ],
}
const route = setProfile(tri, mock)
const short = { ...route, pts: route.pts.slice(0, 2) }
const eq = (v: number, w: number) => assert.ok(Math.abs(v - w) < 1e-8, v + ' vs ' + w)
test('R20 • Original T29 distances, position, time, fuel, UTC rollover and no GPX or plan points added', () => {
  const log = navlog(route),
    [toc, tod] = log.markers
  assert.deepEqual(
    log.markers.map((m) => [m.name, m.nm.toFixed(2), m.leg]),
    [
      ['TOC', '10.00', 1],
      ['TOD', '19.62', 1],
    ],
  )
  eq(toc.hours, 0.1)
  eq(toc.fuel, 1.2)
  eq(tod.hours, 0.1 + (log.nm - 16) / 120)
  eq(tod.fuel, 1.2 + ((log.nm - 16) * 9) / 120)
  assert.equal((log.hours * 60).toFixed(2), '14.81')
  assert.equal(log.fuel.toFixed(3), '2.321')
  assert.equal(toc.time, Date.parse('2027-01-01T00:01Z'))
  for (const event of log.markers) {
    eq(routeLength(route.pts.slice(0, event.leg + 1).concat({ ...pointWay(event.point) })), event.nm)
    eq(routeTime(log, event.nm)!.fuel, event.fuel)
  }
  assert.equal(navlog(tri).markers.length, 0)
  assert.equal(navlog({ ...route, departure: undefined }).markers[0].time, undefined)
  assert.equal((gpxtxt(route).match(/<rtept /g) || []).length, 3)
  assert.equal(route.pts.length, 3)
})
test('R21 • Timed input gives no invented slope. A short plan retains fallback in snapshot, GPX and both CSVs', () => {
  const log = navlog(route)
  for (const alt of [3500, 5500, 6500]) {
    const q = navlog({ ...route, alt })
    eq(log.hours, q.hours)
    eq(log.fuel, q.fuel)
    assert.equal(heightAt(q, 2, alt), undefined)
    assert.match(q.assumptions, /Fixed minutes/)
  }
  const l = navlog(short)
  assert.equal(l.markers.length, 0)
  assert.equal(l.model, 'Constant fallback')
  assert.deepEqual(
    l.rows[0].phases.map((x) => x.phase),
    ['Simple'],
  )
  assert.match(l.warning, /16\.00 NM needed, 9\.23 NM available/)
  eq(l.hours, l.nm / 120)
  for (const text of [
    phaseTable(short),
    studyTable(short, {}),
    gpxtxt(short),
    navlog(copyPlan(short, 'short')).warning,
  ])
    assert.ok(text.includes(l.warning))
  const exact = structuredClone(mock)
  exact.modes[0].climb!.minutes = (l.nm - 6) * 0.6
  const fit = navlog(setProfile(short, exact))
  assert.equal(fit.warning, '')
  assert.deepEqual(
    fit.rows[0].phases.map((x) => x.phase),
    ['Climb', 'Descent'],
  )
  eq(fit.markers[0].nm, fit.markers[1].nm)
})
const study: VerticalStudy = {
  source: 'Study inputs only',
  ends: studyEnds(tri),
  windFrom: 0,
  windKt: 0,
  startFt: 500,
  finishFt: 100,
  climbFpm: 1000,
  descentFpm: 1350,
  climbTas: 100,
  cruiseTas: 120,
  descentTas: 90,
}
const rates = (v: Partial<VerticalStudy> = {}, r = route) => ({
  ...r,
  profile: { ...r.profile!, vertical: { ...study, ...v } },
})
test('R21 • Explicit rates require reviewed endpoints and carry TAS and true wind across turns', () => {
  const r = rates(),
    log = navlog(r),
    [toc, tod] = log.markers
  assert.ok(isRoute(r))
  assert.equal(log.model, 'Rate study')
  eq(toc.nm, (100 * 5) / 60)
  eq(tod.nm, log.nm - 6)
  eq(heightAt(log, 0, 5500)!, 500)
  eq(heightAt(log, log.nm, 5500)!, 100)
  eq(heightAt(log, toc.nm / 2, 5500)!, 3000)
  eq(heightAt(log, tod.nm + 3, 5500)!, 2800)
  eq(heightAt(log, tod.nm, 5500)!, 5500)
  const lower = navlog({ ...r, alt: 3500 })
  assert.notEqual(lower.hours, log.hours)
  assert.notEqual(lower.fuel, log.fuel)
  const wind = navlog(rates({ windKt: 26, windFrom: 320, climbFpm: 600 }))
  assert.notEqual(wind.hours, log.hours)
  assert.equal(wind.markers[0].leg, 1)
  eq(wind.markers[0].hours, 5000 / 600 / 60)
  assert.equal(navlog(rates({ windKt: 330, windFrom: 90 })).model, 'Constant fallback')
  assert.match(navlog({ ...r, pts: r.pts.slice(0, 2) }).warning, /Endpoints changed/)
  assert.match(navlog(rates({ ends: studyEnds(short) }, short)).warning, /too short/)
  assert.ok(!isRoute(rates({ windFrom: NaN })))
  assert.ok(!isRoute(rates({ source: '' })))
  assert.ok(!isRoute(rates({ climbFpm: 0 })))
  assert.ok(!isRoute(rates({ windKt: undefined })))
  assert.equal(navlog(rates({ climbFpm: 0 })).vertical, undefined)
  assert.equal(navlog({ ...r, alt: 400 }).markers.length, 0)
  eq(trackSpeed(0, 100, 0, -10)!.gs, 90)
  eq(trackSpeed(180, 100, 0, -10)!.gs, 110)
  eq(trackSpeed(0, 100, 60, 0)!.gs, 80)
  assert.equal(trackSpeed(0, 100, 101, 0), undefined)
})
function table(text: string) {
  const [keys, ...records] = text.trim().split('\r\n')
  return records.map((line) => {
    const result = [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((k) =>
      k[1].replace(/^"|"$/g, '').replaceAll('""', '"'),
    )
    return Object.fromEntries(keys.split(',').map((k, i) => [k, result[i]]))
  })
}
test('R31 • Preserve legacy columns, reconcile full precision slices with every leg and the trip, protect CSV cells', () => {
  for (const r of [
    route,
    short,
    rates({ windFrom: 316, windKt: 9 }),
    setProfile(route, { ...mock, units: 'Metric' }),
  ]) {
    const log = navlog(r),
      rows = table(phaseTable(r)),
      metric = r.profile!.aircraft.units === 'Metric',
      factor = metric ? galToL : 1
    assert.equal(table(studyTable(r, {})).length, r.pts.length - 1)
    assert.equal(rows.length, log.rows.flatMap((l) => l.phases).length)
    const sum = (key: string, leg?: number) =>
      rows.reduce((v, x) => (leg == null || +x.Leg === leg ? v + Number(x[key]) : v), 0)
    const fuel = metric ? 'Fuel_L' : 'Fuel_US_gal'
    eq(sum('Distance_NM'), log.nm)
    eq(sum(fuel), log.fuel * factor)
    eq(sum('Minutes'), log.hours * 60)
    log.rows.forEach((l, i) => {
      eq(sum(fuel, i + 1), l.fuel * factor)
      eq(sum('Distance_NM', i + 1), l.nm)
      eq(sum('Minutes', i + 1), l.hours * 60)
    })
    assert.ok(rows.every((p) => p.Source.includes(mock.source) && p.Model === log.model && !!p.End_UTC))
    assert.deepEqual(
      rows.filter((x) => x.End_marker).map((x) => x.End_marker),
      log.markers.map((e) => e.name),
    )
  }
  assert.deepEqual(
    table(phaseTable(route)).map((x) => x.Phase),
    ['Climb', 'Climb', 'Cruise', 'Descent'],
  )
  assert.ok(!phaseTable(setProfile(route, { ...mock, source: '=1+2' })).includes('"=1+2"'))
})
