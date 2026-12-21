import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unpack, coords, type Airport } from '../app/core'
import {
  facilityMatch,
  fieldService,
  towerHours,
  latestPrices,
  priceState,
  type Provider,
  type FieldInfo,
  type Price,
} from '../app/fields'
import { validItem } from '../app/library'

for (const id of ['2612', '2613'])
  test('AP02/04 ' + id + ': tower filters are complements for every access and facility category', () => {
    const read = (k: string) => JSON.parse(unpack(readFileSync('public/aero/' + id + '/' + k + '.bin')))
    const a: Airport[] = read('airports')
    const details: Record<string, FieldInfo> = read('services')
    assert.equal(a.length, Object.keys(details).length)
    assert.equal(a.filter((x) => x.pub && x.kind === 'A').length, id === '2612' ? 4402 : 4401)
    assert.equal(a.filter((x) => !x.pub && !x.tw && x.kind === 'A').length, id === '2612' ? 7431 : 7423)
    for (const access of ['', 'public', 'private'])
      for (const kind of ['', 'A', 'H', 'C', 'G', 'U', 'B']) {
        const n = (tower: string) => a.filter((p) => facilityMatch(p, { access, kind, tower })).length
        assert.equal(n('yes') + n('no'), n(''))
      }
    assert.ok(a.filter((x) => x.pub && details[x.id].manager).length > 4000)
    assert.ok(a.filter((x) => !x.pub).every((x) => !details[x.id].manager))
    assert.ok(fieldService(details.KPAO, '100LL'))
    assert.ok(details.KSFO.remarks.length > 0)
  })
test('AP03: raw local hours, missing values and DMS carry', () => {
  assert.equal(towerHours('24'), '24 hours')
  assert.match(towerHours('0700-2100'), /local time/)
  assert.match(towerHours(''), /unknown/)
  assert.equal(coords({ lat: 47.9999999, lon: -121.9999999 }, 4, true), '48°00′00″N  122°00′00″W')
})
test('AP04/05: explicit service absence, no quote, retail, contract, future, expired and source dates', () => {
  const t = Date.now(),
    q: Price = {
      grade: '100LL',
      price: 6.7,
      unit: 'US gal',
      currency: 'USD',
      kind: 'Retail',
      tax: 'Unknown',
      observed: t,
      expires: t + 3600000,
    }
  const p: Provider = {
    key: 'p',
    name: 'Fixture',
    airport: 'KPAO',
    checked: t,
    source: 'local test',
    offer: ['100LL'],
    absent: [],
    contact: '',
    hours: '',
    quote: q,
  }
  assert.equal(validItem('provider/p', p), true)
  assert.equal(validItem('provider/p', { ...p, absent: ['100LL'] }), false)
  assert.equal(validItem('provider/p', { ...p, quote: { ...q, expires: t } }), false)
  assert.equal(priceState(undefined, t), 'No quote')
  assert.equal(priceState(q, t - 1), 'Future date')
  assert.equal(priceState(q, q.expires), 'Expired')
  assert.equal(priceState({ ...q, kind: 'Contract' }, t), 'Contract')
  assert.equal(latestPrices([p], t, 'Jet A').size, 0)
  assert.equal(latestPrices([p], q.expires, '100LL').size, 0)
  assert.equal(
    latestPrices([p, { ...p, quote: { ...q, price: 4, kind: 'Contract' } }], t, '100LL').get('KPAO')?.quote
      ?.price,
    6.7,
  )
})

import { diagramEnds, surfaceKind, surfaceSummary } from '../app/fields'
import type { Details } from '../app/core'
for (const id of ['2612', '2613'])
  test('AP07 ' + id + ': separate helipads, single records and missing runway endpoints', () => {
    const rows = (st: string, key: string) =>
      (JSON.parse(unpack(readFileSync('public/aero/' + id + '/' + st + '.bin')))[key] as Details).r
    const salina = rows('KS', 'KSLN')
    assert.deepEqual(surfaceSummary(salina), {
      label: 'Runways',
      count: 4,
      extra: '6 helipads',
      longest: 12301,
      totals: '4 runways · 6 helipads',
      missing: [],
    })
    assert.equal(surfaceSummary(rows('IL', 'KORD')).totals, '8 runways · 1 helipad · 1 other record')
    assert.equal(surfaceSummary(rows('CA', '64CL')).label, 'Helipads')
    assert.equal(surfaceSummary(rows('CO', 'KASE')).count, 1)
    const r = salina[0]
    assert.equal(surfaceKind(r), 'Runway')
    assert.equal(diagramEnds(r).length, 2)
    assert.equal(diagramEnds(salina[4]).length, 1)
    for (const ends of [[r.ends[0]], [r.ends[0], r.ends[0]], []])
      assert.deepEqual(surfaceSummary([{ ...r, ends }]).missing, [r.id])
  })
