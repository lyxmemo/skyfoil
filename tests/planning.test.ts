import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  Catalog,
  toWay,
  pointError,
  routeError,
  gpxtxt,
  bounds,
  paramError,
  type Route,
  pointWay,
  distance,
} from '../app/core'
import {
  review,
  entryAirport,
  mergePoints,
  travel,
  newTimeline,
  record,
  pointId,
  insert,
} from '../app/planning'
import { coordinate, tokenize } from '../app/coordinates'

const old = globalThis.fetch
const cat = new Catalog()
try {
  globalThis.fetch = async (url) => new Response(readFileSync('public' + url))
  await cat.base()
  await cat.add('airways')
} finally {
  globalThis.fetch = old
}

const atl = toWay(cat.indexed.get('KATL')!),
  sav = toWay(cat.indexed.get('KSAV')!)
const base: Route = { pts: [atl, sav], alt: 5500, burn: 9, speed: 120 }

test('MP01: unknown, empty, uncovered, failed, absent and valid airport requests are distinct', () => {
  const entry = (q: string, err = false) => entryAirport(new URLSearchParams(q), cat, err)
  assert.equal(entry('airport=kjfk').airport?.id, 'KJFK')
  assert.equal(entry('airport=sfo').airport?.id, 'KSFO')
  assert.equal(entry('us=1').default, true)
  assert.match(entry('airport=').error!, /empty/)
  assert.match(entry('airport=PHNL').error!, /PHNL is outside/)
  assert.match(entry('airport=XYZXYZ').error!, /No match for XYZXYZ/)
  assert.match(entry('airport=KJFK', true).error!, /could not load/)
  for (const q of ['airport=', 'airport=PHNL', 'airport=XYZXYZ', 'airport=PHNL&us=1'])
    assert.equal(entry(q).airport, undefined)
})
test('FP01: ambiguous identifiers stop the entire entry with distance for each exact candidate', () => {
  const raw = 'KATL AA KSAV',
    r = review(cat, raw)
  assert.equal(r.index, 1)
  assert.equal(r.points, undefined)
  const opts = r.options!
  assert.deepEqual(
    opts.map((o) => [o.wp.name, o.wp.type, o.wp.st, o.nm?.toFixed(1)]),
    [
      ['Kenie', 'NDB', 'ND', '2124.9'],
      ['Cedar', 'NDB', 'GA', '201.4'],
    ],
  )
  for (const { wp } of opts) assert.deepEqual(review(cat, raw, { 1: wp }).points, [atl, wp, sav])
  const dups = [...cat.navMatches.values()].filter((x) => x.length > 1)
  assert.ok(dups.length >= 30)
  for (const list of dups) {
    const rr = review(cat, list[0].id)
    assert.ok(rr.ambiguous)
    const keys = new Set(rr.options!.map((o) => pointId(o.wp)))
    for (const p of list) assert.ok(keys.has(pointId(toWay(p))))
  }
  assert.equal(review(cat, 'KATL AA KSAV AA', { 1: opts[0].wp }).index, 3)
  assert.equal(review(cat, 'KATL AA KSAV AA', { 1: opts[0].wp, 3: opts[1].wp }).points?.length, 4)
})
test('FP02/06: no implicit prefix resolution. 74, 75, 76 and append overflow are atomic', () => {
  const r = review(cat, 'KPA')
  assert.match(r.error!, /No exact/)
  assert.equal(r.points, undefined)
  assert.ok(r.options!.some((v) => v.wp.id === 'KPAO'))
  assert.equal(review(cat, 'KPA', { 0: r.options![1].wp }).points![0], r.options![1].wp)
  assert.equal(review(cat, 'KATL NOPOINT KSAV').points, undefined)
  const raw = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? 'KSAV' : 'KATL')).join(' ')
  for (const n of [74, 75]) {
    const plan = review(cat, raw(n))
    assert.equal(plan.error, '')
    assert.equal(plan.points!.length, n)
  }
  assert.match(review(cat, raw(76)).error!, /1 over the 75/)
  assert.match(review(cat, raw(75), {}, base.pts).error!, /2 over the 75/)
  assert.equal(base.pts.length, 2)
})
test('FP03: validate empty, zero, negative, above and exact limits for every estimate', () => {
  for (const field of Object.keys(bounds) as (keyof typeof bounds)[]) {
    const { min, max } = bounds[field]
    for (const raw of ['', ' ', '0', '-1', 'NaN', 'Infinity', '1e1', String(max + 1)]) {
      assert.ok(paramError(raw, min, max), field + raw)
    }
    for (const v of [min, max, base[field]]) assert.equal(paramError(String(v), min, max), '')
    assert.ok(routeError({ ...base, [field]: 0 }))
  }
})
test('FP04: undo and redo the individual speed and reverse actions and invalidate a fork', () => {
  const flipped = { ...base, pts: [sav, atl] },
    fast = { ...flipped, speed: 150 }
  const t = record(record(newTimeline, base, flipped, 'reverse'), flipped, fast, 'groundspeed')
  const first = travel(t)!
  assert.deepEqual(first.plan, flipped)
  assert.deepEqual(travel(first.timeline)!.plan, base)
  assert.deepEqual(travel(first.timeline, true)!.plan, fast)
  assert.equal(record(first.timeline, flipped, base, 'reset').forward.length, 0)
})
test('FP05/07: editing, loading and exporting cannot introduce an undefined leg, out and back is valid', () => {
  const round = [atl, sav, atl],
    invalid = [atl, atl]
  assert.equal(pointError(round), '')
  assert.deepEqual(insert(invalid, 1, [sav]), round)
  assert.match(pointError(invalid), /Course undefined/)
  assert.throws(() => gpxtxt({ ...base, pts: invalid }), /Merge/)
  assert.ok(gpxtxt({ ...base, pts: round }).includes('KSAV'))
  assert.deepEqual(mergePoints(invalid), [atl])
  assert.ok(review(cat, 'KATL', {}, [atl]).error)
})
test('FP08: decimal, DM, DMS, compact hemispheres, leading & trailing hemisphere, token boundaries', () => {
  for (const word of [
    '37.5, -122.25',
    '37.5 -122.25',
    '37.5N 122.25W',
    '37°30′N 122°15′W',
    'N37 30 W122 15',
    '37 30 00 N 122 15 00 W',
    '37°30\'00"N 122°15\'00"W',
    '3730N12215W',
    'N373000W1221500',
    '37:30N/122:15W',
  ]) {
    const pos = coordinate(word)?.point
    assert.ok(pos, word)
    assert.ok(distance(pos, { lat: 37.5, lon: -122.25 }) < 1e-6)
    const tokens = tokenize('KSFO DCT ' + word + ', KJFK')
    assert.equal(tokens.length, 3, word)
    const route = review(cat, 'KSFO ' + word + ' KJFK')
    assert.equal(route.index, 1)
    assert.equal(review(cat, 'KSFO ' + word + ' KJFK', { 1: pos }).points?.length, 3)
  }
  for (const word of [
    '37.5, 122.2',
    '91, -122',
    '37°60′N 120°12′W',
    'N37 W182',
    '37.5S 122.25W',
    '0,0',
    '37.3 -195.1',
    '37.5, -122.25W',
  ])
    assert.ok(coordinate(word)?.error, word)
  assert.equal(coordinate('39N'), undefined)
  assert.equal(tokenize('KPAO, KHAF KMRY').length, 3)
  assert.ok(review(cat, 'KPAO 37.5, 122.25 KMRY').error)
  assert.equal(pointError([pointWay({ lat: 37, lon: -123 })]), '')
})
test('FP09: published V25 segments, reverse order, gaps, invalid entry and exit', () => {
  const r = review(cat, 'MZB V25 JARRD')
  assert.deepEqual(
    r.points?.map((p) => p.id),
    ['MZB', 'REDIN', 'PACIF', 'JARRD'],
  )
  assert.deepEqual(
    review(cat, 'JARRD V25 MZB').points?.map((p) => p.id),
    ['JARRD', 'PACIF', 'REDIN', 'MZB'],
  )
  assert.match(review(cat, 'KJFK V25 JARRD').error!, /continuous chain/)
  assert.match(review(cat, 'KATL V25').error!, /between airway/)
  const segments = cat.airways.get('V25')!
  cat.airways.set(
    'V25',
    segments.filter((s) => s.from.id !== 'REDIN'),
  )
  assert.match(review(cat, 'MZB V25 JARRD').error!, /continuous chain/)
  cat.airways.set('V25', segments)
})

import { crossings } from '../app/intersections'
import { type Zone } from '../app/core'
test('FP15: exact edge contacts, 1.247 NM narrow crossing, holes, shared legs and repeat visits', () => {
  const a = { lat: 37, lon: -120 },
    b = { lat: 37, lon: -119.974 },
    mid = { lat: 37, lon: -119.987 }
  const box = (l: number, r: number) => [l, 36.998, l, 37.002, r, 37.002, r, 36.998, l, 36.998]
  const zone = (...paths: number[][]) => ({ paths, b: [-120.05, 36.99, -119.9, 37.05] }) as Zone
  const slim = zone(box(-119.988, -119.986))
  const xs = crossings([a, b], [slim])
  assert.equal(xs.length, 1)
  assert.ok(xs[0].nm > 0.55 && xs[0].exit < 0.69 && !xs[0].touch)
  const through = crossings([a, mid, b], [slim])
  assert.equal(through.length, 1)
  assert.equal(through[0].lastLeg, 2)
  assert.equal(crossings([a, b, a], [slim]).length, 2)
  const donut = zone(box(-119.997, -119.977), box(-119.99, -119.984))
  assert.equal(crossings([a, b], [donut]).length, 2)
  assert.equal(crossings([mid, { ...mid, lon: mid.lon + 0.001 }], [donut]).length, 0)
  const corner = zone([-119.987, 37, -119.986, 37.001, -119.988, 37.001])
  assert.equal(crossings([a, b], [corner])[0].touch, true)
  const line = { ...zone([-119.99, 37, -119.98, 37]), lineOnly: true }
  assert.equal(crossings([a, b], [line]).length, 1)
  assert.ok(crossings([a, b], [line])[0].exit > 0.9)
  assert.deepEqual(crossings([a, b], [{ ...zone([-119.99, 36.99, -119.98, 36.99]), lineOnly: true }]), [])
  const full = crossings([a, b], [zone(box(-120.02, -119.96))])
  assert.equal(full[0].nm, 0)
  assert.equal(full[0].exit, distance(a, b))
})

import { viewAt, project, type Background } from '../app/basemap'
import { legAt } from '../app/legEdit'
import { detour } from '../app/planning'
import { geodesic, defaultFilters } from '../app/core'
import { draw, type Scene } from '../app/draw'
import { emptyWx } from '../app/weather'
test('FP07: hit testing follows the geodesic, preserves endpoint taps, previews distance without mutation', () => {
  const pts = [atl, sav, toWay(cat.indexed.get('KSFO')!)],
    p = geodesic(pts[1], pts[2], 0.5)
  const view = viewAt(1100, 760, 6, p)
  assert.equal(legAt(view, pts, project(view, p)), 2)
  assert.equal(legAt(view, pts, project(view, atl)), -1)
  assert.equal(legAt(view, pts, { x: 0, y: 0 }), -1)
  assert.ok(detour(pts, 2, { lat: p.lat + 2, lon: p.lon }) > 1)
  assert.ok(Math.abs(detour(pts, 2, p)) < 1e-4)
  assert.equal(pts.length, 3)
})
test('FP01: rendering Cedar does not select or draw Kenie on a nationwide map', () => {
  const [, cedar] = cat.navMatches.get('AA')!
  const fields = new Catalog()
  fields.navs = cat.navMatches.get('AA')!
  const scene: Scene = {
    catalog: fields,
    revision: 1,
    layers: defaultFilters,
    chart: 'aero',
    filterLevel: null,
    focus: { kind: 'nav', point: cedar, id: 'AA' },
    route: [toWay(cedar)],
    measure: [],
    gps: null,
    weather: emptyWx(),
    radar: 0,
    opac: 1,
    now: Date.now(),
    selectedZone: null,
  }
  const ctx = new Proxy(
    { measureText: (t: string) => ({ width: 8 * t.length }) },
    { get: (t, k) => Reflect.get(t, k) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { matchMedia: () => ({ matches: true }) },
  })
  try {
    const hits = draw(ctx, viewAt(1100, 830, 4, { lat: 39, lon: -90 }), scene, {
      draw: () => [],
    } as unknown as Background)
    assert.ok(hits.some((h) => h.info.type === 'nav' && h.info.p === cedar))
    assert.ok(!hits.some((h) => h.info.type === 'nav' && h.info.p !== cedar))
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

import { unpack, routeLength } from '../app/core'
import { copyPlan, projectLibrary } from '../app/library'
import { snapshot, readSnapshot } from '../app/transfer'
import { revalidate } from '../app/revalidate'
for (const cycle of ['2612', '2613'])
  test(
    'FP01 / DA07 ' +
      cycle +
      ': every duplicated navaid and airport alias resolves and serializes to the chosen object',
    async () => {
      const c = new Catalog(async (key) =>
        JSON.parse(unpack(readFileSync('public/aero/' + cycle + '/' + key + '.bin'))),
      )
      await c.base()
      await c.add('airways')
      const dupe = [...c.navMatches.entries()].filter(([, a]) => a.length > 1)
      assert.equal(dupe.length, cycle === '2612' ? 35 : 34)
      const alias = [...c.navMatches.keys()].filter((id) => c.indexed.has(id))
      assert.equal(alias.length, cycle === '2612' ? 641 : 636)
      const submitted = []
      for (const id of new Set([...dupe.map(([k]) => k), ...alias])) {
        const raw = 'KATL ' + id + ' KSAV',
          r = review(c, raw)
        assert.equal(r.points, undefined, id)
        assert.equal(r.ambiguous, true, id)
        assert.equal(r.options!.length, c.exact(id).length, id)
        for (const { wp, nm } of r.options!) {
          // A coincident endpoint has no legal heading. Move the fixture endpoints rather than masking the identity.
          const sample = wp.id === 'KATL' || wp.id === 'KSAV' ? 'KSEA ' + id + ' KBOS' : raw
          const points = review(c, sample, { 1: wp })
          assert.equal(points.error, '', id + ' ' + points.error)
          assert.deepEqual(points.points![1], wp)
          if (sample === raw) assert.equal(nm, routeLength(points.points!))
          const plan = copyPlan(
            { ...base, sourceCycle: cycle, pts: points.points!.map((p) => ({ ...p, sourceCycle: cycle })) },
            id + ' ' + wp.name,
          )
          submitted.push({ key: 'plan/' + plan.key, value: plan, parents: [], rev: plan.key, at: plan.ts })
        }
      }
      const recovered = readSnapshot(JSON.stringify(snapshot(projectLibrary(submitted))))
      const original = new Map(submitted.map((r) => [r.value.key, r.value]))
      assert.equal(recovered.plans.length, submitted.length)
      for (const plan of recovered.plans) {
        assert.deepEqual(plan, original.get(plan.key))
        const issues = revalidate(plan, c)
        for (const issue of issues) assert.equal(issue.reason, 'Ambiguous')
      }
      const airportCodes = [...c.indexed.keys()].filter((id) => /^[VJQT]\d{1,4}$/.test(id))
      assert.equal(airportCodes.length, 60)
      for (const id of airportCodes) {
        const raw = 'KATL ' + id + ' KSAV',
          r = review(c, raw)
        assert.equal(r.points, undefined)
        assert.match(r.hint!, /as an airport/)
        const result = review(c, raw, { 1: r.options![0].wp })
        assert.equal(result.points?.[1].kind, 'airport')
        assert.equal(result.points?.[1].id, c.indexed.get(id)?.id)
      }
      assert.equal(review(c, 'MZB V25 JARRD').points?.length, 4)
      assert.equal(review(c, 'N41 W75').token?.point?.kind, 'point')
      assert.match(review(c, 'N41 W75').hint!, /N41 DCT W75/)
      assert.deepEqual(
        review(c, 'N41 DCT W75').points?.map((p) => p.kind + ' ' + p.id),
        ['airport N41', 'airport W75'],
      )
    },
  )
