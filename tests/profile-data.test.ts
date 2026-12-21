import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unpack, pointWay, toWay, type Zone, type Airport, type Route } from '../app/core'
import { crossings } from '../app/intersections'
import { relationAt, levelInfo, crossingTimes, layerSource } from '../app/profileSpace'
import { navlog } from '../app/performance'
import { routeCursor } from '../app/useProfileCursor'
import {
  demSize,
  readHeight,
  planTerrain,
  surfaceFacts,
  tileId,
  traverseTerrain,
  type DemBuffer,
} from '../app/terrainGrid'
import { worldX, worldY, unY } from '../app/basemap'
import { obstacleScan, dofHeader, tolerance, readObstacleScope, dofState } from '../app/obstacles'
import { fetchObstacleFile, decodeObstacleFile } from '../obstacle-api'
import { zipSync, strToU8 } from 'fflate'
const data = (name: string, cycle: string) =>
  JSON.parse(unpack(readFileSync('public/aero/' + cycle + '/' + name + '.bin')))
for (const cycle of ['2612', '2613']) {
  const airport = (id: string) => toWay((data('airports', cycle) as Airport[]).find((a) => a.id === id)!)
  const pts = [airport('KPAE'), pointWay({ lat: 48.038, lon: -122.403 }), airport('0S9'), airport('S18')]
  const r: Route = { pts, alt: 5500, speed: 120, burn: 9 }
  test(
    'R24 • ' + cycle + ' Seattle Area R includes explicit limits and uses the entered reference line',
    () => {
      const c = crossings(pts, data('controlled', cycle)).find((x) => x.z.k === 'B' && x.z.s === 'AREA R')!
      assert.equal(c.nm, 0)
      assert.equal(c.exit.toFixed(1), '1.2')
      assert.deepEqual([c.z.lo, c.z.hi], ['6000 MSL', '7000 MSL'])
      assert.deepEqual(
        [5500, 6000, 6500, 7000, 7500].map((h) => relationAt(c.z, h).relation),
        ['Below', 'Inside', 'Inside', 'Inside', 'Above'],
      )
      assert.equal(relationAt({ ...c.z, lx: true }, 6000).relation, 'Below')
      assert.equal(relationAt({ ...c.z, hx: true }, 7000).relation, 'Above')
      assert.match(
        crossingTimes(c, navlog({ ...r, departure: '2026-12-31T23:59' })),
        /23:59Z.*2027-01-01 00:00Z/,
      )
      assert.match(crossingTimes(c, navlog(r)), /Set departure/)
      assert.match(layerSource(c.z), /SEATTLE CLASS B.*AREA R.*6000 MSL/)
    },
  )
  test(
    'R25 • ' + cycle + ' Position follows the same leg after an insertion, and stays bounded after a removal',
    () => {
      const selection = { leg: 1, fraction: 0.3, from: pts[1].id, to: pts[2].id }
      const log = navlog(r)
      assert.ok(Math.abs(routeCursor(log, selection) - log.rows[0].nm - 0.3 * log.rows[1].nm) < 1e-6)
      const changed = navlog({ ...r, pts: [pts[0], pointWay({ lat: 48.01, lon: -122.32 }), ...pts.slice(1)] })
      assert.ok(
        Math.abs(
          routeCursor(changed, selection) - changed.rows[0].nm - changed.rows[1].nm - 0.3 * changed.rows[2].nm,
        ) < 1e-6,
      )
      assert.equal(routeCursor(navlog({ ...r, pts: [] }), selection), 0)
    },
  )
}
test('R24 • no invented MSL for surface, AGL, pressure, unknown references, exclusions or lines', () => {
  const z = { lo: '6,000 ft MSL', hi: '7000 MSL', hx: false, lx: false } as Zone
  for (const [lo, kind] of [
    ['FL060', 'FL'],
    ['SFC', 'SFC'],
    ['6000 AGL', 'AGL'],
    ['See notice', 'Unknown'],
    ['6000 ft', 'Unknown'],
  ]) {
    assert.equal(levelInfo(lo).kind, kind)
    assert.equal(relationAt({ ...z, lo }, 6500).relation, 'Unknown')
  }
  assert.equal(relationAt(z, 6500).relation, 'Inside')
  assert.equal(relationAt({ ...z, ex: true }, 6500).relation, 'Unknown')
  assert.equal(relationAt({ ...z, lineOnly: true }, 6500).relation, 'Unknown')
  assert.equal(relationAt({ ...z, hi: 'FL180' }, 6500).relation, 'Unknown')
  assert.equal(relationAt({ ...z, hi: 'Unlimited' }, 6500).relation, 'Inside')
  assert.equal(relationAt({ ...z, lo: 'SFC' }, 7500).relation, 'Above')
  assert.equal(relationAt({ ...z, hi: 'Overlying airspace' }, 5500).relation, 'Below')
  assert.equal(relationAt({ ...z, lo: '7800 MSL' }, 6500).relation, 'Unknown')
})
const scale = demSize * 2 ** 11
const origin = [
  Math.floor((worldX(-122.2) * scale) / demSize) * demSize,
  Math.floor((worldY(48) * scale) / demSize) * demSize,
]
const at = (x: number, y: number) => ({
  lat: unY((origin[1] + y) / scale),
  lon: ((origin[0] + x) * 360) / scale - 180,
})
const flat = () => new Uint8Array(demSize ** 2 * 4).fill(0).map((_, i) => [128, 0, 0, 255][i % 4])
const bump = (tile: Uint8Array, x: number, y: number, m = 1550) => {
  const pixel = (demSize * y + x) * 4
  tile.set([128 + Math.floor(m / 256), m % 256, 0, 255], pixel)
}
test('R22/23 • A high cell between samples, a taller cell off track, a missing row and an absent tile', () => {
  const way = [at(4.4, 123.5), at(500.6, 123.5)]
  const plan = planTerrain(way)
  assert.equal(plan.tiles.length, 1)
  const img = flat()
  const avoid = new Set(plan.samples.map((p) => Math.floor(worldX(p.lon) * scale) - origin[0]))
  let x = 150
  while (avoid.has(x)) x++
  bump(img, x, 123)
  bump(img, 244, 130, 2000)
  const key = tileId(plan.tiles[0].x, plan.tiles[0].y)
  const source = new Map<string, DemBuffer>([[key, img]])
  const facts = surfaceFacts(traverseTerrain(plan, source), 5000)
  assert.equal(facts.legacy?.ft, 0)
  assert.equal(facts.highest?.ft, 5085)
  assert.equal(facts.affected.length, 1)
  assert.equal(facts.gaps.length, 0)
  const wide = surfaceFacts(traverseTerrain(planTerrain(way, 0.25), source), 5000)
  assert.equal(wide.highest?.ft, 6562)
  img[(123 * 512 + 230) * 4 + 3] = 0
  assert.equal(surfaceFacts(traverseTerrain(plan, source), 5000).gaps.length, 1)
  const none = surfaceFacts(traverseTerrain(plan, new Map()), 1000)
  assert.equal(none.gaps.length, 1)
  assert.equal(none.highest, undefined)
  assert.deepEqual(none.gaps, [{ from: 0, to: plan.length }])
  assert.equal(readHeight(new Uint8Array(5), 0, 0), undefined)
  assert.throws(() => planTerrain(way, -1))
})
test('R23 • Exact grid lines, tile edge and corner contacts include neighbors', () => {
  const plan = planTerrain([at(0, 0), at(0, 130)])
  assert.equal(plan.tiles.length, 4)
  const sources = new Map<string, DemBuffer>()
  for (const t of plan.tiles) {
    const img = flat()
    if (t.x < origin[0] / 512 && t.y === origin[1] / 512) bump(img, 511, 65)
    sources.set(tileId(t.x, t.y), img)
  }
  const f = surfaceFacts(traverseTerrain(plan, sources), 5000)
  assert.equal(f.highest?.ft, 5085)
  assert.equal(f.gaps.length, 0)
})
const scope = {
  points: [
    { lat: 47.9, lon: -122.2 },
    { lat: 48.1, lon: -122.2 },
  ],
  width: 1,
}
const row = (id: string, lat: number, lon: number, flag = 'O', acc = '5E', ft = 2500) =>
  [id, flag, 'US', 'WA', 'TEST', lat, lon, '', '', 'TOWER', 1, 400, ft, 'R', acc, 'M', '', 'A', '2026111'].join(
    ',',
  )
const fixture = [
  dofHeader,
  row('TEST1', 48, -122.2),
  row('TEST2', 48.01, -122.2, 'U', '9I', 4000),
  row('TEST3', 48.02, -122.226),
  row('AWAY', 46, -122.23),
  'malformed',
]
test('R23 • FAA DDOF verified and unverified records, nominal edge, tolerances, independent date, raw source', () => {
  const scan = obstacleScan(scope)
  fixture.forEach(scan.line)
  const result = scan.finish()
  assert.equal(result.records, 5)
  assert.equal(result.ignored, 1)
  assert.equal(result.matches, 3)
  assert.equal(result.items[0].id, 'TEST2')
  assert.equal(result.items[0].vertical, undefined)
  assert.equal(result.items.find((e) => e.id === 'TEST3')?.edge, true)
  assert.equal(result.items[0].raw, fixture[2])
  assert.equal(tolerance('5E', true).vertical, 125)
  assert.equal(tolerance('9I', true).horizontal, undefined)
  const now = Date.now()
  assert.match(dofState({ ...result, read: now, modified: now - 2 * 86400000 }, now), /Older/)
  assert.match(dofState({ ...result, read: now }, now), /unknown/)
  assert.throws(() => readObstacleScope({ ...scope, width: 1000 }))
  assert.throws(() => readObstacleScope({ ...scope, points: [scope.points[0]] }))
})
test('R23 • Fixed FAA endpoint only. Reject partial DDOF archives or substituted files', async () => {
  const bytes = Buffer.from(zipSync({ 'DOF.CSV': strToU8(fixture.join('\r\n')) }))
  const data = await fetchObstacleFile(async (url, opts) => {
    assert.equal(String(url), 'https://aeronav.faa.gov/Obst_Data/DAILY_DOF_CSV.ZIP')
    assert.equal(opts?.body, undefined)
    return new Response(bytes, { headers: { 'Last-Modified': 'Wed, 16 Dec 2026 04:32:02 GMT' } })
  })
  assert.equal(data.modified, Date.parse('2026-12-16T04:32:02Z'))
  assert.equal((await decodeObstacleFile(data.bytes, scope)).matches, 3)
  await assert.rejects(decodeObstacleFile(bytes.subarray(0, -2), scope))
  const bad = Buffer.from(bytes)
  bad[46] ^= 1
  await assert.rejects(decodeObstacleFile(bad, scope))
  await assert.rejects(
    decodeObstacleFile(Buffer.from(zipSync({ 'other.csv': strToU8(fixture.join('\n')) })), scope),
  )
})

import { viewAt } from '../app/basemap'
import { geodesic, distance } from '../app/core'
import { profileDistance } from '../app/legEdit'
import { columnPeaks } from '../app/terrainGrid'
test('R25 • a map hit follows the arc on the displayed leg and never creates a waypoint', () => {
  const a = { lat: 48, lon: -122 },
    b = { lat: 49, lon: -123 },
    c = { lat: 49.5, lon: -122 }
  const view = viewAt(780, 512, 9, b)
  const pts = [a, b, c]
  const hit = profileDistance(view, pts, geodesic(b, c, 0.62))
  assert.ok(hit != null && Math.abs(hit - distance(a, b) - distance(b, c) * 0.62) < 1e-6)
  assert.ok(Math.abs(profileDistance(view, pts, c)! - distance(a, b) - distance(b, c)) < 1e-6)
  assert.equal(profileDistance(view, pts, { lat: 47.9, lon: -123.2 }), undefined)
  assert.equal(pts.length, 3)
})
test('R23 • a subpixel peak survives display reduction and even a small gap breaks the trace', () => {
  const slice = (from: number, to: number, ft: number, missing = false) => ({
    from,
    to,
    peak: { ft, nm: from, point: { lat: 48, lon: -122 } },
    missing,
  })
  const bins = [
    slice(0, 0.01, 99),
    slice(0.01, 0.02, 5701),
    slice(0.02, 1, 100),
    slice(1, 2.1, 12),
    slice(2.1, 2.11, 9, true),
    slice(2.11, 4, -70),
  ]
  assert.deepEqual(columnPeaks(bins, 4, 4), [5701, 12, undefined, -70])
  assert.deepEqual(columnPeaks(bins, 4, 2), [5701, undefined])
})
