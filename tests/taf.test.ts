import assert from 'node:assert/strict'
import test from 'node:test'
import { groupLabel, tafAt, tafTimeline } from '../app/taf'

const start = Date.parse('2026-12-31T22:00Z'),
  minute = 60000,
  hour = 60 * minute
const report = {
  id: 'TEST',
  ms: start - 60000,
  from: start,
  to: start + 10 * hour,
  raw: 'TAF TEST 312159Z 3122/0108 18005KT SKC TEMPO 3122/3124 3SM RA FM312330 27010KT SCT015 PROB30 TEMPO 3123/0102 2SM TSRA BECMG 0101/0103 26008KT FM010500 VRB05KT CAVOK',
}
test('WX14: 24Z, new year, FM minute boundaries and overlapping groups remain distinct', () => {
  const g = tafTimeline(report)
  const at = (m: number) => tafAt(g, start + m * minute).map((phase) => phase.change)
  assert.equal(g.length, 6)
  assert.deepEqual(at(-1), [])
  assert.deepEqual(at(0), ['Base', 'TEMPO'])
  assert.deepEqual(at(89), ['Base', 'TEMPO', 'PROB'])
  assert.deepEqual(at(90), ['TEMPO', 'FM', 'PROB'])
  assert.deepEqual(at(120), ['FM', 'PROB'])
  assert.deepEqual(at(180), ['PROB', 'BECMG'])
  assert.deepEqual(at(240), ['BECMG'])
  assert.deepEqual(at(420), ['FM'])
  assert.deepEqual(at(600), [])
  assert.match(groupLabel(g[3], start + 90 * minute), /30% chance · temporary/)
  assert.equal(g[4].before, g[2].text)
  assert.match(groupLabel(g[4], start + 4 * hour), /transition/)
  assert.match(groupLabel(g[4], start + 5 * hour), /complete/)
  assert.equal(g.map((x) => x.text).join(' '), report.raw)
})
test('WX14: simultaneous FM and BECMG retain initial conditions through transition', () => {
  const g = tafTimeline({
    ...report,
    raw: 'TAF TEST 312159Z 3122/0108 CAVOK FM010100 6SM BR BECMG 0101/0103 5SM HZ',
  })
  assert.equal(g.length, 2)
  assert.equal(g[1].before, 'FM010100 6SM BR')
  assert.equal(g[1].becoming, start + 5 * hour)
})
test('WX14: malformed, unknown or canceled periods fall back to original bulletin', () => {
  for (const bad of [
    'PROB20 3122/3124 TSRA',
    'BECMG 0104/0102 6SM',
    'FM010560 23005KT',
    'FM320400 BKN010',
    'FM010800 NIL',
    'TEMPO 3122/0125 1SM',
  ]) {
    assert.deepEqual(tafTimeline({ ...report, raw: report.raw + ' ' + bad }), [])
  }
  assert.deepEqual(tafTimeline({ ...report, to: NaN }), [])
  assert.deepEqual(tafTimeline({ ...report, raw: report.raw.replace('0108', '0109') }), [])
})
