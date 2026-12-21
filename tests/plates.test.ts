import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { plateMatch, plateTerms, plateURL } from '../app/plateIndex'
import { type Plate } from '../app/core'
import { validFile, getPlate } from '../plate-api'

for (const id of ['2612', '2613']) {
  const db = JSON.parse(gunzipSync(readFileSync('public/aero/' + id + '/plates.bin')).toString()) as Record<
    string,
    Plate[]
  >
  test(
    'CH01: ' +
      id +
      ' every shorthand chart matches each real runway, rejects wrong parallels and is counted once',
    () => {
      const charts = Object.values(db)
        .flat()
        .filter(([, n]) => /\d+[LRC]\/[LRC]/.test(n))
      assert.equal(charts.length, 20)
      for (const p of charts) {
        const [, n, first, last] = p[1].match(/(\d+)([LRC])\/([LRC])/)!
        for (const letter of [first, last]) {
          assert.ok(plateMatch(p, plateTerms(n + letter)))
          assert.ok(plateMatch(p, plateTerms('runway ' + Number(n) + letter)))
          assert.ok(plateMatch(p, plateTerms('RWY' + n + letter)))
        }
        assert.ok(!plateMatch(p, plateTerms(n + 'C')))
        assert.ok(!plateMatch(p, plateTerms('04R')))
        assert.equal([p].filter((x) => plateMatch(x, plateTerms(n + first + ' ' + n + last))).length, 1)
      }
      const list = db.KSFO
      for (const q of ['28R', '28L', 'ksfo tipp 28r'])
        assert.equal(
          list.filter((p) => plateMatch(p, plateTerms(q), 'KSFO') && p[1].includes('TIPP TOE')).length,
          1,
        )
      assert.ok(plateMatch(['IAP', 'VOR RWY 03R', 'file'], plateTerms('3r')))
      assert.ok(!plateMatch(['IAP', 'VOR RWY 13R', 'file'], plateTerms('3r')))
      assert.ok(plateMatch(['IAP', 'ILS OR LOC RWY 27', 'file'], plateTerms('ils 27')))
    },
  )
}
test('CH02: only known directory PDFs from the active cycle can be requested, reject wrong bodies', async () => {
  const file = '00375TIPPTOE_VIS28LR.PDF',
    now = Date.parse('2026-12-11T17:00Z')
  const query = (p: string) => new URLSearchParams(p)
  const good = new URL(plateURL(['IAP', 'TIPP TOE', file], '2612'), 'http://localhost').searchParams
  assert.equal(validFile(good, now), 'https://aeronav.faa.gov/d-tpp/2612/' + file)
  for (const params of [
    'cycle=2612&file=Missing.PDF',
    'cycle=2612&file=../' + file,
    'cycle=2612&file=' + file + '&file=' + file,
    'cycle=2612&file=' + file + '&url=other',
    'cycle=2613&file=' + file,
  ])
    assert.equal(validFile(query(params), now), undefined)
  assert.equal(validFile(good, Date.parse('2026-12-24T09:01Z')), undefined)
  const old = globalThis.fetch
  try {
    for (const [body, status] of [
      ['<html>Offline', 502],
      ['%PDF-1.4', 502],
      ['%PDF-1.7\n1 0\n%%EOF', 200],
    ] as const) {
      globalThis.fetch = async () => new Response(body, { headers: { 'Content-Type': 'application/pdf' } })
      assert.equal((await getPlate(good, undefined, now)).status, status)
    }
  } finally {
    globalThis.fetch = old
  }
})

import {
  overlayReason,
  overlayCount,
  cropExtent,
  calibrations,
  pageCoord,
  canPlace,
  planRegion,
  verifiedPlate,
  regionBounds,
} from '../app/planView'
import { worldX, worldY } from '../app/basemap'
import { cycleStart, cycleEnd, cycle } from '../app/core'
import { validPlate, type PlateEntry } from '../app/plateIndex'
test('CH03: reviewed FAA crops, independent control marks and per-edition identity checks', async () => {
  assert.equal(Object.keys(calibrations).length, 23)
  let count = 0
  for (const [file, info] of Object.entries(calibrations)) {
    for (const id of ['2612', '2613']) {
      if (file === '00142VA.PDF' && id === '2613') {
        assert.equal(planRegion(info.airport, file, id), undefined)
        continue
      }
      assert.equal(planRegion(info.airport, file, id), info)
      assert.equal(info.checked[id].length, 64)
    }
    const [w, n, e, s] = info.world
    const [tl, br] = regionBounds(info.world)
    assert.ok(tl.lat > br.lat && tl.lon < br.lon)
    assert.ok(info.controls.length >= 3 && info.residual < 0.01 && info.maxOffset <= 1.5)
    for (const [name, lat, lon, x, y] of info.controls) {
      const u = (worldX(+lon) - w) / (e - w),
        v = (worldY(+lat) - n) / (s - n)
      assert.ok(u > 0 && u < 1 && v > 0 && v < 1, String(name))
      const error = Math.hypot(
        pageCoord(info.poly[0], u, v) - Number(x),
        pageCoord(info.poly[1], u, v) - Number(y),
      )
      assert.ok(error < 1.5, [file, name, error].join(' '))
      count++
    }
  }
  assert.ok(count > 70)
  const p: PlateEntry = {
    airport: 'KPAO',
    cycle: cycle.plateCycle,
    bound: true,
    page: 1,
    plate: ['IAP', 'RNAV (GPS) RWY 31', '09216R31.PDF'],
    notices: ['local'],
  }
  assert.ok(validPlate(p))
  assert.ok(!validPlate({ ...p, notices: [''] }))
  assert.equal(canPlace(p, cycleStart, 1), true)
  assert.equal(canPlace(p, cycleEnd, 1), false)
  assert.equal(canPlace(p, cycleStart, 2), false)
  assert.equal(canPlace({ ...p, airport: 'KSFO' }, cycleStart, 1), false)
  assert.equal(canPlace({ ...p, plate: ['APD', 'Diagram', '00375AD.PDF'] }, cycleStart, 1), false)
  assert.equal(planRegion('KPAO', p.plate[2], '2701'), undefined)
  assert.equal(
    await verifiedPlate(
      new TextEncoder().encode('%PDF-1.4 CHANGED CONTENT'),
      calibrations[p.plate[2]].checked[p.cycle],
    ),
    false,
  )
})
test('R18/19 • Edition-specific IAP counts, named anchors, map clips and expiry', () => {
  for (const id of ['2612', '2613']) {
    const db = JSON.parse(gunzipSync(readFileSync('public/aero/' + id + '/plates.bin')).toString()) as Record<
      string,
      Plate[]
    >
    const list = Object.entries(db).flatMap(([icao, rows]) =>
      rows.filter(([k]) => k === 'IAP').map((plate) => ({ icao, plate })),
    )
    const aligned = list.filter(({ icao, plate }) => planRegion(icao, plate[2], id))
    assert.equal(list.length, id === '2612' ? 10421 : 10407)
    assert.equal(aligned.length, id === '2612' ? 23 : 22)
    for (const [apt, count] of [
      ['KPAE', id === '2612' ? 7 : 6],
      ['0S9', 1],
      ['KSEA', 1],
    ] as const) {
      const charts = aligned.filter((p) => p.icao === apt)
      assert.equal(charts.length, count)
      for (const { plate } of charts) {
        const reg = planRegion(apt, plate[2], id)!
        assert.match(cropExtent(reg.world), /°N .*°W – .*°N .*°W/)
        assert.equal(new Set(reg.controls.map((c) => c[0])).size, reg.controls.length)
        if (apt !== 'KSEA') assert.ok(reg.controls.length >= 4)
      }
      if (id !== cycle.plateCycle) continue
      assert.equal(overlayCount(apt, db[apt], cycleStart).eligible, count)
      assert.equal(overlayCount(apt, db[apt], cycleEnd).eligible, 0)
      assert.equal(overlayCount(apt, db[apt], cycleStart, true).eligible, 0)
      const item = { airport: apt, plate: charts[0].plate, cycle: id }
      assert.match(overlayReason(item, cycleEnd), /expired/)
      assert.match(overlayReason(item, cycleStart, 2), /page 1/)
      assert.match(overlayReason(item, NaN), /clock/)
      assert.match(overlayReason({ ...item, plate: ['IAP', 'Unverified', 'X.PDF'] }, cycleStart), /unverified/)
      assert.match(
        overlayReason({ ...item, plate: ['APD', 'Airport diagram', 'X.PDF'] }, cycleStart),
        /No reviewed/,
      )
    }
  }
})
