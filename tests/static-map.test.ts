import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapUrl } from '../app/chartLookup'
import { queryMap } from '../map-api'
import { staticQuery, MapFiles } from '../app/pages/mapData'
import { recordKey } from '../app/chartObjects'

const dataDir = join(process.cwd(), '.cache/pages')
const skip =
  !['lookup/manifest.json', 'lookup/meta/areas.bin'].every((k) => existsSync(join(dataDir, k))) ||
  !existsSync('local-charts/printed.sqlite')
const royal = { lat: 46.898359, lon: -119.618989, sheet: 'Seattle_SEC' }
function setup(t: import('node:test').TestContext) {
  let reads = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const { pathname } = new URL(url, 'https://test.invalid')
    assert.match(pathname, /^\/lookup\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)?\.(bin|json)$/)
    reads++
    return new Response(readFileSync(join(dataDir, pathname)))
  })
  const cache = new MapFiles()
  const compare = async (args: Parameters<typeof mapUrl>, strict = true) => {
    const url = new URL(mapUrl(...args), 'https://test.invalid')
    const expected = structuredClone(queryMap(url))
    const actual = await staticQuery(url, undefined, cache)
    const context = String(url)
    assert.deepEqual(actual.errors, [], context)
    assert.deepEqual(expected.errors, [], context)
    for (const k of ['names', 'print', 'dof'] as const) {
      if (strict) assert.equal(actual[k].count, expected[k].count, context + ' ' + k + ' count')
      const got = actual[k].items.map(recordKey)
      const want = expected[k].items.map(recordKey)
      if (strict || got[0] !== want[0]) assert.deepEqual(got, want, context + ' ' + k + ' result')
      if (strict) assert.deepEqual(actual[k].items, expected[k].items, context + ' ' + k + ' content')
    }
  }
  return { compare, reads: () => reads }
}
test('Static map lookups agree with the local chart index for both editions', { skip }, async (t) => {
  const { compare, reads } = setup(t)
  for (const ed of ['2612', '2613']) {
    const p = { ...royal, ed }
    for (const [x, y] of [
      [11836, 5646],
      [12002, 5957],
      [11194, 5152],
      [10638, 5441],
      [11064, 5441],
      [7398, 3102],
      [11762, 5898],
    ]) {
      await compare(['pixel', { ...p, x, y }])
      await compare(['block', { ...p, x, y }])
    }
    for (const q of ['KPAE', 'KJFK', '0S9', 'n:ELN:VOR/DME:WA', 'f:FEBUS'])
      await compare(['facility', { q, ed }])
    await compare(['near', { ...p, nm: 12 }])
    await compare(['view', { ...p, nm: 18, limit: 120 }])
    await compare(['near', { ed, lat: 26.892, lon: -81.097, nm: 9 }])
  }
  const already = reads()
  await compare(['block', { ...royal, x: 11836, y: 5646, ed: '2612' }])
  assert.equal(reads(), already)
})
test('Static prefix and category search ranks match representative SQLite results', { skip }, async (t) => {
  const { compare } = setup(t)
  for (const ed of ['2612', '2613']) {
    for (const q of [
      'Royal City WA',
      'GNIS 1512626',
      'OAS 53-115943',
      'Royal City',
      'PRIEST POINT',
      'VOR ELN',
      'VR1350',
      'Pass',
      'Highest',
      'Denver CO',
      'V448',
      'MEF 38',
      'Los Angeles',
      'Obstruction 871',
    ]) {
      await compare(['search', { ...royal, q, ed, limit: 9 }], false)
    }
  }
})
