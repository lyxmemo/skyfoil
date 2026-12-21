import test from 'node:test'
import assert from 'node:assert/strict'
import { compareNotices, noticeFile } from '../app/notamFile'
import { matchNotice, noticeTiming, validNotice, study, type Flight, type ManualNotice } from '../app/flights'
import { projectLibrary, validItem } from '../app/library'
import { emptyWx } from '../app/weather'
import type { Airport } from '../app/core'

const sfo = { id: 'KSFO', lid: 'SFO', lat: 37.619, lon: -122.376 } as Airport
const index = new Map([
  ['SFO', sfo],
  ['KSFO', sfo],
])
const now = Date.parse('2026-12-20T17:00:00Z')
const issuance = '2026-12-20T12:00:00Z'
const base = {
  number: 'TEST-A',
  type: 'N',
  id: 'sample-a',
  issued: issuance,
  lastUpdated: issuance,
  effectiveStart: '2026-12-20T15:00:00.000Z',
  effectiveEnd: '2026-12-20T22:00:00Z',
  location: 'SFO',
  text: 'RWY EXAMPLE ONLY\n  NO REAL-WORLD INFORMATION',
}
const row = (patch: Record<string, unknown> = {}, geometry: unknown = null) => ({
  type: 'Feature',
  geometry,
  properties: { coreNOTAMData: { notam: { ...base, ...patch } } },
})
const parse = (obj: unknown) => noticeFile(JSON.stringify(obj), 'Simulation', index, now)
const one = (patch: Record<string, unknown> = {}, geometry: unknown = null) => parse(row(patch, geometry))[0]
const flight: Flight = {
  key: 'trip',
  version: 'a',
  title: 'Study',
  buffer: 5,
  cycle: '2612',
  rules: 'VFR',
  updated: now,
  watch: false,
  withdrawn: false,
  route: {
    departure: '2026-12-20T19:00',
    burn: 8,
    alt: 5500,
    speed: 100,
    pts: [
      { id: 'KSFO', name: 'Departure', lat: sfo.lat, lon: sfo.lon, kind: 'airport' },
      { id: 'KMRY', name: 'Arrival', lat: 36.59, lon: -121.84, kind: 'airport' },
    ],
  },
}
test('FL03: FAA-style GeoJSON, original whitespace, UTC time, field alias and explicit point order', () => {
  const preview = one()
  assert.equal(preview.issue, undefined)
  const a = preview.note!
  assert.ok(validItem('notice/' + a.key, a))
  assert.equal(a.station, 'KSFO')
  assert.equal(a.facility, 'Runway')
  assert.equal(a.file?.position, 'Airport reference')
  assert.equal(a.raw, base.text)
  assert.equal(JSON.parse(a.file!.fields).text, base.text)
  assert.equal(matchNotice(a, flight).area, 'Departure')
  assert.equal(noticeTiming(a, now, now + 1000), 'Overlaps trip')
  const b = one({ location: '', text: 'NAV SIMULATION' }, { type: 'Point', coordinates: [-122.12, 37.1] })
  assert.equal(b.note?.station, '')
  assert.equal(b.note?.facility, 'Navigation')
  assert.equal(b.note?.file?.position, 'Supplied point')
  assert.deepEqual(b.note?.point, { lat: 37.1, lon: -122.12 })
  assert.equal(matchNotice(b.note!, flight).area, 'En route')
  assert.equal(one({ location: '', text: 'TWY EXAMPLE' }).note?.point, undefined)
  assert.equal(one({ text: 'IAP EXAMPLE' }, { type: 'Polygon', coordinates: [] }).note?.point, undefined)
  assert.equal(one({ text: 'UNTYPED RWY IN SECOND POSITION' }).note?.facility, 'Other')
  const studyReport = study(
    flight,
    { currentWx: emptyWx(), rawWx: emptyWx(), status: {}, now, tfrDetails: {} },
    [a],
  )
  assert.ok(
    studyReport.rows.some(
      (r) => r.area === 'Departure' && r.raw === a.raw && r.source === 'Imported · Simulation',
    ),
  )
  assert.ok(studyReport.rows.some((r) => r.area === 'Coverage' && r.missing && r.key === 'manual'))
})
test('FL03: missing, estimated, schedule, cancellation and replacement information is not an active window', () => {
  for (const patch of [
    { type: 'C' },
    { type: 'R' },
    { effectiveEndIsEstimated: true },
    { schedule: 'CHECK SCHEDULE' },
    { effectiveEnd: 'PERM' },
    { effectiveStart: null },
    { effectiveEnd: null },
  ]) {
    const v = one(patch)
    assert.ok(v.note)
    assert.ok(v.warnings.length)
    assert.notEqual(noticeTiming(v.note, now, now), 'Overlaps trip')
  }
  assert.equal(
    noticeTiming(one().note!, Date.parse(base.effectiveEnd), Date.parse(base.effectiveEnd)),
    'Ends before trip',
  )
})
test('FL03: reject malformed, duplicate, future, unsupported and out-of-bounds input without losing good rows', () => {
  for (const bad of [
    {},
    { features: [] },
    { type: 'FeatureCollection', features: [] },
    { items: new Array(301).fill(null) },
    { ...row(), crs: {} },
  ])
    assert.throws(() => parse(bad))
  assert.throws(() => noticeFile('[]', '', index, now))
  assert.throws(() => noticeFile('invalid', 'Example', index, now))
  for (const patch of [
    { type: 'Q' },
    { text: ' ' },
    { id: 0 },
    { number: undefined },
    { effectiveStart: '2026-02-30T01:00:00Z' },
    { effectiveEnd: '2026-12-20T10:00:00Z' },
    { lastUpdated: '2027-01-01T00:00:00Z' },
    { issued: '2026-11-01T00:00:00' },
  ])
    assert.ok(one(patch).issue)
  for (const coords of [[37, -122], [-157, 21], ['-123', 37], null])
    assert.ok(one({}, { type: 'Point', coordinates: coords }).issue)
  const entries = [row(), null, row(), row({ number: 'TEST-B', id: 'sample-b' })]
  for (const r of [parse({ type: 'FeatureCollection', features: entries }), parse({ items: entries })]) {
    assert.deepEqual(
      r.map((x) => !!x.issue),
      [true, true, true, false],
    )
  }
  const note = one().note!
  assert.ok(!validNotice({ ...note, file: { ...note.file!, position: 'Unknown' as never } }))
})
test('FL03: source updates use a stable notebook key and pin. Older, archived and local collisions stay blocked', () => {
  const previous = { ...one().note!, pinned: true }
  const rev = { rev: 'old', key: 'notice/' + previous.key, value: previous, parents: [], at: now }
  const next = one({ lastUpdated: '2026-12-20T15:00:00Z', text: 'TWY EXAMPLE ONLY' })
  const check = (p: ManualNotice) => compareNotices([next], projectLibrary([{ ...rev, value: p }]))[0]
  assert.ok(!check(previous).issue)
  assert.ok(check(previous).previous)
  assert.equal(check(previous).note?.key, previous.key)
  assert.equal(check(previous).note?.pinned, true)
  assert.match(check(next.note!).issue!, /already/i)
  assert.match(check({ ...previous, file: undefined }).issue!, /conflict/i)
  const deleted = projectLibrary([rev, { ...rev, rev: 'gone', value: null, parents: ['old'] }])
  assert.match(compareNotices([next], deleted)[0].issue!, /archived/i)
})
