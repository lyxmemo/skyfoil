import test from 'node:test'
import assert from 'node:assert/strict'
import { getBroadcast, loadNotices } from '../study-api'
import { broadcastStatus, parseRelay, broadcastTime } from '../app/broadcast'
import { queryState, queryRecords } from '../app/noticeQuery'
const now = Date.parse('2026-12-21T00:03Z')
const issued = Date.parse('2026-12-20T23:59Z')
const atis = {
  airportID: 'KSEA',
  dataBody: 'SEA ATIS INFO E 2359Z SIMULATION ONLY',
  timestamp: now - 120000,
  DATISTime: 202359,
  letter: 'E',
}
const payload = {
  airport: { icao: 'KSEA' },
  datis: {
    arrival: atis,
    departure: { ...atis, letter: 'F', dataBody: 'SEA ATIS INFO F 2359Z TEST' },
    atis: null,
  },
  metar: { report: 'TEST' },
}
test('R16: KSEA ARR and DEP, letter, original text, midnight rollover, missing and stale time', () => {
  const x = parseRelay(payload, 'KSEA', now)
  assert.deepEqual(
    x.messages.map((b) => [b.use, b.code, b.issued, b.received]),
    [
      ['Arrival', 'E', issued, now],
      ['Departure', 'F', issued, now],
    ],
  )
  assert.equal(x.messages[0].raw, atis.dataBody)
  assert.equal(broadcastTime(atis.dataBody, now), issued)
  assert.equal(broadcastTime(atis.dataBody), undefined)
  assert.equal(broadcastTime(atis.dataBody, now, 202330), undefined)
  assert.equal(broadcastStatus(x.messages[0], now), 'Verify on frequency')
  assert.match(broadcastStatus(x.messages[0], now + 3600000), /Expired/)
  assert.match(broadcastStatus(x.messages[0], now - 600000), /mismatch/)
  assert.match(broadcastStatus({ ...x.messages[0], issued: undefined }, now), /Incomplete/)
  assert.equal(parseRelay({ ...payload, datis: null }, 'KSEA', now).messages.length, 0)
  assert.throws(() => parseRelay(payload, 'KPAE', now, true))
  assert.throws(() => parseRelay({ ...payload, datis: { atis: { ...atis, airportID: 'KPAE' } } }, 'KSEA', now))
})
test('R17: a transcript needs explicit access, product identity and original time. ASOS/AWOS is never ATIS', () => {
  const msg = {
    airport: { icao: 'KPAE' },
    transcript: 'ATIS INFO E 2359Z SIMULATION',
    transcript_valid_time: (now - 1000) / 1000,
    transcript_letter: 'E',
    call_status: 'ready',
  }
  assert.equal(parseRelay(msg, 'KPAE', now).messages.length, 0)
  assert.equal(parseRelay({ ...msg, transcript_product: 'ASOS' }, 'KPAE', now, true).messages.length, 0)
  assert.equal(parseRelay({ ...msg, transcript: 'TEST' }, 'KPAE', now, true).messages.length, 0)
  assert.equal(parseRelay({ ...msg, transcript_valid_time: null }, 'KPAE', now, true).messages.length, 0)
  const b = parseRelay(msg, 'KPAE', now, true).messages[0]
  assert.equal(b.use, 'Transcribed voice')
  assert.equal(b.issued, issued)
  assert.match(b.quality!, /not reported/)
})
test('R16 R17: no dial, no-key, denied, unavailable, rate limit, and reserved station handling', async () => {
  const env = { SKYFOIL_ATISRELAY_KEY: 'test-key' }
  assert.equal((await getBroadcast('KSEA', {})).status, 503)
  assert.equal((await getBroadcast('KPAE', env)).status, 403)
  assert.equal((await getBroadcast('0S9', env)).status, 404)
  for (const code of [403, 404, 429, 500]) {
    const r = await getBroadcast('KSEA', env, async () => new Response('test-key', { status: code }))
    assert.equal(r.status, code === 500 ? 502 : code)
    assert.doesNotMatch(await r.text(), /test-key/)
  }
  const r = await getBroadcast('KSEA', env, async (u) => {
    assert.equal(String(u), 'https://atisrelay.com/api/atis_relay_airport?icao=KSEA')
    return Response.json(payload)
  })
  assert.equal((await r.json()).messages.length, 2)
})
test('R10: optional licensed airport feed cannot establish corridor completeness or generate an issue time', async () => {
  const scope = {
    departure: 'KSEA',
    destination: '0S9',
    from: now,
    to: now + 3600000,
    route: [
      [-122, 47],
      [-122, 48],
    ] as [number, number][],
    buffer: 20,
  }
  const r = await loadNotices(
    scope,
    { SKYFOIL_ATIS_NOTAMS: '1', SKYFOIL_ATISRELAY_KEY: 'test-key' },
    async (u) => {
      assert.equal(String(u), 'https://atisrelay.com/api/notams?icao=KSEA&active=false')
      return Response.json({
        icao: 'KSEA',
        warning: 'Simulated missing station data',
        notams: [
          {
            number: 'SIM 001',
            type: 'N',
            location: 'KSEA',
            text: 'TEST RWY 16L CLSD SIMULATION',
            effective_dt: '2026-12-21T00:00:00Z',
          },
        ],
      })
    },
  )
  const page = await r.json()
  const data = queryRecords(page, new Map(), now)
  assert.match(page.warning, /missing station data/)
  assert.equal(page.complete, false)
  assert.equal(page.generated, undefined)
  assert.equal(data.notices[0].file?.issued, undefined)
  assert.equal(data.notices[0].facility, 'Runway')
  assert.equal(queryState({ data }, scope, now).complete, false)
})

import { readTrialDatis, getTrialDatis } from '../study-api'
import { parseTrialDatis } from '../app/broadcast'

const testMessage = {
  airport_id: 'KSEA',
  text: 'SEA ATIS INFO E 2359Z SIMULATED',
  letter: 'E',
  atis_code: 'E',
  display_type: 'atis',
  observed_at: '2026-12-21T00:02:00Z',
}
test('R16 public trial: preserve one supplied slot, station, UTC rollover and provider warnings', () => {
  const trial = parseTrialDatis({ ...testMessage, warning: 'Test provider warning' }, now)
  assert.equal(trial.station, 'KSEA')
  assert.equal(trial.messages.length, 1)
  assert.match(trial.note, /Test provider warning/)
  const [b] = trial.messages
  assert.equal(b.issued, issued)
  assert.equal(b.sourceTime, now - 60000)
  assert.equal(b.received, now)
  assert.equal(b.raw, testMessage.text)
  assert.equal(b.code, 'E')
  for (const [slot, use] of [
    ['arrival', 'Arrival'],
    ['departure', 'Departure'],
    ['atis', 'Combined'],
  ])
    assert.equal(parseTrialDatis({ ...testMessage, display_type: slot }, now).messages[0].use, use)
  for (const extra of [{ airport_id: 'KPAE' }, { display_type: 'METAR' }, { text: '' }, { text: 17 }])
    assert.throws(() => parseTrialDatis({ ...testMessage, ...extra }, now))
  for (const extra of [{ observed_at: undefined }, { atis_code: 'B' }, { text: 'Missing time' }])
    assert.equal(
      broadcastStatus(parseTrialDatis({ ...testMessage, ...extra }, now).messages[0], now),
      'Incomplete report',
    )
})
test('R16 public trial: fixed read-only operation, no key, one target, no routes, no redirects or remote instructions', async () => {
  const methods: string[] = []
  const response = await readTrialDatis(async (url, init) => {
    assert.equal(String(url), 'https://atisrelay.com/mcp')
    assert.equal(init?.redirect, 'error')
    assert.equal(init?.method, 'POST')
    assert.ok(!/x-api-key|authorization/i.test(JSON.stringify(init?.headers)))
    const { id, method, params } = JSON.parse(String(init?.body))
    methods.push(method)
    if (id === 1)
      return Response.json({
        id,
        jsonrpc: '2.0',
        result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'atis-relay' } },
      })
    if (id === undefined) return new Response(null, { status: 202 })
    assert.deepEqual(params, { name: 'get_datis', arguments: { icao: 'KSEA' } })
    return Response.json({
      id,
      jsonrpc: '2.0',
      result: { isError: false, structuredContent: testMessage, content: [{ type: 'text', text: 'ignored' }] },
    })
  })
  assert.equal(response.messages[0].issued, issued)
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/call'])
  assert.equal((await getTrialDatis('0S9')).status, 404)
  await assert.rejects(
    readTrialDatis(async () =>
      Response.json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: 'unexpected' } }),
    ),
  )
  await assert.rejects(
    readTrialDatis(async () => new Response(null, { status: 429 })),
    /429/,
  )
})

test('R16: printed, structured and alternate letters must agree. A restriction time is not an issue time', () => {
  for (const slots of [{ atisCode: 'Z' }, { letter: 'F' }]) {
    const result = parseRelay({ ...payload, datis: { arrival: { ...atis, ...slots } } }, 'KSEA', now)
    assert.match(result.note, /Conflicting information codes/)
    assert.equal(result.messages[0].code, '')
    assert.equal(broadcastStatus(result.messages[0], now), 'Incomplete report')
  }
  const late = 'SEA ATIS INFO E. TEST RWY CLSD FROM 2359Z.'
  assert.equal(broadcastTime(late, now), undefined)
  assert.equal(broadcastTime(late, now, 202359), issued)
  assert.equal(broadcastTime('ATIS INFORMATION ECHO, 2359Z. TEST 0002Z', now), issued)
})
