import test from 'node:test'
import assert from 'node:assert/strict'
import { ceil, parseMetars, parsePireps } from '../app/weather'
import { altitudeText, readVisibility, readCeiling } from '../app/reportFields'

const kmae = 'SPECI KMAE 200308Z AUTO 15005KT M1/4SM FG VV001 05/04 A3006 RMK AO2 T00500044 FZRANO $'
const fields =
  'raw_text,station_id,observation_time,latitude,longitude,flight_category,sky_cover,cloud_base_ft_agl,vert_vis_ft,visibility_statute_mi'
function sample(token = '001', base = '100', vv = '1', visibility = 'M1/4SM') {
  const raw = kmae.replace('VV001', 'VV' + token).replace('M1/4SM', visibility)
  return parseMetars(
    fields +
      '\n' +
      [raw, 'KMAE', '2026-12-20T03:08Z', '36.96', '-120.1', 'LIFR', 'OVX', base, vv, '0.25'].join(','),
  ).KMAE
}
test('WX01: VV codes use hundreds of feet, including zero, and conflicting fields require review', () => {
  for (const [id, code] of Object.entries({
    KO32: '001',
    KMAE: '001',
    KHJO: '002',
    KSXT: '002',
    KNLC: '002',
    KFAT: '002',
    CYTS: '035',
    KMWN: '000',
  })) {
    const ft = Number(code) * 100
    for (const v of [String(+code), String(ft), '']) assert.equal(sample(code, String(ft), v).ceil, ft, id)
  }
  assert.equal(ceil(sample()), '100 ft')
  assert.equal(ceil(sample('///', '0', '0')), 'Unknown')
  assert.equal(ceil(sample('002', '100', '2')), 'Check report')
  assert.equal(ceil(sample('001', '100', '4')), 'Check report')
  assert.equal(readCeiling('OVC010 RMK VV002', [['OVC', 1000]], null).ceil, 1000)
  assert.equal(
    readCeiling(
      'BKN010 OVC034',
      [
        ['OVC', 3400],
        ['BKN', 1000],
      ],
      null,
    ).ceil,
    1000,
  )
})
test('WX02: visibility qualifiers are retained independently of the reported value', () => {
  assert.equal(sample().vis, '<0.25')
  assert.equal(sample('001', '100', '1', '1/4SM').vis, '0.25')
  assert.deepEqual(readVisibility('10SM', '10'), { qualifier: '', value: 10 })
  assert.deepEqual(readVisibility('P6SM', '6'), { qualifier: '>', value: 6 })
  assert.deepEqual(readVisibility('1 1/2SM', ''), { qualifier: '', value: 1.5 })
  assert.deepEqual(readVisibility('TEST RMK M1/4SM', ''), { qualifier: '', value: null })
})
function pilot(raw: string, tb = '', ic = '', alt = '0', additional = '') {
  return parsePireps(
    'report_type,observation_time,latitude,longitude,altitude_ft_msl,turbulence_intensity,icing_intensity,icing_intensity,raw_text\n' +
      ['PIREP', '2026-12-20T02:09Z', '44', '-121', alt, tb, ic, additional, raw].join(','),
  )[0]
}
test('WX03: independent turbulence and icing, explicit negatives, multiple layers and urgent reports', () => {
  const rdm = pilot(
    'RDM UA /OV RDM/TM 0209/FLUNKN/TP GLF6/SK BKN003-TOPS012/TB CONS LGT-MOD/IC NEG',
    'LGT-MOD',
    'NEG',
  )
  assert.equal(rdm.kind, 'Turbulence · No icing')
  assert.equal(rdm.alt, '')
  const pdx = pilot(
    'PDX UA /OV PDX103005/TM 0300/FLDURD/TP B739/SK OVC020/WX FV06SM -RA/WV 130006KT/TB NEG/IC NEG',
    'NEG',
    'NEG',
  )
  assert.equal(pdx.kind, 'Pilot report · No turbulence · No icing')
  assert.equal(pdx.phase, 'Descending')
  assert.equal(pdx.alt, '')
  const both = pilot('RDM UUA /FL130 /IC MOD RIME /TB SEV')
  assert.equal(both.kind, 'Turbulence · Icing')
  assert.equal(both.urgent, true)
  assert.equal(pilot('TEST /RM IC LGT').icing, 'unknown')
  assert.equal(pilot('TEST', '', 'NEG', '10000', 'MOD').icing, 'mixed')
  assert.equal(pilot('TEST /TB MOD CHOP 220/NEG 230-280').turbulence, 'mixed')
})
test('WX04: raw altitude phases override upstream placeholder zeros without losing actual zero', () => {
  for (const [code, label] of Object.entries({
    DURC: 'Climbing · Altitude unknown',
    DURD: 'Descending · Altitude unknown',
    UNKN: 'Altitude unknown',
    '000': '0 ft MSL',
    '035': '3,500 ft MSL',
  }))
    assert.equal(altitudeText(pilot('TEST /FL' + code + '/TP C172')), label)
  assert.equal(altitudeText(pilot('TEST /FLUNKN /RM DURC')), 'Climbing · Altitude unknown')
  assert.equal(altitudeText(pilot('TEST')), '0 ft MSL')
})

import { currentWeather, feedState, period } from '../app/freshness'
import { emptyWx, parseSigmet, parseTfr, type Status, type Notice } from '../app/weather'
import { advisoryHours, parseGAirmets, filterAdvisories, allAdvisories } from '../app/gairmet'
import { noticeGroups, boundsOf, tfrPhase, parseTfrDetail, detailLink } from '../app/tfr'
import { GET } from '../app/api/briefing/route'
const now = Date.parse('2026-12-20T03:09Z')
test('WX05/06: load, empty success, failures, cached reports and clock bounds are distinct', () => {
  const success = { error: false, busy: false, time: now }
  assert.equal(feedState(undefined, now), 'Loading')
  assert.equal(feedState({ ...success, error: true, time: 0 }, now), 'Unavailable')
  assert.equal(feedState(success, now), 'Ready')
  const failed = { ...success, error: true, failedAt: now + 100 }
  assert.equal(feedState(failed, now + 120), 'Cached')
  assert.equal(feedState(failed, now + 21 * 60000), 'Out of date')
  const wx = emptyWx(),
    status: Status = { metar: failed, taf: success, sigmet: success, pirep: success, radar: success }
  wx.metar.KMAE = sample()
  wx.taf.KMAE = { id: 'KMAE', ms: now - 1000, from: now - 1000, to: now + 3000, raw: 'TAF TEST' }
  wx.pirep = [{ ...pilot('TEST /TB LGT'), time: now + 3000 }]
  wx.radar = [now - 60000, now + 60000]
  assert.equal(currentWeather(wx, status, now).metar.KMAE.ceil, 100)
  assert.equal(currentWeather(wx, status, now).taf.KMAE.raw, 'TAF TEST')
  assert.deepEqual(currentWeather(wx, status, now).pirep, [])
  assert.deepEqual(currentWeather(wx, status, now).radar, [now - 60000])
  assert.equal(currentWeather(wx, status, now + 3000).taf.KMAE, undefined)
  assert.equal(currentWeather(wx, status, now + 100 * 60000).metar.KMAE, undefined)
  assert.equal(period({ from: now + 1000, to: now + 2000 }, now), 'Future')
  assert.equal(period({ from: now, to: now + 2000 }, now), 'Current')
  assert.equal(period({ from: now - 2000, to: now }, now), 'Expired')
  assert.equal(period({ from: NaN, to: NaN }, now), 'Unknown')
  const sig = {
    coords: [
      { lon: -110, lat: 35 },
      { lon: -111, lat: 36 },
      { lon: -110, lat: 37 },
    ],
    validTimeFrom: now / 1000 - 7200,
    validTimeTo: now / 1000 - 3600,
  }
  assert.equal(parseSigmet(JSON.stringify([sig]), now).length, 0)
  assert.equal(parseSigmet(JSON.stringify([{ ...sig, validTimeTo: now / 1000 + 1 }]), now).length, 1)
})
test('WX07/09: group all four multi-shape notice IDs, preserve holes, single and unlocated notices', () => {
  const ids = ['6/4313', '6/3909', '6/4116', '4/9383']
  const notice = (id: string) => ({ notam_id: id }) as Notice
  const polygon = (y: number) => [
    [
      [-112, y],
      [-111, y],
      [-111, y + 0.3],
      [-112, y + 0.3],
      [-112, y],
    ],
  ]
  const features = ids.map((id) => ({
    properties: { NOTAM_KEY: id + '-1' },
    geometry: { type: 'MultiPolygon', coordinates: [polygon(42), polygon(44)] },
  }))
  const zones = parseTfr(JSON.stringify({ features }))
  const groups = noticeGroups([...ids, '6/0001', '6/0002'].map(notice), [
    ...zones,
    { ...zones[0], id: '6/0001' },
  ])
  assert.equal(groups.length, 6)
  for (const group of groups.slice(0, 4)) {
    assert.equal(group.areas.length, 2)
    assert.deepEqual(boundsOf(group.areas), [
      { lon: -112, lat: 42 },
      { lon: -111, lat: 44.3 },
    ])
  }
  assert.equal(groups[4].areas.length, 1)
  assert.deepEqual(boundsOf(groups[5].areas), [])
})
test('WX08: notice identity, independent schedule windows, and restricted sources', async () => {
  const xml =
    '<Not><NotUid><dateIndexYear>2026</dateIndexYear><noSeqNo>4313</noSeqNo></NotUid><TfrNot><aseTFRArea><txtName>TEST</txtName><codeDistVerLower>HEI</codeDistVerLower><valDistVerLower>0</valDistVerLower><uomDistVerLower>FT</uomDistVerLower><ScheduleGroup><dateEffective>2026-12-20T04:00:00</dateEffective><dateExpire>2026-12-20T05:00:00</dateExpire></ScheduleGroup></aseTFRArea></TfrNot><txtDescrUSNS>!FDC 6/4313 TEST</txtDescrUSNS></Not>'
  assert.throws(() => parseTfrDetail(xml, '6/4312'))
  const { windows } = parseTfrDetail(xml, '6/4313')
  assert.equal(windows[0].low, 'SFC')
  assert.equal(tfrPhase(windows, now), 'Upcoming')
  assert.equal(tfrPhase(windows, windows[0].from), 'In published window')
  assert.equal(tfrPhase(windows, windows[0].to), 'Ended')
  assert.equal(tfrPhase([{ ...windows[0], to: NaN }], now), 'Schedule unknown')
  assert.ok(detailLink('6/4313').endsWith('detail_6_4313'))
  for (const product of ['tfr-detail&id=bad', 'detail_6_4313', 'tfr-detail&id=12/1234']) {
    assert.equal((await GET(new Request('http://localhost/api/briefing?product=' + product))).status, 400)
  }
})
test('WX10: G-AIRMET lines stay distinct from polygons, times and altitude filter together', () => {
  const advisory = (type: string, time: string) =>
    '<GAIRMET><issue_time>2026-12-20T02:45Z</issue_time><expire_time>2026-12-20T09:00Z</expire_time><product>TANGO</product><tag>2D</tag><valid_time>2026-12-20T' +
    time +
    'Z</valid_time><hazard type="TURB-HI" severity="MOD"/><geometry_type>' +
    type +
    '</geometry_type><altitude min_ft_msl="20000" max_ft_msl="25000"/><area>' +
    [31, 32, 33]
      .map(
        (x, i) =>
          '<point><longitude>' + (-120 + (i % 2)) + '</longitude><latitude>' + x + '</latitude></point>',
      )
      .join('') +
    '</area></GAIRMET>'
  const zones = parseGAirmets(advisory('LINE', '06:00') + advisory('AREA', '09:00'))
  assert.equal(advisoryHours(zones).length, 2)
  assert.equal(filterAdvisories(zones, allAdvisories, now)[0].lineOnly, true)
  assert.equal(filterAdvisories(zones, { ...allAdvisories, hour: zones[1].forecast! }, now)[0].lineOnly, false)
  assert.equal(filterAdvisories(zones, { ...allAdvisories, low: 26000 }, now).length, 0)
  assert.equal(filterAdvisories(zones, { ...allAdvisories, hazard: 'ICE' }, now).length, 0)
})

import { readers } from '../app/weather'
import { crossings } from '../app/intersections'
import { contains } from '../app/core'
test('WX06/FP15: the AWC AREAS representation keeps disjoint polygons and separates the space in between', () => {
  const ring = (lon: number) => [
    { lon, lat: 29 },
    { lon: lon + 1, lat: 29 },
    { lon: lon + 1, lat: 31 },
    { lon, lat: 31 },
    { lon, lat: 29 },
  ]
  const sig = {
    geom: 'AREAS',
    seriesId: 'A',
    icaoId: 'TEST',
    coords: [ring(-98), ring(-96), ring(12)],
    rawSigmet: 'Test only',
    issueTime: new Date(now).toISOString(),
    validTimeFrom: now / 1000,
    validTimeTo: now / 1000 + 600,
  }
  const items = readers.sigmet(JSON.stringify([sig]))
  assert.equal(items.length, 2)
  assert.match(items[1].n, /area 2 of 3/)
  assert.equal(items[0].remarks, sig.rawSigmet)
  for (const z of items) assert.equal(contains(z, { lon: -96.5, lat: 30 }), false)
  const legs = crossings(
    [
      { lat: 30, lon: -99 },
      { lat: 30, lon: -94 },
    ],
    items,
  )
  assert.equal(legs.length, 2)
  assert.ok(legs[1].nm > legs[0].exit + 40)
  const raw = { ...emptyWx(), sigmet: items },
    status = { sigmet: { time: now, error: false, busy: false } }
  assert.equal(currentWeather(raw, status, now).sigmet.length, 2)
  assert.equal(currentWeather(raw, status, now + 600000).sigmet.length, 0)
})
test('WX05/06/09: corrupt source bodies are not interpreted as an empty feed', () => {
  for (const [reader, input] of [
    [readers.metar, 'raw_text,station_id,flight_category'],
    [readers.pirep, 'report_type'],
    [readers.pirep, 'report_type,observation_time,latitude,longitude,raw_text\nPIREP,,,,XYZ'],
    [
      readers.tfr,
      JSON.stringify({
        features: [
          {
            properties: { NOTAM_KEY: '6/0001' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-108, 32],
                  [-109, null],
                  [-110, 32],
                ],
              ],
            },
          },
        ],
      }),
    ],
    [readers.notices, '[{}]'],
    [readers.sigmet, '[{"geom":"AREA","coords":null}]'],
  ] as const)
    assert.throws(() => reader(input))
  assert.deepEqual(parseMetars(fields), {})
  assert.deepEqual(readers.pirep('report_type,observation_time,latitude,longitude,raw_text'), [])
  assert.deepEqual(readers.sigmet('[]'), [])
  assert.deepEqual(readers.notices('[]'), [])
  assert.deepEqual(readers.tfr('{"features":[]}'), [])
})
