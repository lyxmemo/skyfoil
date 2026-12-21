import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { trackFile, trackGPX, trackBounds, sampleTime, cursorAt } from '../app/trackData'

const parse = (s: string) =>
  trackFile(s, new DOMParser() as unknown as Pick<globalThis.DOMParser, 'parseFromString'>)
const pt = (utc: string, lat = 37, alt?: number) =>
  '<trkpt lon="-122" lat="' +
  lat +
  '">' +
  (alt == null ? '' : '<ele>' + alt + '</ele>') +
  '<time>2026-12-19T' +
  utc +
  'Z</time></trkpt>'
const body = (s: string) => '<gpx><trk><name>A &amp; B</name><trkseg>' + s + '</trkseg></trk></gpx>'
test('AC04: UTC cursor, valid segments and elevation zero remain distinct from gaps', () => {
  const [track] = parse(
    body(
      pt('01:00:00', 37, 0) +
        pt('01:00:30', 37.01) +
        '</trkseg><trkseg>' +
        pt('01:00:45', 37.02, 105) +
        pt('01:01:00', 37.03, 101),
    ),
  )
  const p = track.points
  assert.equal(track.name, 'A & B')
  assert.equal(p.length, 4)
  assert.equal(track.issues.length, 0)
  assert.equal(p[0].meters, 0)
  assert.equal(p[1].meters, null)
  assert.ok(Math.abs(p[1].speed! - 72) < 1)
  assert.equal(p[1].nm, p[2].nm)
  assert.equal(p[2].speed, null)
  assert.deepEqual(trackBounds(p), { north: 37.03, south: 37, west: -122, east: -122 })
  assert.equal(cursorAt(p, p[0].time + 1000).index, 0)
  assert.equal(cursorAt(p, p[1].time + 1000).gap, true)
  assert.equal(cursorAt(p, p[2].time).gap, false)
  assert.deepEqual(parse(trackGPX(track))[0], track)
  const trim = parse(trackGPX(track, 1, 3))[0].points
  assert.equal(trim[0].speed, null)
  assert.equal(trim.length, 3)
  assert.equal(trim[1].breakBefore, true)
  assert.throws(() => trackGPX(track, 3, 3))
})
test('AC04: no invented lines over invalid, out-of-order, fast, long-gap or missing samples', () => {
  const [t] = parse(
    body(
      pt('01:00:00') +
        pt('01:00:00') +
        pt('01:00:01', 38) +
        pt('01:00:02', 39) +
        pt('01:12:00', 39) +
        pt('01:13:00', 80) +
        pt('01:14:00', 39, 50000) +
        pt('01:14:00', 39),
    ),
  )
  assert.equal(t.skipped, 3)
  assert.ok(t.points.every((p) => p.breakBefore && p.speed == null && p.nm === 0))
  assert.equal(t.issues.length, 6)
  assert.equal(t.points.at(-1)?.meters, null)
  assert.throws(() => parse('<gpx><rte/></gpx>'))
  assert.throws(() => parse('<!DOCTYPE html>' + body(pt('12:00:00'))))
  assert.throws(() => parse(body('<trkpt lat="36" lon="-122"/>')))
})
test('AC04: dated samples require explicit zones, millisecond precision and calendar validation', () => {
  assert.equal(sampleTime('2026-12-20T01:00:01.150Z'), sampleTime('2026-12-19T17:00:01.150-08:00'))
  for (const s of ['2026-02-29T00:00:00Z', '2026-12-01T12:00:00', '2026-12-20T24:00:00Z', 'no time']) {
    assert.ok(Number.isNaN(sampleTime(s)))
  }
})
