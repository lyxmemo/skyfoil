import test from 'node:test'
import assert from 'node:assert/strict'
import { Catalog, pointWay } from '../app/core'
import { parsePoints, geoPoints, pointConflict, customMatches, asUserPoint } from '../app/myPoints'
import { review } from '../app/planning'

test('MP09: private WGS84 points, exact route lookup and GeoJSON round trip', () => {
  const cat = new Catalog()
  const p = {
    ...pointWay({ lat: 37, lon: -122 }),
    id: 'BAY_TEST',
    uid: 'sample',
    name: 'My destination',
    note: 'fixture',
  }
  const [q] = parsePoints(JSON.stringify(geoPoints([p])))
  assert.equal(q.id, p.id)
  assert.equal(q.note, p.note)
  assert.equal(q.lat, p.lat)
  assert.equal(q.lon, p.lon)
  assert.ok(q.uid && q.uid !== p.uid)
  assert.match(pointConflict(q, [p], cat), /library/)
  assert.equal(pointConflict(q, [], cat), '')
  assert.equal(asUserPoint(q), q)
  assert.equal(customMatches([p], 'destination')[0], p)
  assert.equal(review(cat, 'bay_test', {}, [], 0, false, [p]).points?.[0], p)
  assert.match(pointConflict({ ...q, id: 'V25' }, [], cat), /airway/)
  assert.match(pointConflict({ ...q, lat: 64 }, [], cat), /Outside/)
})
test('MP09: invalid geometries, missing coordinates and unconverted projections cannot be silently imported', () => {
  const f = geoPoints([pointWay({ lat: 39, lon: -105 })])
  assert.throws(
    () => parsePoints(JSON.stringify({ ...f, crs: { properties: { name: 'EPSG:3857' } } })),
    /Reproject/,
  )
  assert.throws(
    () =>
      parsePoints(
        JSON.stringify({
          ...f,
          features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }],
        }),
      ),
    /Point/,
  )
  assert.throws(() => parsePoints('{"type":"FeatureCollection","features":[]}'), /FeatureCollection/)
})

import { privateEditSource } from '../app/myPoints'
import { coordinateText, nudgeCoordinate, readDecimalPair } from '../app/coordinates'
test('R06 T17: edit the current library position when a route still holds an older copy', () => {
  const original = { ...pointWay({ lat: 48.0381, lon: -122.403 }), uid: 'UID', id: 'QAFLAG', name: 'Test' }
  const library = { ...original, lat: 48.06, note: 'Latest name and position' }
  const record = privateEditSource(original, [library])
  assert.equal(record.record, library)
  assert.ok(record.differs)
  assert.equal(record.fields?.note, library.note)
  assert.deepEqual(coordinateText(record.position), ['48.06', '-122.403'])
  const p = readDecimalPair(['48.0601', '-122.403']).point!
  const next = { ...library, lat: p.lat, lon: p.lon }
  assert.equal(privateEditSource(next, [next]).differs, false)
  assert.equal(privateEditSource(original, []).record, undefined)
  assert.equal(privateEditSource(pointWay(original), [library]).record, undefined)
  assert.equal(library.lat, 48.06)
  assert.equal(original.lat, 48.0381)
})
test('R06: signed decimal edits preserve the untouched axis and reject extra coordinate pairs and out-of-map input', () => {
  const before = { lat: 48.038123456789, lon: -122.403 }
  const [lat, lon] = coordinateText(before)
  assert.equal(readDecimalPair([lat, nudgeCoordinate(lon, true, false)]).point?.lat, before.lat)
  assert.equal(readDecimalPair([lat, nudgeCoordinate(lon, false, true)]).point?.lon, -122.404)
  assert.equal(nudgeCoordinate(nudgeCoordinate(lat, true, false), false, false), lat)
  for (const [x, y] of [
    ['', lon],
    ['47,-122', lon],
    ['1e2', lon],
    ['53.01', lon],
    ['48', '122.4'],
    ['49', '-132.001'],
    ['48', '--122'],
  ]) {
    const { point, error } = readDecimalPair([x, y])
    assert.equal(point, undefined)
    assert.ok(error)
  }
  assert.equal(nudgeCoordinate('1e2', true, true), '1e2')
})
