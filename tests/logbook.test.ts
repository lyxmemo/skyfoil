import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  draftFrom,
  makeLog,
  logDraft,
  importLogs,
  logCSV,
  logReport,
  logIssue,
  duplicatesOf,
} from '../app/logEntries'
import { validItem, Journal } from '../app/library'
import { emptyRoute } from '../app/model'
import { pointWay } from '../app/core'

const base = {
  ...draftFrom(),
  date: '2026-11-30',
  aircraft: 'N12345',
  from: 'KMRY',
  to: 'KSFO',
  minutes: 61,
  utc: '07:42',
  landings: 0,
}
test('AC03: plan supplies only suggested date, aircraft and endpoints, recording requires actual time', () => {
  const route = {
    ...emptyRoute,
    departure: '2026-12-01T13:00',
    pts: [pointWay({ lat: 36, lon: -122 }), pointWay({ lat: 37, lon: -122 })],
  }
  const draft = draftFrom(route)
  assert.equal(draft.state, 'draft')
  assert.equal(draft.source, 'Plan')
  assert.equal(draft.date, '2026-12-01')
  assert.equal(draft.utc, '')
  assert.equal(draft.minutes, null)
  assert.equal(draft.landings, null)
  assert.throws(() => makeLog(logDraft(draft), true))
  const flight = makeLog(logDraft(base), true)
  const report = logReport([base, draft, flight, { ...flight, archived: true }])
  assert.equal(report.count, 1)
  assert.deepEqual(report.sums.minutes, { value: 61, unknown: 0 })
  assert.deepEqual(report.sums.landings, { value: 0, unknown: 0 })
  assert.deepEqual(report.sums.pic, { value: null, unknown: 1 })
  assert.equal(validItem('log/' + flight.key, flight), true)
  assert.equal(validItem('log/unknown', flight), false)
  for (const patch of [
    { utc: '24:00' },
    { pic: 62 },
    { minutes: 0 },
    { dual: 1.75 },
    { date: '2026-02-29' },
    { state: 'confirmed', to: '' },
    { night: -2 },
    { landings: 10000 },
  ]) {
    assert.ok(logIssue({ ...flight, ...patch } as typeof flight))
  }
})
test('AC03: safe spreadsheet export, multiline quotes and duplicate preview, including archived flights', () => {
  const entry = {
    ...base,
    crew: '@name',
    aircraft: '=SUM(4,5)',
    remarks: '=TEST"\n\r\nA, B.\n☀',
    state: 'confirmed' as const,
  }
  const text = logCSV([entry, entry])
  assert.ok(!text.includes('"=SUM'))
  assert.ok(!text.includes('"@name'))
  const { added, skipped } = importLogs('\uFEFF' + text, [])
  assert.equal(added.length, 1)
  assert.equal(skipped.length, 1)
  for (const k of ['crew', 'aircraft', 'remarks', 'minutes', 'landings', 'utc'] as const)
    assert.equal(added[0][k], entry[k])
  assert.equal(added[0].state, 'draft')
  assert.equal(duplicatesOf(added[0], [entry]).length, 1)
  assert.equal(importLogs(text, [{ ...entry, archived: true }]).skipped.length, 2)
})
test('AC03: TSV, invalid fields and quoted imports fail before persistence', () => {
  const header = 'date\taircraft\tfrom\tto\tminutes'
  const valid = '2026-12-19\tC172\tKSFO\tKPAO\t45'
  assert.equal(importLogs(header + '\n' + valid, []).added[0].source, 'TSV')
  for (const s of [
    '',
    'x',
    valid + '\t0',
    valid + 'x',
    valid.slice(0, -2) + '-12',
    valid.slice(0, -2) + '"',
    '2026-02-30\tC172\tKSFO\tKPAO\t45',
  ]) {
    assert.throws(() => importLogs(header + '\n' + s, []))
  }
  assert.throws(() => importLogs(header + '\tdate\n' + valid + '\tx', []))
})
test('DA03 AC03: batch validates every entry before writing, storage denial leaves recoverable drafts', () => {
  const j = new Journal(() => {
    throw Error('denied')
  })
  const good = { key: 'log/' + base.key, value: base }
  assert.equal(j.writeAll(j.view(), [good, good]), false)
  assert.equal(j.rows.size, 0)
  assert.equal(j.writeAll(j.view(), [good, { key: 'log/bad', value: base }]), false)
  assert.equal(j.rows.size, 0)
  assert.equal(j.writeAll(j.view(), [good]), false)
  assert.equal(j.view().pending, 1)
})
