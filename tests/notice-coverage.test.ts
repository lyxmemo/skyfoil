import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Catalog, unpack, toWay, type Plate } from '../app/core'
import { type Flight, study, validSummary } from '../app/flights'
import { emptyWx } from '../app/weather'
import { chartNoticeLabel, linkedNotices } from '../app/noticeLinks'
import { procedureIndex, runwayNames } from '../app/endUse'
import { queryState, flightScope, queryRecords, feedChanges, airportScope } from '../app/noticeQuery'
import { normalizeFeed, feedValidity, maxAge, readScope } from '../app/noticeFeed'
import { loadNotices } from '../study-api'
const cat = new Catalog(async (k) => JSON.parse(unpack(readFileSync('public/aero/2612/' + k + '.bin'))))
await cat.base()
const a = cat.indexed.get('KPAE')!
const b = cat.indexed.get('0S9')!
const c = cat.indexed.get('KSEA')!
const now = Date.parse('2026-12-20T19:31:00Z')
const flight: Flight = {
  key: 'flight',
  cycle: '2612',
  updated: now,
  rules: 'VFR',
  version: '1',
  buffer: 20,
  withdrawn: false,
  watch: false,
  title: 'Simulated',
  route: { pts: [a, b].map(toWay), departure: '2026-12-20T21:00', speed: 120, burn: 9, alt: 5500 },
  alternate: toWay(c),
}
const scope = flightScope(flight)
const feed = (features: unknown[] = [], metadata = {}) => ({
  type: 'FeatureCollection',
  coverage: {
    source: 'Simulation',
    generated: now - 1000,
    complete: true,
    truncated: false,
    total: features.length,
    query: scope,
    ...metadata,
  },
  features,
})
function feature(id: string, text: string, extra = {}) {
  return {
    type: 'Feature',
    geometry: null,
    properties: {
      coreNOTAMData: {
        notam: {
          id,
          number: id,
          location: 'PAE',
          type: 'N',
          text,
          issued: '2026-12-20T18:00:00Z',
          effectiveStart: '2026-12-20T19:00:00Z',
          effectiveEnd: '2026-12-20T22:00:00Z',
          ...extra,
        },
      },
    },
  }
}
const record = (features: unknown[]) =>
  queryRecords(normalizeFeed(feed(features), scope, now), cat.indexed, now)
const mock = [
  feature('QA-R', 'RWY 16R/34L CLSD SIMULATION'),
  feature('QA-T', 'TWY A RESTRICTION SIMULATION'),
  feature('QA-P', 'IAP RNAV (GPS) RWY 34L NA SIMULATION'),
]
test('R10: client sends only UTC scope, airport codes, coordinates and buffer', () => {
  assert.deepEqual(readScope({ ...scope, title: 'private', note: 'private' }), scope)
  assert.equal(scope.departure, 'KPAE')
  assert.equal(scope.destination, '0S9')
  assert.equal(scope.alternate, 'KSEA')
  assert.equal(scope.route.length, 2)
  assert.equal(scope.from, Date.parse('2026-12-20T21:00Z'))
  assert.ok(scope.to > scope.from)
  assert.equal(readScope(airportScope(a, now)).departure, 'KPAE')
  for (const extra of [
    { buffer: 101 },
    { route: [] },
    { destination: 'bad code' },
    { to: scope.from },
    { route: [[0, 0]] },
    { route: [[a.lon, a.lat, 1]] },
  ])
    assert.throws(() => readScope({ ...scope, ...extra }))
})
test('R10: empty coverage limited to fresh, explicit and exact provider responses', () => {
  const empty = record([])
  assert.equal(queryState({ data: empty }, scope, now).complete, true)
  assert.match(queryState({ data: empty }, scope, now).label, /^0 provider notices/)
  for (const [state, s, t] of [
    [{}, scope, now],
    [{ data: empty }, scope, now + maxAge],
    [{ data: empty }, scope, now - 70000],
    [{ data: empty }, { ...scope, buffer: 25 }, now],
    [{ data: empty }, { ...scope, from: scope.from - 20000 }, now],
    [{ data: empty }, { ...scope, alternate: 'KPDX' }, now],
    [{ data: empty, error: 'Offline' }, scope, now],
    [{ data: empty, busy: true }, scope, now],
    [{ data: record([{}]) }, scope, now],
  ] as const) {
    const result = queryState(state, s, t)
    assert.equal(result.complete, false)
    assert.doesNotMatch(result.label, /0 provider/)
  }
  for (const extra of [
    { total: 1 },
    { complete: undefined },
    { truncated: true },
    { complete: false },
    { truncated: undefined },
  ])
    assert.ok(feedValidity(normalizeFeed(feed([], extra), scope, now), scope, now))
  assert.throws(() => normalizeFeed(feed([], { query: { ...scope, buffer: 1 } }), scope, now))
  assert.throws(() => normalizeFeed(feed([], { generated: now + 120000 }), scope, now))
  assert.ok(
    normalizeFeed(feed([], { from: scope.from, to: scope.to, region: 'CONUS' }), scope, now, true).complete,
  )
  assert.throws(() =>
    normalizeFeed(feed([], { from: scope.from + 1000, to: scope.to, region: 'CONUS' }), scope, now, true),
  )
})
test('R10: server-only configured provider, no redirects or credential disclosures', async () => {
  const deny = { SKYFOIL_NOTAM_URL: 'http://example.invalid' }
  assert.equal((await loadNotices(scope, {})).status, 503)
  assert.equal(
    (
      await loadNotices(scope, deny, async () => {
        throw Error('Blocked')
      })
    ).status,
    502,
  )
  const cfg = { SKYFOIL_NOTAM_URL: 'https://example.invalid/authorized', SKYFOIL_NOTAM_TOKEN: 'test-string' }
  const loaded = await loadNotices(scope, cfg, async (url, options) => {
    assert.equal(String(url), cfg.SKYFOIL_NOTAM_URL)
    assert.equal(options?.method, 'POST')
    assert.deepEqual(JSON.parse(String(options?.body)), scope)
    assert.equal(options?.redirect, 'error')
    return Response.json(feed(mock))
  })
  assert.equal(loaded.status, 200)
  const page = await loaded.json()
  assert.equal(page.features.length, 3)
  assert.ok(!JSON.stringify(page).includes('test-string'))
  const outage = await loadNotices(scope, cfg, async () => {
    throw Error('test-string')
  })
  assert.equal(outage.status, 502)
  assert.doesNotMatch(await outage.text(), /test-string/)
})
test('R12: same records link overview, runway ends, affected plate and flight. Check UTC and cancellation', () => {
  const data = record(mock)
  const sources = {
    noticeFeed: { data },
    now,
    currentWx: emptyWx(),
    rawWx: emptyWx(),
    status: {},
    tfrDetails: {},
  }
  const report = study(flight, sources, [])
  assert.ok(validSummary(report))
  assert.equal(
    report.rows.filter((r) => r.area === 'Departure' && r.source === 'Provider · Simulation').length,
    3,
  )
  const links = (ends?: string[], plate?: Plate, t = now, docs = data.notices) =>
    linkedNotices(docs, { airport: a, ends, plate }, t)
  assert.equal(links().length, 3)
  assert.deepEqual(
    links(['34L']).map((r) => r.n.id),
    ['QA-R'],
  )
  assert.equal(links(['34R']).length, 0)
  assert.ok(links(['16R'])[0].stop)
  assert.equal(links(undefined, ['APD', 'Airport diagram', 'APD.PDF']).length, 2)
  const plate: Plate = ['IAP', 'RNAV (GPS) RWY 34L', '00142R34L.PDF']
  assert.deepEqual(
    links(undefined, plate).map((r) => r.n.id),
    ['QA-R', 'QA-P'],
  )
  assert.equal(links(undefined, plate, now + 6 * 3600000).filter((x) => x.current).length, 0)
  const newer = record([
    ...mock,
    feature('QA-C', 'RWY SIMULATION CANCELLATION', { type: 'C', cancelsId: 'QA-R' }),
  ])
  assert.equal(links(['34L'], undefined, now, newer.notices).filter((x) => x.current).length, 0)
  assert.equal(feedChanges(newer, data).length, 1)
  assert.equal(chartNoticeLabel([], []), 'Notices · Verify coverage')
  assert.equal(
    chartNoticeLabel(links(undefined, plate, now, newer.notices), []),
    'Notices · 1 to review · 2 other links · Verify coverage',
  )
  assert.ok(links(['34L'], undefined, now, newer.notices).some((x) => x.state === 'Cancelled by QA-C'))
  assert.equal(record([mock[2]]).notices[0].key, data.notices[2].key)
})
test('R15: per-cycle procedure index independent of localizer equipment', () => {
  assert.deepEqual(runwayNames('RNAV (GPS) RWY 34L/R'), ['34L', '34R'])
  assert.deepEqual(runwayNames('ILS RWY 9L AND 27R'), ['09L', '27R'])
  assert.deepEqual(runwayNames('RWY 16R/34L CLSD'), ['16R', '34L'])
  assert.deepEqual(runwayNames('RNAV (GPS)-A'), [])
  assert.equal(procedureIndex(undefined, '2612', 'KPAE').count, undefined)
  assert.equal(procedureIndex([], '2612', 'KPAE').count, 0)
  for (const cycle of ['2612', '2613']) {
    const wa = JSON.parse(unpack(readFileSync('public/aero/' + cycle + '/WA.bin')))
    const ref = procedureIndex(wa.KPAE.plates, cycle, 'KPAE')
    assert.equal(ref.byEnd.get('34L')?.[0][2], '00142R34L.PDF')
    assert.equal(ref.byEnd.get('34R'), undefined)
    assert.equal(ref.byEnd.get('16R')?.length, 5)
    assert.equal(ref.unassigned.length, cycle === '2612' ? 1 : 0)
    const port = procedureIndex(wa['0S9'].plates, cycle, '0S9')
    assert.equal(port.byEnd.size, 0)
    assert.equal(port.unassigned.length, 1)
  }
})

test('R10/R30: prior airport response metadata and row issues cannot enter another draft', () => {
  const data = record([{}])
  const other = { ...flight, alternate: undefined }
  const result = queryState({ data }, flightScope(other), now)
  assert.equal(result.data, undefined)
  assert.equal(result.records.length, 0)
  assert.match(result.label, /changed/)
  const report = study(
    other,
    { noticeFeed: { data }, now, currentWx: emptyWx(), rawWx: emptyWx(), status: {}, tfrDetails: {} },
    [],
  )
  const row = report.rows.find((r) => r.key === 'manual')!
  assert.equal(row.missing, true)
  assert.equal(row.raw, '')
  assert.doesNotMatch(row.source, /Simulation/)
  assert.throws(() => readScope({ ...airportScope(a, now), alternate: 'KSEA' }))
  const failure = queryState({ error: 'No source. Coverage unknown.' }, scope, now)
  assert.equal(failure.label, 'Coverage unknown · No source.')
})
test('R12: retain a cancellation linked through a replacement that omits the runway', () => {
  const r = record([
    mock[0],
    feature('QA-B', 'SIMULATION CHANGES', { type: 'R', replacesId: 'QA-R', issued: '2026-12-20T18:05:00Z' }),
    feature('QA-D', 'SIMULATION CANCELLED', { type: 'C', cancelsId: 'QA-B', issued: '2026-12-20T18:06:00Z' }),
  ])
  const links = linkedNotices(r.notices, { airport: a, ends: ['16R'] }, now)
  assert.deepEqual(links.map((x) => x.n.id).sort(), ['QA-B', 'QA-D', 'QA-R'])
  assert.equal(links.filter((x) => x.current).length, 0)
})

import { activeScope } from '../app/noticeQuery'
test('R09/R12 • SUA name matches retain changes and isolate named sections', () => {
  const changes = record([
    feature('AREA', 'SIMULATION W237A', { keyword: 'AIRSPACE' }),
    feature('AREA2', 'SIMULATION W-237AB', { keyword: 'AIRSPACE' }),
    feature('AREA3', 'SIMULATION Olympic MOA', { keyword: 'AIRSPACE' }),
    feature('AREA4', 'SIMULATION CANCEL', { type: 'C', cancelsId: 'AREA' }),
  ])
  const items = (sua: string) => linkedNotices(changes.notices, { sua }, now)
  assert.deepEqual(
    items('W-237A')
      .map((x) => x.n.id)
      .sort(),
    ['AREA', 'AREA4'],
  )
  assert.ok(items('W-237A').every((x) => !x.current))
  assert.deepEqual(
    items('OLYMPIC MOA').map((x) => x.n.id),
    ['AREA3'],
  )
  assert.equal(items('').length, 0)
  assert.deepEqual(activeScope(flight.route), flightScope({ ...flight, alternate: undefined }))
  assert.equal(activeScope({ ...flight.route, departure: undefined }), undefined)
  assert.equal(activeScope({ ...flight.route, pts: [flight.route.pts[0]] }), undefined)
})

test('R10: a scoped export requires an exact query. An outstanding page or error invalidates empty coverage', () => {
  const file = feed()
  assert.equal(normalizeFeed(file, scope, now, true).complete, true)
  const broad = { region: 'CONUS', from: scope.from, to: scope.to }
  assert.equal(normalizeFeed(feed([], { ...broad, query: undefined }), scope, now, true).complete, true)
  assert.throws(() =>
    normalizeFeed(feed([], { ...broad, query: { ...scope, alternate: 'KJFK' } }), scope, now, true),
  )
  assert.throws(() => normalizeFeed(feed([], { query: undefined }), scope, now, true))
  assert.throws(() => normalizeFeed(feed([], { ...broad, query: undefined }), scope, now))
  for (const extra of [
    { next: 'example' },
    { links: [{ rel: 'next', href: 'more' }] },
    { error: 'partial' },
    { errors: ['failure'] },
    { links: { next: 'another' } },
    { truncated: true },
    { nextPageToken: 'more' },
    { hasMore: true },
    { coverage: { ...file.coverage, next: 'more' } },
  ]) {
    const page = normalizeFeed({ ...file, ...extra }, scope, now, true)
    assert.equal(page.complete, false)
    assert.doesNotMatch(
      queryState({ data: queryRecords(page, cat.indexed, now) }, scope, now).label,
      /0 provider/,
    )
  }
})

test('R10: the documented adapter example decodes with the route and cannot imply complete coverage', () => {
  const doc = readFileSync('docs/Study-sources.md', 'utf8')
  const [request, response] = Array.from(doc.matchAll(/```json\s*([\s\S]*?)```/g), (m) => JSON.parse(m[1]))
  assert.deepEqual(readScope(request), flightScope(flight))
  for (const file of [true, false]) {
    const page = normalizeFeed(response, request, now, file)
    const data = queryRecords(page, cat.indexed, now)
    assert.equal(data.notices.length, 1)
    assert.equal(data.notices[0].station, 'KPAE')
    assert.equal(data.issues.length, 0)
    assert.equal(queryState({ data }, request, now).complete, false)
  }
})
