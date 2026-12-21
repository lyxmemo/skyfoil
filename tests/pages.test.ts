import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

// Model the Vite replacement, before evaluating a single application import.
Object.assign(globalThis, { __SKYFOIL_BASE__: '/skyfoil/' })
const { siteUrl, pages, localFeed } = await import('../app/hosting')
const { defaultFilters, Catalog } = await import('../app/core')
const { atlasById, tileUrl, pageTiles } = await import('../app/atlas')
const { tileParts } = await import('../app/pages/sheetData')
const { overviewUrl } = await import('../app/SectionalOverview')
const { plateURL, packagedPlate } = await import('../app/plateIndex')
const { stationBulletin, stationForecast, reports, timestamps, advisories } = await import(
  '../app/pages/weather'
)
const { obs, emptyWx } = await import('../app/weather')
const { currentWeather } = await import('../app/freshness')
const { areaObstacles, MapFiles } = await import('../app/pages/mapData')

test('Project hosting keeps directory, fonts, overview and plate requests below the project path', async (t) => {
  assert.equal(pages, true)
  assert.equal(siteUrl('/fonts/inter.woff2'), '/skyfoil/fonts/inter.woff2')
  assert.match(overviewUrl(7, 19, 43), /^\/skyfoil\/sectional\/\d{4}-\d\d-\d\d\/7-19-43.webp$/)
  assert.equal(defaultFilters.tfr, false)
  assert.ok(localFeed('notices') && localFeed('tfr') && !localFeed('tracks'))
  assert.ok(packagedPlate('00026IL8L.PDF', '2612'))
  assert.equal(plateURL(['IAP', 'ILS', '00026IL8L.PDF'], '2612'), '/skyfoil/plates/2612/00026IL8L.PDF')
  assert.equal(
    plateURL(['APD', 'Diagram', '00582AD.PDF'], '2612'),
    'https://aeronav.faa.gov/d-tpp/2612/00582AD.PDF',
  )
  assert.throws(() => plateURL(['APD', 'Diagram', '../../foo.PDF'], '2612'))
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /^\/skyfoil\/aero\/261[23]\/\w+\.bin$/)
    return new Response(readFileSync('public/' + url.slice('/skyfoil/'.length)))
  })
  const cat = new Catalog()
  await cat.base()
  await cat.add('fixes')
  assert.ok(cat.indexed.get('KPAE') && cat.indexed.get('0S9'))
  assert.ok(cat.fixes.some((f) => f.id === 'VPSLC'))
})
test('Web chart addressing preserves coverage, tile edges, edition and lossless patch selection for all sheets', () => {
  for (const [id, page] of atlasById) {
    const sheet = page.sheet
    for (const ed of ['2612', '2613'] as const)
      for (const level of [1, 4, 16] as const) {
        const tiles = pageTiles(sheet, level, [0, 0, ...sheet.size], ed)
        const [width, height] = sheet.size
        assert.equal(
          tiles.reduce((n, t) => n + t.w * t.h, 0),
          width * height,
        )
        for (const [i, tile] of tiles.entries()) {
          assert.equal(tile.i, i)
          assert.ok(tile.url.startsWith('/skyfoil/sheets/' + id + '/' + level + '-' + i + '-'))
          assert.ok(tile.w <= (level === 1 ? 1024 : 512 * level))
          assert.equal(tile.url.endsWith('#2612'), level === 1 && ed === '2612')
          if (level !== 1) assert.ok(tile.url.includes(ed === '2612' ? '-a.avif' : '-b.avif'))
        }
      }
    const url = tileUrl(sheet, 1, 2, '2612')
    const base = url.split('#')[0]
    assert.deepEqual(tileParts(url, { [id]: 'bba' }), [base.replace('-b.avif', '-a.avif')])
    assert.deepEqual(tileParts(url, { [id]: 'bbb' }), [base])
    assert.deepEqual(tileParts(url, { [id]: 'bbp' }), [base, base.replace('-b.avif', '-p.webp')])
    assert.throws(() => tileParts(url, {}))
  }
  assert.equal(atlasById.size, 68)
})
test('METAR decoding keeps K-prefixed local stations, multiple cloud groups, wind semantics and observation age', () => {
  const ms = Date.parse('2026-12-21T19:53Z')
  const attributes = {
    station_id: 'K0S9',
    observation_time: ms,
    latitude: 48.053,
    longitude: -122.81,
    winddir: 0,
    wind_speed_kt: 4,
    visibility_statute_mi: '10+',
    sky_cover: 'SCT',
    cloud_base_ft_agl: 1200,
    sky_cover_1: 'BKN',
    cloud_base_ft_agl_1: '3300',
    sky_cover_2: 'OVC',
    cloud_base_ft_agl_2: '7000',
    flight_category: 'VFR',
    raw_text: 'METAR K0S9 211953Z VRB04KT 10SM SCT012 BKN033 OVC070 05/02 A2972',
  }
  const metar = reports([
    { attributes },
    { attributes: { ...attributes, observation_time: ms - 1, raw_text: 'OLDER' } },
  ])
  const field = { id: '0S9', lat: 48.053, lon: -122.811 }
  const w = obs(field, { ...emptyWx(), metar }, ms + 1)
  assert.equal(w?.id, 'K0S9')
  assert.equal(w?.dir, null)
  assert.equal(w?.ceil, 3300)
  assert.equal(w?.clouds.length, 3)
  assert.equal(obs(field, { ...emptyWx(), metar }, ms + 5400000), undefined)
})
test('NWS bulletins require an exact station, a plausible issue date and valid hour range across New Year', async (t) => {
  const item = {
    issuanceTime: '2026-12-31T23:45:00Z',
    productCode: 'TAF',
    productText:
      'FTUS46 KSEW 312345\nTAFSEA\nTAF AMD\nKSEA 312345Z 0100/0206 05007KT P6SM SCT040\n FM010200 10012KT 5SM BR BKN035=\n',
  }
  const value = stationBulletin('KSEA', item)!
  assert.equal(value.id, 'KSEA')
  assert.equal(value.from, Date.parse('2027-01-01T00:00Z'))
  assert.equal(value.to, Date.parse('2027-01-02T06:00Z'))
  assert.ok(!value.raw.includes('FTUS'))
  assert.equal(stationBulletin('KPAE', item), undefined)
  for (const tail of ['CNL', 'NIL'])
    assert.equal(stationBulletin('KSEA', { ...item, productText: item.productText + ' ' + tail }), undefined)
  assert.equal(
    stationBulletin('KSEA', { ...item, productText: item.productText.replace('0206', '0225') }),
    undefined,
  )
  const at = value.from + 3600000
  const current = { ...emptyWx(), taf: { KSEA: { ...value, received: at } } }
  const offline = { taf: { busy: false, error: true, time: 0 } }
  assert.equal(currentWeather(current, offline, at).taf.KSEA?.id, 'KSEA')
  assert.equal(currentWeather(current, offline, at + 21 * 60000).taf.KSEA, undefined)
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('non-ICAO input must not leave the browser')
  })
  assert.equal(await stationForecast('PRIVATE POINT', new AbortController().signal), undefined)
})
test('Advisory and MRMS web data retain published times and reject mismatched objects', () => {
  const issue = Date.parse('2026-12-21T17:22Z'),
    valid = Date.parse('2026-12-21T21:00Z')
  const result = advisories(
    [
      {
        attributes: {
          product: 'TANGO',
          objectid: 18,
          hazard: 'TURB-LO',
          severity: 'MOD',
          base: 'SFC',
          top: '180',
          issuetime: issue,
          validtime: valid,
        },
        geometry: {
          rings: [
            [
              [-110, 43],
              [-110, 44],
              [-109, 44],
              [-110, 43],
            ],
          ],
        },
      },
    ],
    'airmet',
  )
  assert.equal(result[0].maxFt, 18000)
  assert.equal(result[0].minFt, 0)
  assert.equal(result[0].forecast, valid)
  assert.equal(result[0].to, valid)
  assert.deepEqual(
    timestamps(
      '<IsTruncated>false</IsTruncated><Key>ProbSevere/20261221/MRMS_PROBSEVERE_20261221_214033.json</Key><Key>ProbSevere/20261220/MRMS_PROBSEVERE_20261221_212200.json</Key>',
      '20261221',
    ),
    ['20261221_214033'],
  )
  assert.throws(() => timestamps('<IsTruncated>true</IsTruncated>', '20261221'))
})
test(
  'Static corridor checks retrieve only regional blocks, without sending coordinates or route fields',
  { skip: !existsSync('.cache/pages/lookup/meta/dof.bin') },
  async (t) => {
    let files = 0
    t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
      const { pathname, search } = new URL(url, 'https://test.invalid')
      assert.match(pathname, /^\/skyfoil\/lookup\/(manifest\.json|(meta\/dof|d\/[0-9]+)\.bin)$/)
      assert.match(search, /^(|\?v=[a-f0-9]{12})$/)
      assert.equal(options?.body, undefined)
      files++
      return new Response(readFileSync(join('.cache/pages', pathname.slice('/skyfoil/'.length))))
    })
    const fields = JSON.parse(gunzipSync(readFileSync('public/aero/2612/airports.bin')).toString()) as {
      lat: number
      lon: number
      id: string
    }[]
    const points = ['KSEA', 'KPAE'].map((id) => fields.find((a) => a.id === id)!)
    const scope = { points, width: 3 }
    const result = await areaObstacles(scope, new AbortController().signal, new MapFiles())
    assert.ok(result.matches > 10)
    assert.equal(result.ignored, 0)
    assert.ok(files >= 3 && files < 15)
    assert.equal(result.modified, undefined)
    assert.ok(result.items.every((r) => r.offset <= scope.width + (r.horizontal || 0) + 1e-6))
    await assert.rejects(areaObstacles(scope, AbortSignal.abort(), new MapFiles()))
  },
)

test('Web airport cards identify supplemental forecasts, local-only feeds and direct FAA checks', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { FullWeather } = await import('../app/AirportCard')
  const { TfrList } = await import('../app/WeatherTools')
  const { NoticeQuery } = await import('../app/NoticeEvidence')
  const { airportScope } = await import('../app/noticeQuery')
  const { forecastAt } = await import('../app/weather')
  const read = (k: string) => JSON.parse(gunzipSync(readFileSync('public/aero/2612/' + k + '.bin')).toString())
  const cat = new Catalog(async (key) => read(key))
  await cat.base()
  const a = cat.indexed.get('KSEA')!,
    d = read('WA').KSEA
  const time = Date.parse('2026-12-21T23:00Z')
  const report = stationBulletin('KSEA', {
    productCode: 'TAF',
    issuanceTime: '2026-12-21T19:26Z',
    productText: 'TAF AMD\nKSEA 211926Z 2119/2224 29010G20KT P6SM SCT015 BKN025=',
  })!
  const rawWx = emptyWx()
  rawWx.taf.KSEA = { ...report, received: time }
  const status = { metar: { busy: false, time, error: false }, taf: { busy: false, time: 0, error: true } }
  const wx = currentWeather(rawWx, status, time)
  const m = {
    cat,
    wx,
    rawWx,
    status,
    now: time,
    prefs: {},
    stationCheck: { id: 'KSEA', status: 'ready', time, taf: report },
    noticeFeed: {},
    library: { heads: new Map(), all: () => [] },
    route: { pts: [], speed: 120, burn: 9, alt: 5500 },
    online: true,
  } as unknown as import('../app/model').Model
  const panel = renderToStaticMarkup(createElement(FullWeather, { m, a, d, t: forecastAt(a, wx) }))
  assert.match(panel, /NWS · KSEA/)
  assert.match(panel, /29010G20KT/)
  assert.doesNotMatch(panel, /Check public D-ATIS|Check keyed feed|No TAF in the latest feed|TAF · Unavailable/)
  const tfr = renderToStaticMarkup(createElement(TfrList, { m, term: '', query: () => {} }))
  assert.match(tfr, /TFR coverage is unchecked/)
  assert.match(tfr, /https:\/\/tfr.faa.gov\//)
  assert.doesNotMatch(tfr, /Retry|0 notices/)
  const notices = renderToStaticMarkup(createElement(NoticeQuery, { m, scope: airportScope(a, time) }))
  assert.match(notices, /FAA NOTAM Search/)
  assert.doesNotMatch(notices, /Check configured source/)
})
