import assert from 'node:assert/strict'
import test from 'node:test'
import { clearHealth } from '../app/chartState'
import { type Metar, emptyWx } from '../app/weather'
import { cycle, cycleEnd, cycleStart } from '../app/core'
import { sectional } from '../app/SectionalOverview'
import {
  editionState,
  mapEvidence,
  staticEvidence,
  weatherEvidence,
  noticeEvidence,
  serviceSubject,
} from '../app/sourceEvidence'
import { type NoticeScope, maxAge } from '../app/noticeFeed'
const now = cycleStart + 60000
test('R29 • an in-date airport directory never supplies a missing chart, SUA or lens edition', () => {
  const rows = staticEvidence(now, false)
  assert.equal(rows[0].issue, false)
  assert.equal(rows[1].issue, true)
  assert.ok(rows[1].detail.includes(cycle.suaUpdated))
  assert.equal(rows[2].status, 'No schedule')
  assert.ok(rows[3].name.includes(cycle.plateCycle))
  assert.equal(editionState(cycle, cycleStart - 1), 'Future')
  assert.equal(editionState(cycle, cycleEnd), 'Expired')
  assert.equal(staticEvidence(now, true)[3].status, 'Check clock')
  assert.equal(
    staticEvidence(now, false, undefined, '', {
      airport: 'AAA',
      plate: ['APD', 'Airport', 'X.PDF'],
      bound: false,
      cycle: '1212',
      page: 1,
    })[3].status,
    'Different cycle',
  )
  const a = mapEvidence('sectional', 4, clearHealth, now, true, false, true)
  assert.deepEqual(
    a.map((r) => r.id),
    ['local', 'lens'],
  )
  assert.equal(a[1].status, 'Edition unknown')
  assert.equal(a[0].detail.includes(sectional.effective), true)
  const data = { documentInfo: { title: 'VFR_Sectional', subject: 'Update note' } }
  assert.equal(serviceSubject('sectional', data), 'Update note')
  assert.equal(serviceSubject('terminal', data), undefined)
})
test('R29 • terminal gaps, loss of internet and mixtures identify what actually renders', () => {
  const a = mapEvidence('terminal', 11, { primary: 'outside', fallback: 'ok' }, now, true)
  assert.match(a[0].status, /Outside terminal/)
  assert.equal(a[1].name, 'Online · VFR Sectional')
  const b = mapEvidence('terminal', 11, { primary: 'outside', fallback: 'error' }, now, false)
  assert.equal(b.at(-1)?.id, 'base')
  assert.match(b.at(-1)!.detail, /offline/)
  const c = mapEvidence(
    'sectional',
    8,
    { primary: 'partial', fallback: 'ok' },
    Date.parse(sectional.next + 'T09:01Z'),
    false,
  )
  assert.deepEqual(
    c.map((r) => r.id),
    ['chosen', 'local', 'online'],
  )
  assert.match(c[1].status, /Expired.*mixed/)
  assert.match(c[2].status, /Offline.*unknown/)
  const d = mapEvidence('sectional', 8, { primary: 'ok', fallback: 'error' }, now, true)
  assert.deepEqual(
    d.map((r) => r.id),
    ['online'],
  )
  assert.ok([...a, ...b, ...c, ...d].every((r) => /^https:\/\//.test(r.href)))
})
test('R29 • observation time, TAF window, network and feed stamps are separate', () => {
  const w = emptyWx(),
    field = { id: '0S9', lat: 48, lon: -122.5 }
  w.metar.K0S9 = { ...field, id: 'K0S9', ms: now - 91 * 60000 } as Metar
  w.taf.K0S9 = { id: 'K0S9', location: field, ms: now - 10000, from: now, to: now + 20000, raw: 'TAF test' }
  const ready = { time: now, busy: false, error: false }
  const feeds = { metar: ready, taf: ready }
  const a = weatherEvidence(w, feeds, field, now, true)
  assert.match(a[0].status, /Old/)
  assert.match(a[0].detail, /K0S9.*observed/)
  assert.equal(a[1].status, 'Current')
  for (const line of a.slice(0, 2)) assert.equal(new URL(line.href).searchParams.get('ids'), 'K0S9')
  const noMatch = weatherEvidence(w, feeds, { ...field, lon: -121 }, now, true)
  assert.equal(new URL(noMatch[0].href).searchParams.get('ids'), '0S9')
  assert.equal(weatherEvidence(w, feeds, undefined, now, true)[0].href, 'https://aviationweather.gov/')
  assert.equal(weatherEvidence(w, feeds, field, now + 22000, true)[1].status, 'Expired')
  assert.equal(weatherEvidence(w, feeds, { ...field, lon: -121 }, now, true)[0].status, 'No coverage')
  assert.match(weatherEvidence(w, feeds, field, now, false)[1].status, /Offline/)
  assert.equal(weatherEvidence(w, feeds, field, now, true, true)[1].status, 'Check clock')
  assert.equal(weatherEvidence(w, feeds, field, now + 1200001, true)[1].status, 'Out of date')
})
test('R29 • a scoped empty NOTAM result lasts only for that query and its age limit', () => {
  const scope: NoticeScope = { from: now, to: now + 10000, buffer: 1, departure: '0S9', route: [[-122.5, 48]] }
  const query = {
    data: {
      notices: [],
      issues: [],
      page: {
        scope,
        source: 'Test',
        generated: now,
        received: now,
        complete: true,
        total: 0,
        warning: '',
        features: [],
      },
    },
  }
  assert.equal(noticeEvidence(query, scope, now, true).issue, false)
  assert.equal(noticeEvidence(query, scope, now, false).issue, true)
  assert.equal(noticeEvidence(query, scope, now + maxAge, true).issue, true)
  assert.equal(noticeEvidence(query, { ...scope, buffer: 10 }, now, true).issue, true)
  assert.equal(noticeEvidence(query, undefined, now, true).issue, true)
})
