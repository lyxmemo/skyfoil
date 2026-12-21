import assert from 'node:assert/strict'
import test from 'node:test'
import { Catalog, unpack, toWay, pointWay } from '../app/core'
import { readFileSync } from 'node:fs'
import { noticeFile } from '../app/notamFile'
import { readFootprint } from '../app/noticeGeometry'
import {
  assessNotices,
  study,
  matchNotice,
  supersessions,
  validNotice,
  validSummary,
  type Flight,
} from '../app/flights'
import { emptyWx } from '../app/weather'
const cat = new Catalog(async (k) => JSON.parse(unpack(readFileSync('public/aero/2612/' + k + '.bin'))))
await cat.base()
const field = (k: string) => toWay(cat.indexed.get(k)!)
const p = pointWay({ lat: 48.038, lon: -122.403 })
const now = Date.parse('2026-12-20T19:30Z')
const start = Date.parse('2026-12-20T21:00Z'),
  end = start + 47 * 60000
const pts = [field('KPAE'), p, field('0S9'), field('S18')]
const f: Flight = {
  key: 'QA',
  cycle: '2612',
  version: 'G',
  title: 'QA',
  updated: now,
  rules: 'VFR',
  withdrawn: false,
  watch: false,
  buffer: 1,
  alternate: field('KSEA'),
  route: { speed: 120, burn: 9, alt: 5500, pts, departure: '2026-12-20T21:00' },
}
function note(id: string, geometry: unknown = null, patch = {}) {
  const notam = {
    id,
    number: id,
    type: 'N',
    keyword: 'AIRSPACE',
    location: 'ZZTEST',
    issued: '2026-12-20T19:00:00Z',
    effectiveStart: '2026-12-20T20:50:00Z',
    effectiveEnd: '2026-12-20T23:50:00Z',
    text: 'QA simulation ' + id,
    ...patch,
  }
  const [row] = noticeFile(
    JSON.stringify({ type: 'Feature', geometry, properties: { coreNOTAMData: { notam } } }),
    'QA',
    cat.indexed,
    now,
  )
  assert.equal(row.issue, undefined)
  assert.ok(row.note && validNotice(row.note))
  return row.note
}
const box = (x: number, y: number, w: number) => [
  [x - w, y - w],
  [x + w, y - w],
  [x + w, y + w],
  [x - w, y + w],
  [x - w, y - w],
]
const polygon = { type: 'Polygon', coordinates: [box(p.lon, p.lat, 0.04)] }
const line = [
  [p.lon, 47.5],
  [p.lon, 48.5],
]
test('R11 T26: ZZTEST resolves on geometry, not pinning, and missing locations stay visible', () => {
  const docs = [
    note('PT', { type: 'Point', coordinates: [p.lon, p.lat] }),
    note('POLY', polygon),
    note('ZZ'),
    note('NO', null, { location: '' }),
    note('FAIL', { type: 'Polygon', coordinates: [] }),
  ]
  const summary = study(f, { now, status: {}, tfrDetails: {}, rawWx: emptyWx(), currentWx: emptyWx() }, docs)
  assert.ok(validSummary(summary))
  assert.equal(docs[1].file?.geometry, JSON.stringify(polygon))
  assert.equal(docs[1].file?.position, 'Supplied area')
  for (const n of docs) {
    assert.equal(n.pinned, false)
    assert.equal(
      summary.rows.find((r) => r.raw === n.raw)?.area,
      ['PT', 'POLY'].includes(n.id) ? 'En route' : 'Coverage',
    )
  }
  const a = assessNotices(docs, f, start, end)
  assert.deepEqual([a.imported, a.matched, a.excluded, a.review], [5, 2, 0, 3])
  assert.ok(a.assessments.slice(2).every((e) => e.reason))
})
test('R11: crossing edges without vertices, multipart geometry, invalid rings and complete holes', () => {
  for (const geometry of [
    { type: 'LineString', coordinates: line },
    {
      type: 'MultiLineString',
      coordinates: [
        [
          [0, 1],
          [1, 1],
        ],
        line,
      ],
    },
    {
      type: 'MultiPoint',
      coordinates: [
        [0, 1],
        [p.lon, p.lat],
      ],
    },
    { type: 'MultiPolygon', coordinates: [[box(20, 20, 1)], polygon.coordinates] },
    { type: 'GeometryCollection', geometries: [polygon] },
  ])
    assert.equal(matchNotice(note('MULTI', geometry), f).area, 'En route')
  const hole = note(
    'RING',
    { type: 'Polygon', coordinates: [box(-123, 48, 3), box(-123, 48, 2)] },
    { location: '' },
  )
  const detail = assessNotices([hole], f, start, end)
  assert.equal(detail.excluded, 1)
  assert.equal(detail.assessments[0].match.area, undefined)
  for (const geometry of [
    {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [2, 2],
          [2, 0],
          [0, 2],
          [0, 0],
        ],
      ],
    },
    { type: 'Polygon', coordinates: [box(0, 0, 5), box(7, 7, 1)] },
    {
      type: 'Polygon',
      coordinates: [
        [
          [1, 1],
          [2, 2],
          [3, 1],
        ],
      ],
    },
    { type: 'LineString', coordinates: [] },
    { type: 'Bad' },
  ]) {
    assert.ok(readFootprint(geometry).issue)
    const invalid = note('BAD', geometry)
    assert.equal(invalid.file?.geometry, JSON.stringify(geometry))
    assert.equal(assessNotices([invalid], f, start, end).review, 1)
  }
})
test('R11 R12: alias correlation, effective periods, explicit same-source cancellation and replacement', () => {
  for (const [id, role] of [
    ['PAE', 'Departure'],
    ['KPAE', 'Departure'],
    ['0S9', 'En route'],
    ['S18', 'Destination'],
    ['SEA', 'Alternate'],
  ]) {
    const doc = note('FIRST', null, { keyword: 'RWY', location: id })
    assert.equal(matchNotice(doc, f).area, role)
    const cancel = note('SECOND', null, { location: id, type: 'C', cancelsId: 'FIRST' })
    const replace = note('THIRD', null, { location: id, type: 'R', replacesId: 'FIRST' })
    assert.equal(supersessions([doc, cancel], start).get(doc), cancel)
    assert.equal(supersessions([doc, replace], start).get(doc), replace)
    assert.equal(supersessions([doc, replace], now).size, 0)
    assert.equal(supersessions([doc, { ...cancel, source: 'Different' }], start).size, 0)
    assert.equal(supersessions([doc, { ...doc, key: 'conflict' }, cancel], start).size, 0)
    assert.equal(assessNotices([doc], f, start, end).matched, 1)
    assert.equal(assessNotices([doc], f, start - 4 * 3600000, start - 3 * 3600000).excluded, 1)
    assert.equal(assessNotices([doc, cancel], f, start, end).excluded, 1)
  }
})

test('R11: line interiors and polygon boundaries at an off-route alternate survive the route filter', () => {
  const { lat, lon } = f.alternate!
  const crossing = note(
    'ALT',
    {
      type: 'LineString',
      coordinates: [
        [lon - 3, lat],
        [lon + 3, lat],
      ],
    },
    { location: '' },
  )
  const edge = note('EDGE', { type: 'Polygon', coordinates: [box(lon - 0.125, lat, 0.125)] }, { location: '' })
  const near = note(
    'NEAR',
    {
      type: 'MultiLineString',
      coordinates: [
        [
          [lon - 1, lat + 0.01],
          [lon + 1, lat + 0.01],
        ],
      ],
    },
    { location: '' },
  )
  const hole = note(
    'HOLE',
    { type: 'Polygon', coordinates: [box(lon, lat, 0.13), box(lon, lat, 0.02)] },
    { location: '' },
  )
  const away = note(
    'AWAY',
    {
      type: 'LineString',
      coordinates: [
        [lon - 1, lat - 0.1],
        [lon + 1, lat - 0.1],
      ],
    },
    { location: '' },
  )
  const result = assessNotices([crossing, edge, near, hole, away], f, start, end)
  assert.deepEqual(
    result.assessments.map((r) => r.match.area),
    ['Alternate', 'Alternate', 'Alternate', undefined, undefined],
  )
  assert.equal(result.excluded, 2)
  assert.equal(assessNotices([crossing], { ...f, alternate: undefined }, start, end).matched, 0)
})
