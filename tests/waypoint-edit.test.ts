import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  Catalog,
  coords,
  pointError,
  toWay,
  pointWay,
  type Route,
  type Waypoint,
  gpxtxt,
  unpack,
  routeLength,
  geodesic,
} from '../app/core'
import {
  openEdit,
  editChoice,
  legDelta,
  movementNM,
  nameOfPoint,
  pointPreview,
  type PointEdit,
} from '../app/waypointEdit'
import { routeHit, canRelocate } from '../app/legEdit'
import { newTimeline, record, review, travel } from '../app/planning'
import { checkpointDay, chartPoints, pointRestriction } from '../app/checkpoints'
import { routeTokens, pointResults } from '../app/places'
import { viewAt, project } from '../app/basemap'
import { navlog } from '../app/performance'
import { routeProximity } from '../app/geodesy'
import { isRoute, copyPlan, prepareRoute } from '../app/library'
import { invalidEstimates, parseEstimate } from '../app/estimates'
import { revalidate } from '../app/revalidate'

async function load(cycle: number) {
  const cat = new Catalog(async (key) =>
    JSON.parse(unpack(readFileSync('public/aero/' + cycle + '/' + key + '.bin'))),
  )
  await cat.base()
  await Promise.all(['fixes', 'navaids'].map((k) => cat.add(k)))
  return cat
}
const cat = await load(2612)
const [a, b, c] = ['KPAE', '0S9', 'S18'].map((id) => toWay(cat.indexed.get(id)!))
const middle = review(cat, '48.038,-122.403').options![0].wp
const plan = (...pts: Waypoint[]): Route => ({
  pts,
  speed: 120,
  burn: 9,
  alt: 5500,
  departure: '2026-12-20T18:00',
})
const tri = plan(a, middle, b)
const original = plan(a, b)
const edit: PointEdit = { base: original, revision: '1', at: 1, point: geodesic(a, b, 0.5) }
const picked = (p: Waypoint) => ({ type: 'pick' as const, point: p, generation: 0, at: 1 })

test('R01: input, selection, revision and active route belong to the same edit', () => {
  let s = openEdit(edit)
  const preview = () => pointPreview(edit, s, original, '1').plan
  assert.equal(preview(), undefined)
  s = editChoice(s, picked(middle))
  assert.equal(preview()?.point, middle)
  assert.equal(preview()?.nm.toFixed(1), '25.6')
  assert.equal(preview()?.delta.toFixed(1), '2.6')
  assert.equal(legDelta(original.pts, preview()!.ghost).toFixed(1), '2.6')
  assert.equal(preview()?.ghost.point, middle)
  assert.deepEqual(preview()?.next, tri.pts)
  assert.match(preview()!.label, /48\.038.*122\.403/)
  assert.equal(pointPreview(edit, s, tri, '1').plan, undefined)
  assert.equal(pointPreview(edit, s, original, '2').plan, undefined)
  const result = prepareRoute({ ...original, pts: preview()!.next })
  assert.ok(isRoute(result))
  assert.match(gpxtxt(result), /lat="48\.038" lon="-122\.403"/)
  assert.deepEqual(
    navlog(result).rows.map((r) => r.nm.toFixed(1)),
    ['9.2', '16.4'],
  )
  const undo = travel(record(newTimeline, original, result, preview()!.label))!
  assert.deepEqual(undo.plan, original)
  assert.deepEqual(travel(undo.timeline, true)?.plan, result)
  s = editChoice(s, { type: 'input' })
  assert.equal(preview(), undefined)
  s = editChoice(s, picked(middle))
  assert.equal(preview(), undefined)
  s = editChoice(s, { type: 'leg', at: 2 })
  assert.equal(editChoice(s, { ...picked(middle), generation: s.generation }).selected, undefined)
  assert.equal(preview(), undefined)
  assert.equal(review(cat, '48.01,-122.45', { 0: middle }).points, undefined)
  assert.equal(
    pointPreview({ ...edit, dragged: true }, openEdit({ ...edit, dragged: true }), original, '1').plan?.point
      .id,
    pointWay(edit.point).id,
  )
})
test('R01 + R26: four-point first leg manual insertion replays the five-point reference', () => {
  const base = plan(...tri.pts, c)
  const input = review(cat, '48.010,-122.450')
  const q = input.options![0].wp
  assert.equal(input.points, undefined)
  const e = { ...edit, base }
  const p = pointPreview(e, editChoice(openEdit(e), picked(q)), base, '1').plan!
  assert.equal(routeLength(base.pts).toFixed(1), '89.7')
  assert.equal(p.next.length, 5)
  assert.equal(p.nm.toFixed(1), '92.1')
  assert.equal(p.next[1], q)
  assert.match(gpxtxt({ ...base, pts: p.next }), /lat="48.01" lon="-122.45"/)
})
for (const cycle of [2612, 2613])
  test('R03 + R04: TAC references, typed aliases, private names and ID chains · ' + cycle, async () => {
    const cat = await load(cycle)
    const now = Date.parse(checkpointDay + 'T11:20Z')
    const own = { ...middle, id: 'MYPT', uid: 'local', name: 'Priest Point' }
    const points=chartPoints(cat)
    assert.ok(points.length>2300)
    const all = ['langley','priest-point','bush-point'].map(k=>toWay(points.find(p=>p.visual===k)!))
    assert.deepEqual(
      all.map((p) => p.id),
      ['Langley', 'Priest Point', 'VPBSH'],
    )
    for (const p of all) {
      assert.equal(canRelocate(p), false)
      assert.equal(pointRestriction(p, now), '')
      assert.match(pointRestriction({ ...p, lat: 47 } as Waypoint, now), /unverified/)
      assert.match(pointRestriction(p, now + 90 * 86400000), /View only/)
      assert.equal(pointResults(cat, [own], p.name)[0].id, p.id)
      assert.equal(isRoute(plan(a, p, b)), true)
      assert.equal(revalidate(plan(a, p, b), cat).length, 0)
      assert.equal(revalidate(plan(a, { ...p, edition: '2020-09-01' }, b), cat)[0]?.reason, 'Changed facility')
      const r = review(cat, p.name, {}, [a, b], 1, true, [own])
      assert.equal(r.points, undefined)
      assert.deepEqual(r.options?.[0].wp, p)
      assert.deepEqual(review(cat, p.name, { 0: p }, [a, b], 1, true, [own]).points, [p])
    }
    assert.equal(pointResults(cat, [], 'VPBSH')[0].visual, 'bush-point')
    assert.equal(pointResults(cat, [], 'Bush Pt')[0].id, 'VPBSH')
    assert.equal(pointResults(cat, [], 'Langley, WA')[0].visual, 'langley')
    assert.equal(pointResults(cat, [], 'Langley')[0].kind, 'point')
    assert.deepEqual(pointResults(cat, [own], 'preist point'), [all[1]])
    assert.deepEqual(pointResults(cat, [own], 'priest point'), [all[1], own])
    assert.match(review(cat, 'preist point').hint!, /Did you mean/)
    assert.equal(review(cat, 'preist point').points, undefined)
    assert.equal(review(cat, 'preist point', { 0: own }, [], 0, true, [own]).points, undefined)
    assert.equal(review(cat, 'KPAE Priest Point 0S9').index, 1)
    assert.deepEqual(review(cat, 'KPAE Priest Point 0S9', { 1: all[1] }).points, [a, all[1], b])
    assert.deepEqual(
      routeTokens('KPAE DCT BUSH POINT DCT 0S9', cat, []).map((t) => t.word),
      ['KPAE', 'BUSH POINT', '0S9'],
    )
    assert.deepEqual(review(cat, 'KPAE 0S9 S18').points, [a, b, c])
    assert.equal(routeProximity(tri.pts, all[1], 1), '5.1 NM from leg 1')
  })
test('R05 + R06: endpoint hit, line hit, overlapping short legs and atomic keyboard adjustment', () => {
  const v = viewAt(1111, 860, 10, middle)
  const hit = (p: Waypoint, touch = false) => routeHit(v, tri.pts, project(v, p), touch)
  for (const touch of [false, true]) {
    assert.equal(hit(a, touch), undefined)
    assert.deepEqual(hit(middle, touch), { at: 1, replace: true })
    assert.deepEqual(hit(pointWay(geodesic(a, middle, 0.5)), touch), { at: 1, replace: false })
    assert.equal(routeHit(v, [a, pointWay({ ...a, lon: a.lon + 0.0008 })], project(v, a), touch), undefined)
  }
  const e = { ...edit, replace: true, point: middle, base: tri }
  const adjusted = pointWay({ lat: 48.038, lon: -122.4028 })
  const s = editChoice(openEdit(e), { type: 'adjust', point: adjusted })
  const moved = pointPreview(e, s, tri, '1').plan!
  assert.equal(moved.next.length, 3)
  assert.equal(moved.verb, 'Move')
  assert.equal(moved.point.lon, -122.4028)
  assert.equal(middle.id, '48.038N 122.403W')
  assert.equal(moved.point.id, '48.038000N 122.402800W')
  assert.match(moved.label, /48\.038000, -122\.402800/)
  assert.match(gpxtxt({ ...tri, pts: moved.next }), /lon="-122\.4028"><name>48\.038000N 122\.402800W<\/name>/)
  assert.equal(nameOfPoint(moved.point, 1), 'PT 2')
  assert.equal(moved.ghost.replace, true)
  const next = { ...tri, pts: moved.next }
  for (const key of ['nm', 'hours', 'fuel', 'eta'] as const)
    assert.notEqual(navlog(next)[key], navlog(tri)[key])
  assert.ok(navlog(next).rows.every((r, i) => r.nm !== navlog(tri).rows[i].nm))
  assert.equal(legDelta(tri.pts, moved.ghost).toFixed(5), moved.delta.toFixed(5))
  assert.equal(pointPreview(e, editChoice(s, { type: 'adjust' }), tri, '1').plan, undefined)
  const t = record(record(newTimeline, original, tri, 'insert'), tri, next, moved.label)
  assert.equal(travel(t)!.plan, tri)
  assert.equal(canRelocate(a), false)
  const privatePoint = { ...middle, id: 'PVT', uid: 'example', name: 'Private' }
  const saved = copyPlan(plan(a, privatePoint, b), 'Copy')
  const draft = structuredClone(saved)
  const move = pointPreview({ ...e, base: saved }, s, saved, '1').plan!
  assert.equal(move.next[1].uid, undefined)
  assert.deepEqual(saved, draft)
  assert.deepEqual(privatePoint, draft.pts[1])
})
test('R32: invalid estimates block save and GPX until explicit recovery at the last accepted value', () => {
  const invalid = { speed: tri.speed }
  for (const input of ['0', '1e3', '1001', '2000', '', '-70', 'NaN']) {
    const parsed = parseEstimate('speed', input)
    assert.ok(parsed.error)
    assert.equal(parsed.value, undefined)
    assert.deepEqual(invalidEstimates(tri, invalid), ['speed'])
  }
  assert.equal(isRoute({ ...tri, speed: 0 }), false)
  assert.throws(() => gpxtxt({ ...tri, speed: 0 }))
  assert.ok(parseEstimate('alt', '60001').error)
  assert.ok(parseEstimate('burn', '0.01').error)
  const active = prepareRoute({ ...tri, speed: parseEstimate('speed', '120').value! })
  assert.deepEqual(invalidEstimates(active, {}), [])
  const saved = copyPlan(active, 'Recovered')
  assert.equal(saved.speed, 120)
  assert.equal(saved.speed, active.speed)
  assert.deepEqual(navlog(saved), navlog(active))
  assert.equal(gpxtxt(saved), gpxtxt(active))
})
test('R01 + R06: fine coordinates survive each display preference and close insertions explain spacing', () => {
  const p = pointWay({ lat: 48.038, lon: -122.4029 })
  assert.equal(coords(p, 6), '48.038000°N  122.402900°W')
  assert.equal(coords(p, 6, true), '48°02′16.800″N  122°24′10.440″W')
  assert.notEqual(coords(p, 6, true), coords(middle, 6, true))
  assert.equal(coords({ lat: 47.99999995, lon: -121.99999995 }, 6, true), '48°00′00.000″N  122°00′00.000″W')
  assert.equal(movementNM(routeLength([middle, p])), '0.004 NM')
  assert.equal(movementNM(0.00001), '<0.001 NM')
  assert.match(pointError([a, middle, p, b]), /2 and 3 are less than 0\.01 NM/)
  assert.match(pointError([a, middle, middle, b]), /coincide.*Course undefined/)
})
