import test from 'node:test'
import assert from 'node:assert/strict'
import { cycle, pointWay, type Route, type Waypoint } from '../app/core'
import {
  changes,
  changed,
  corridor,
  matchNotice,
  noticeTiming,
  study,
  validSummary,
  type ManualNotice,
  type Flight,
  type Sources,
} from '../app/flights'
import { validItem } from '../app/library'
import { emptyWx } from '../app/weather'
import { navlog } from '../app/performance'

const airport = (id: string, lon: number): Waypoint => ({ ...pointWay({ lat: 30, lon }), id, kind: 'airport' })
const r: Route = {
  pts: [airport('KONE', -99), airport('KTWO', -94)],
  alt: 6500,
  speed: 130,
  burn: 10,
  departure: '2026-12-19T23:30',
}
const t = Date.parse(r.departure + 'Z')
const f: Flight = {
  key: 'A',
  title: 'Training',
  version: 'v1',
  cycle: cycle.plateCycle,
  route: r,
  rules: 'VFR',
  buffer: 20,
  updated: t,
  withdrawn: false,
  watch: false,
  alternate: airport('KALT', -95),
}
const n: ManualNotice = {
  key: 'N',
  id: 'T1',
  source: 'test file',
  station: '',
  raw: 'test notice',
  facility: 'Runway',
  updated: t,
  pinned: false,
  point: { lat: 30, lon: -97 },
}
const sources = (): Sources => ({ currentWx: emptyWx(), rawWx: emptyWx(), status: {}, now: t, tfrDetails: {} })
test('FL01: valid draft and edition, distinct alternate, immutable creation time and local withdrawal', () => {
  assert.equal(validItem('flight/A', f), true)
  assert.equal(validItem('flight/A', { ...f, alternate: r.pts.at(-1) }), false)
  assert.equal(validItem('flight/A', { ...f, route: { ...r, departure: undefined } }), false)
  assert.equal(validItem('flight/A', { ...f, withdrawn: true, watch: true }), false)
  assert.equal(changed(f, r), '')
  assert.match(changed(f, { ...r, speed: 140 }), /parameters/)
  assert.match(changed(f, { ...r, departure: '2026-12-20T01:10' }), /departure/)
})
test('FL02/05: missing products, UTC midnight and out-of-period TAFs. Repeat refreshes deduplicate', () => {
  const s = sources(),
    a = study(f, s, [n])
  assert.equal(validSummary(a), true)
  assert.ok(a.rows.some((x) => x.area === 'Departure' && x.missing))
  assert.ok(a.rows.some((x) => x.area === 'Alternate' && x.missing))
  assert.ok(a.rows.some((x) => x.area === 'En route' && x.raw === n.raw))
  assert.ok(a.rows.some((x) => x.area === 'Coverage' && x.key === 'manual'))
  assert.deepEqual(changes(a, study(f, s, [n])), [])
  s.status.taf = { busy: false, error: false, time: t }
  const wx = (s.rawWx.taf.KTWO = {
    id: 'KTWO',
    ms: t - 60000,
    from: t,
    to: t + 3600000 * 6,
    raw: 'TAF EXAMPLE',
  })
  const b = study(f, s, [n])
  assert.match(b.rows.find((x) => x.key === 'taf/KTWO')!.label, /covers 2026-12-20/)
  assert.ok(changes(a, b).some((x) => x.includes('KTWO')))
  assert.deepEqual(changes(b, study(f, s, [n])), [])
  wx.to = navlog(r).eta!
  const c = study(f, s, [n])
  assert.match(c.rows.find((x) => x.key === 'taf/KTWO')!.label, /outside/)
  s.now = t + 3600000
  assert.equal(
    study(f, s, []).rows.some((x) => x.raw === wx.raw),
    false,
  )
  assert.match(changes(c, study({ ...f, version: 'v2' }, s, []))[0], /Draft/)
})
test('FL03: manual notices preserve unknown time, compare corridor positions, pin and validate', () => {
  assert.equal(validItem('notice/N', n), true)
  assert.equal(validItem('notice/N', { ...n, from: t, to: t }), false)
  assert.equal(noticeTiming(n, t, t + 1000), 'Time incomplete')
  assert.equal(noticeTiming({ ...n, from: t + 2000 }, t, t + 1000), 'Starts after trip')
  assert.equal(noticeTiming({ ...n, to: t }, t, t + 1000), 'Ends before trip')
  assert.equal(noticeTiming({ ...n, from: t, to: t + 6000 }, t, t + 1000), 'Overlaps trip')
  assert.equal(matchNotice(n, f).area, 'En route')
  assert.equal(matchNotice({ ...n, station: 'KONE' }, f).area, 'Departure')
  assert.equal(matchNotice({ ...n, station: 'KALT' }, f).area, 'Alternate')
  const other = { ...n, point: { lat: 29, lon: -98 } }
  assert.equal(matchNotice(other, f).area, undefined)
  assert.equal(
    study(f, sources(), [other]).rows.some((x) => x.raw === n.raw),
    false,
  )
  assert.equal(
    study(f, sources(), [{ ...other, pinned: true }]).rows.some((x) => x.raw === n.raw),
    true,
  )
  assert.ok(corridor(r.pts, { lat: 30, lon: -101 }).nm > 100)
  assert.ok(corridor(r.pts, { lat: 30, lon: -97 }).nm < 2)
})

test('FL02/05: reports sharing the same key cannot mask a change, and reordering does not create one', () => {
  const s = study(f, sources(), [])
  const first = s.rows[0],
    second = { ...first, raw: 'Other area', label: 'Same ID, second area' }
  s.rows = [first, second]
  assert.deepEqual(changes(s, { ...s, rows: [second, first] }), [])
  assert.deepEqual(changes(s, { ...s, rows: [first, second] }), [])
  assert.equal(changes(s, { ...s, rows: [second] }).length, 1)
  const changedRows = changes(s, { ...s, rows: [{ ...first, raw: 'Corrected area' }, second] })
  assert.equal(changedRows.length, 1)
  assert.match(changedRows[0], /Updated/)
  assert.match(changed(f, { ...r, departure: undefined }), /departure time/)
})

import { comparison, different, departureLine, showGroup } from '../app/planCompare'
import { flightScope, sameScope } from '../app/noticeQuery'
import { record, travel, newTimeline } from '../app/planning'
test('R30 • date-only adoption has explicit provenance, cannot alter a draft or old summaries, and is reversible', () => {
  const active = { ...r, departure: undefined, speed: 117, savedKey: 'mine', savedRev: 'A' }
  const version = study(f, sources(), [n])
  const stored = JSON.stringify({ version, f, active })
  const planned = comparison({ draft: f, active, revision: '1234', target: 'active', keys: ['departure'] }, t)
  assert.equal(planned.error, '')
  assert.equal(planned.next.departure, r.departure)
  assert.equal(planned.next.speed, 117)
  assert.equal(planned.next.savedKey, 'mine')
  assert.equal(planned.next.timeSource?.revision, f.version)
  assert.match(departureLine(planned.next), /From draft.*Training.*v1/)
  assert.deepEqual(different(planned.next, f.route), ['speed'])
  const history = record(newTimeline, active, planned.next, 'adopt draft changes')
  assert.deepEqual(travel(history)?.plan, active)
  assert.equal(JSON.stringify({ version, f, active }), stored)
  assert.equal(validItem('active', planned.next), true)
  assert.equal(validItem('active', { ...planned.next, departure: undefined }), false)
  assert.equal(validItem('active', { ...planned.next, timeSource: { from: 'unknown', revision: 'n' } }), false)
  assert.equal(planned.refresh, true)
  assert.match(planned.advice, /TAF.*NOTAM/)
})
test('R30 • updating a draft preserves its alternate, buffer and watch settings, and invalidates prior coverage', () => {
  const active = { ...r, departure: '2026-12-20T21:00', note: 'Test', alt: 7500, burn: 12 }
  const base = { draft: f, active, revision: 'active_v2', target: 'draft' as const }
  const plan = comparison({ ...base, keys: ['departure', 'alt'] }, t)
  const newer = { ...plan.edited, version: 'v2', updated: t + 20000 }
  const archive = study(f, sources(), [n])
  assert.equal(plan.error, '')
  assert.equal(plan.next.burn, r.burn)
  assert.equal(plan.next.alt, 7500)
  assert.equal(plan.next.timeSource?.from, 'active')
  assert.equal(plan.next.timeSource?.revision, 'active_v2')
  assert.equal(newer.route.note, f.route.note)
  assert.equal(newer.alternate, f.alternate)
  assert.equal(newer.buffer, f.buffer)
  assert.equal(newer.watch, f.watch)
  assert.equal(validItem('flight/A', newer), true)
  assert.equal(sameScope(flightScope(f), flightScope(newer)), false)
  assert.match(changes(archive, study(newer, sources(), [n]))[0], /Draft or edition changed/)
  assert.equal(archive.version, 'v1')
  assert.deepEqual(different(f.route, newer.route), ['departure', 'alt'])
  assert.match(showGroup(newer.route, 'departure', true), /active plan/)
  assert.notEqual(navlog(r).eta, plan.after.eta)
})
test('R30 • waypoint positions, draft-only constraints and version selection fail closed', () => {
  const active = { ...r, pts: [r.pts[0], { ...r.pts[1], lon: -93 }], savedKey: 'old', savedRev: 'tag' }
  const entry = { active, draft: f, target: 'draft' as const }
  assert.deepEqual(different(active, r), ['pts'])
  const a = comparison({ ...entry, keys: ['pts'] }, t)
  assert.equal(a.error, '')
  assert.equal(a.next.savedKey, undefined)
  assert.equal(a.next.pts[1].lon, -93)
  assert.ok(a.after.nm > a.before.nm)
  assert.match(comparison({ ...entry, keys: [] }, t).error, /Choose/)
  assert.match(comparison({ ...entry, draft: { ...f, withdrawn: true }, keys: ['pts'] }, t).error, /withdrawn/)
  assert.match(
    comparison({ ...entry, active: { ...r, departure: undefined }, keys: ['departure'] }, t).error,
    /requires departure/,
  )
  assert.match(
    comparison({ ...entry, active: { ...r, pts: [...r.pts, f.alternate!] }, keys: ['pts'] }, t).error,
    /alternate/,
  )
  assert.match(comparison({ ...entry, active: { ...r, pts: [r.pts[0]] }, keys: ['pts'] }, t).error, /both ends/)
  assert.deepEqual(
    different({ ...r, budget: { start: 1, taxi: 2 } }, { ...r, budget: { taxi: 2, start: 1 } }),
    [],
  )
})

test('R30 • draft banner and comparison agree after a JSON round trip with reordered keys', () => {
  const copy = {
    ...r,
    pts: r.pts.map((p) => Object.fromEntries(Object.entries(p).reverse()) as Waypoint),
    budget: { taxi: 1, start: 20 },
    note: '',
    timeSource: { from: 'draft' as const, revision: 'another' },
  }
  const draft = { ...f, route: { ...r, budget: { start: 20, taxi: 1 } } }
  assert.deepEqual(different(copy, draft.route), [])
  assert.equal(changed(draft, copy), '')
  assert.equal(changed(draft, { ...copy, alt: 8500 }), 'route or parameters')
})
