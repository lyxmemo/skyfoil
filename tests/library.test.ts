import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { Journal, copyPlan, initialPrefs, legacyPrefix, type Disk, currentPrefix } from '../app/library'
import { gpxPlans, readSnapshot, preview, snapshot } from '../app/transfer'
import { pointWay, gpxtxt, type Route } from '../app/core'
const route: Route = {
  speed: 123,
  burn: 9.5,
  alt: 4600,
  pts: [pointWay({ lat: 37.1, lon: -120.5 }), pointWay({ lat: 40.2, lon: -121.1 })],
  sourceCycle: '2612',
  note: 'This & that',
}
class Memory implements Disk {
  data = new Map<string, string>()
  fail = false
  get length() {
    return this.data.size
  }
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null
  }
  setItem(k: string, v: string) {
    if (this.fail) throw new DOMException('Quota', 'QuotaExceededError')
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}
test('DA01: migration is non-destructive. Two stale tabs can add, delete and reload independently', () => {
  const disk = new Memory()
  disk.setItem(legacyPrefix + 'favorites', '["KSFO"]')
  const a = new Journal(() => disk),
    b = new Journal(() => disk)
  const oldA = a.view(),
    oldB = b.view()
  assert.ok(b.write(oldB, 'fav/KRNT', 'KRNT'))
  assert.ok(a.write(oldA, 'fav/KSEA', 'KSEA'))
  const expected = ['KRNT', 'KSEA', 'KSFO']
  assert.deepEqual(a.reload().favorites.sort(), expected)
  assert.deepEqual(b.reload().favorites.sort(), expected)
  const stale = a.view()
  b.write(b.view(), 'fav/KSFO', null)
  a.write(stale, 'fav/KSFO', 'KSFO')
  assert.deepEqual(a.reload().favorites.sort(), ['KRNT', 'KSEA'])
  a.write(a.view(), 'fav/KSFO', 'KSFO')
  assert.deepEqual(b.reload().favorites.sort(), expected)
  assert.equal(disk.getItem(legacyPrefix + 'favorites'), '["KSFO"]')
})
test('DA01: unrelated saved plans survive, active/saved conflicts remain selectable, deletion wins over stale edits', () => {
  const disk = new Memory(),
    a = new Journal(() => disk),
    b = new Journal(() => disk)
  const aa = copyPlan(route, 'A'),
    bb = copyPlan(route, 'B')
  a.write(a.view(), 'plan/' + aa.key, aa)
  b.write(b.view(), 'plan/' + bb.key, bb)
  assert.deepEqual(
    a
      .reload()
      .plans.map((p) => p.name)
      .sort(),
    ['A', 'B'],
  )
  const key = 'plan/' + aa.key
  const beforeA = a.view(),
    beforeB = b.reload()
  a.write(beforeA, 'active', route)
  b.write(beforeB, 'active', { ...route, alt: 10000 })
  a.write(beforeA, key, null)
  b.write(beforeB, key, { ...aa, name: 'Edited elsewhere' })
  const state = a.reload()
  assert.equal(state.conflicts.size, 2)
  assert.deepEqual(
    state.plans.map((p) => p.name),
    ['B'],
  )
  assert.equal(state.conflicts.get(key)?.[0]?.value, null)
  const recovered = copyPlan(aa, 'Recovered copy')
  a.write(state, 'plan/' + recovered.key, recovered)
  a.write(state, key, null, true)
  a.write(state, 'active', route, true)
  const after = b.reload()
  assert.deepEqual(after.plans.map((p) => p.name).sort(), ['B', 'Recovered copy'])
  assert.equal(after.conflicts.size, 0)
  assert.deepEqual(after.route, route)
})
test('DA02: blocked, quota-limited, corrupted storage. Session edits survive and retry never masks failure', () => {
  const disk = new Memory()
  let blocked = true
  const j = new Journal(() => {
    if (blocked) throw Error('Security error')
    return disk
  })
  assert.ok(j.view().unavailable)
  assert.equal(j.write(j.view(), 'active', route), false)
  assert.equal(j.view().pending, 1)
  blocked = false
  disk.fail = true
  assert.equal(j.flush(), false)
  assert.deepEqual(j.reload().route, route)
  assert.equal(readSnapshot(JSON.stringify(snapshot(j.view()))).active.note, route.note)
  disk.fail = false
  assert.ok(j.flush())
  assert.deepEqual(new Journal(() => disk).view().route, route)
  disk.setItem(currentPrefix + 'broken', '{')
  disk.setItem(legacyPrefix + 'favorites', 'wrong')
  assert.equal(j.reload().broken, 2)
  assert.ok(j.view().route.pts.length === 2)
})
test('DA01/08: retain recent revisions without resurrecting old records on compaction', () => {
  const disk = new Memory()
  disk.setItem(legacyPrefix + 'plan', JSON.stringify(route))
  const j = new Journal(() => disk)
  for (let speed = 1; speed <= 70; speed++) assert.ok(j.write(j.view(), 'active', { ...route, speed }))
  const next = new Journal(() => disk).view()
  assert.equal(next.route.speed, 70)
  assert.ok(next.groups.get('active')!.length <= 25)
  assert.equal(next.conflicts.size, 0)
})
test('DA07: backup version, exact type/notes, deduplication and invalid drafts', () => {
  const disk = new Memory(),
    j = new Journal(() => disk)
  const plan = copyPlan(route, 'Test')
  for (const [k, v] of [
    ['prefs', initialPrefs],
    ['plan/' + plan.key, plan],
    ['fav/KSEA', 'KSEA'],
    ['active', route],
  ] as const)
    j.write(j.view(), k, v)
  const data = readSnapshot(JSON.stringify(snapshot(j.view())))
  assert.equal(data.version, 2)
  const target = new Journal(() => new Memory()).view(),
    p = preview(data, target)
  assert.deepEqual(p.favorites, ['KSEA'])
  assert.deepEqual(p.plans[0], plan)
  assert.equal(preview(data, j.view()).plans.length, 0)
  for (const invalid of [
    { ...data, version: 8 },
    { ...data, plans: [{ ...plan, burn: 0 }] },
    { ...data, items: [null] },
    { ...data, active: { ...route, pts: [null] } },
    { ...data, favorites: [{}] },
  ])
    assert.throws(() => readSnapshot(JSON.stringify(invalid)))
  assert.deepEqual(j.view().plans, [plan])
})
test('DA07: GPX route import, preserve order, separated tracks, no false airport types, reject malformed XML', () => {
  const parse = (s: string) =>
    gpxPlans(s, new DOMParser() as unknown as Pick<globalThis.DOMParser, 'parseFromString'>)
  const raw = gpxtxt(route),
    items = parse(raw)
  assert.equal(items.length, 1)
  assert.deepEqual(
    items[0].pts.map((p) => [p.id, p.lat, p.lon, p.kind]),
    route.pts.map((p) => [p.id, p.lat, p.lon, p.kind]),
  )
  const j = new Journal(() => new Memory())
  j.write(j.view(), 'plan/' + items[0].key, items[0])
  assert.equal(preview(parse(raw), j.view()).plans.length, 0)
  for (const s of [
    '<gpx/>',
    '<!DOCTYPE foo><gpx/>',
    raw.replace('lat="37.1"', 'lat=""'),
    raw.replace('lat="37.1"', 'lat="0"'),
    raw.replace('lat="37.1"', 'lat="2X"'),
    raw.replace('lat="40.2" lon="-121.1"', 'lat="37.1" lon="-120.5"'),
  ])
    assert.throws(() => parse(s))
  const seg = '<trkseg><trkpt lat="32" lon="-104"/><trkpt lat="31" lon="-97"/></trkseg>'
  assert.equal(parse('<gpx><trk>' + seg + seg + '</trk></gpx>').length, 2)
})

import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { Catalog, toWay, distance, type Airport } from '../app/core'
import { revalidate, reviewed } from '../app/revalidate'
test('DA03: identical identifiers do not replace earlier snapshots across 2612 and 2613', () => {
  const load = (cycle: string) =>
    JSON.parse(gunzipSync(readFileSync('public/aero/' + cycle + '/airports.bin')).toString()) as Airport[]
  const prev = load('2612'),
    current = load('2613')
  const cat = new Catalog()
  cat.airports = current
  cat.indexed = new Map(current.map((a) => [a.id, a]))
  const missing = prev.filter((a) => !cat.indexed.has(a.id))
  const moved = prev.filter((a) => cat.indexed.has(a.id) && distance(a, cat.indexed.get(a.id)!) > 0.01)
  assert.equal(missing.length, 19)
  assert.equal(moved.length, 19)
  const before = { ...route, pts: [...missing, ...moved].map((p) => ({ ...toWay(p), sourceCycle: '2612' })) }
  const issues = revalidate(before, cat)
  for (const id of ['3HO', '72F', '3I2']) assert.equal(issues.find((z) => z.old.id === id)?.reason, 'Missing')
  assert.equal(issues.filter((a) => a.reason === 'Moved').length, 19)
  const i = issues.find((a) => a.reason === 'Moved')!
  const after = reviewed(before, { [i.index]: i.matches[0] })
  assert.notDeepEqual(before.pts[i.index], after.pts[i.index])
  assert.equal(before.pts[0], after.pts[0])
  assert.equal(before.pts[i.index].sourceCycle, '2612')
})

import type { Flight, StudySummary } from '../app/flights'
import { preserveAlternatives } from '../app/transfer'
const baseDraft: Flight = {
  key: 'trip',
  version: 'base',
  rules: 'VFR',
  buffer: 10,
  route: {
    ...route,
    pts: route.pts.map((p, i) => ({ ...p, kind: 'airport', id: i ? 'KHAF' : 'KSQL' })),
    departure: '2026-12-01T12:00',
  },
  cycle: '2612',
  title: 'School',
  updated: 1796112260000,
  withdrawn: false,
  watch: false,
}
const away: Flight = {
  ...baseDraft,
  version: 'away',
  updated: baseDraft.updated + 1500,
  title: 'Away',
  watch: true,
}
const reportFor = (f: Flight, key = 'away'): StudySummary => ({
  flight: f.key,
  version: f.version,
  key,
  at: f.updated,
  cycle: f.cycle,
  rows: [{ area: 'Departure', label: 'Recorded', source: 'Sample', key: 'dep', time: '', raw: f.title }],
  sources: [],
})
test('AC01/DA07: independent offline changes, summaries before drafts, accept or skip, idempotent reimport', () => {
  const disk = new Memory(),
    local = new Journal(() => disk),
    foreignDisk = new Memory(),
    foreign = new Journal(() => foreignDisk)
  local.write(local.view(), 'flight/trip', baseDraft)
  local.write(local.view(), 'brief/away', reportFor(baseDraft))
  foreign.write(foreign.view(), 'flight/trip', away)
  foreign.write(foreign.view(), 'brief/away', reportFor(away))
  const incoming = readSnapshot(JSON.stringify(snapshot(foreign.view())))
  incoming.items.sort((a, b) => a.key.localeCompare(b.key))
  const original = structuredClone(incoming)
  const shown = preview(incoming, local.view())
  assert.equal(shown.items.length, 0)
  assert.equal(shown.draftChoices[0].reports, 1)
  assert.equal(shown.draftChoices[0].local?.version, 'base')
  assert.equal(shown.skipped, 2)
  const accept = new Set([shown.draftChoices[0].id])
  const plan = preview(incoming, local.view(), accept)
  assert.equal(plan.items.length, 2)
  assert.ok(local.writeAll(local.view(), plan.items))
  const state = local.reload()
  const drafts = state.all<Flight>('flight/')
  assert.equal(drafts.length, 2)
  const preserved = drafts.find((f) => f.version === 'away')!
  assert.ok(preserved.forkOf === 'trip' && preserved.key !== 'trip')
  assert.equal(preserved.watch, true)
  assert.deepEqual(
    drafts.find((f) => f.key === 'trip'),
    baseDraft,
  )
  const saved = state.all<StudySummary>('brief/')
  assert.equal(saved.length, 2)
  assert.equal(saved.find((s) => s.version === 'away')?.flight, preserved.key)
  assert.deepEqual(
    saved.find((s) => s.version === 'base'),
    reportFor(baseDraft),
  )
  assert.deepEqual(incoming, original)
  const second = preview(incoming, state)
  assert.equal(second.items.length, 0)
  assert.equal(second.draftChoices.length, 0)
  assert.equal(second.skipped, 2)
  assert.equal(preview(snapshot(state), state).items.length, 0)
})
test('AC01: deleted versions are never silently reactivated, withdrawn copies stay withdrawn, orphan summaries skipped', () => {
  const disk = new Memory(),
    local = new Journal(() => disk)
  local.write(local.view(), 'flight/trip', null)
  const incoming = snapshot(local.view())
  incoming.items.push({ key: 'flight/trip', value: { ...away, withdrawn: true, watch: false } })
  incoming.items.push({ key: 'brief/away', value: { ...reportFor(away), flight: 'missing' } })
  const shown = preview(incoming, local.view())
  assert.equal(shown.items.length, 0)
  assert.equal(shown.draftChoices.length, 1)
  assert.equal(shown.draftChoices[0].local, undefined)
  assert.ok(shown.warnings.some((w) => /without a matching draft/.test(w)))
  const plan = preview(incoming, local.view(), new Set([shown.draftChoices[0].id]))
  assert.equal(plan.items.length, 1)
  assert.notEqual(plan.items[0].key, 'flight/trip')
  assert.ok((plan.items[0].value as Flight).withdrawn)
})
test('DA01: keep both flight revisions from simultaneous tabs and preserve each revision’s matching summary', () => {
  const disk = new Memory(),
    a = new Journal(() => disk),
    b = new Journal(() => disk)
  a.write(a.view(), 'flight/trip', baseDraft)
  b.write(b.view(), 'flight/trip', away)
  a.write(a.view(), 'brief/home', reportFor(baseDraft, 'home'))
  b.write(b.view(), 'brief/away', reportFor(away))
  const state = a.reload()
  const chosen = state.conflicts.get('flight/trip')!.find((r) => (r.value as Flight).version === 'base')!
  const changes = preserveAlternatives(state, 'flight/trip', chosen)
  assert.equal(changes.length, 3)
  assert.ok(a.writeAll(state, changes, true))
  const next = b.reload()
  assert.equal(next.conflicts.size, 0)
  const flights = next.all<Flight>('flight/')
  assert.equal(flights.length, 2)
  for (const saved of next.all<StudySummary>('brief/'))
    assert.equal(flights.find((f) => f.version === saved.version)?.key, saved.flight)
  assert.equal(preview(snapshot(next), next).items.length, 0)
})
test('DA01/02: a single waypoint survives Keep both and can be recovered after a quota failure', () => {
  const disk = new Memory(),
    a = new Journal(() => disk),
    b = new Journal(() => disk)
  a.write(a.view(), 'active', route)
  b.write(b.view(), 'active', { ...route, pts: route.pts.slice(1) })
  const state = a.reload(),
    chosen = state.conflicts.get('active')!.find((r) => (r.value as Route).pts.length === 2)!
  const changes = preserveAlternatives(state, 'active', chosen)
  assert.equal(changes.length, 2)
  disk.fail = true
  assert.equal(a.writeAll(state, changes, true), false)
  assert.equal(a.view().pending, 2)
  assert.equal(a.view().custom.length, 0)
  assert.equal(a.view().plans[0].incomplete, true)
  assert.equal(a.view().plans[0].pts[0].id, route.pts[1].id)
  disk.fail = false
  assert.ok(a.flush())
  assert.equal(b.reload().plans[0].pts[0].id, route.pts[1].id)
  assert.equal(b.view().conflicts.size, 0)
})

import { filterPlans, validItem, validPrefs } from '../app/library'
test('DA07: one airport remains an unfinished plan, keeping its identity, settings and notes', () => {
  const disk = new Memory(),
    j = new Journal(() => disk)
  const a = {
    ...route.pts[0],
    id: 'KPAO',
    kind: 'airport' as const,
    st: 'CA',
    name: 'Palo Alto',
    note: 'Point notes',
  }
  const current = { ...route, pts: [a], speed: 132, departure: '2026-12-22T21:55' }
  const data = { ...snapshot(j.view()), active: current }
  const recovery = preview(readSnapshot(JSON.stringify(data)), j.view())
  assert.equal(recovery.items.length, 0)
  const p = recovery.plans[0]
  assert.equal(p.incomplete, true)
  assert.equal(p.note, route.note)
  assert.equal(p.speed, 132)
  assert.equal(p.departure, current.departure)
  assert.deepEqual(p.pts, [a])
  assert.throws(() => gpxtxt(p))
  assert.equal(j.write(j.view(), 'plan/' + p.key, p), true)
  const state = j.reload()
  assert.equal(state.custom.length, 0)
  assert.equal(state.route.pts.length, 0)
  assert.equal(preview(data, state).plans.length, 0)
  assert.deepEqual(readSnapshot(JSON.stringify(snapshot(state))).plans, [p])
  const done = copyPlan({ ...p, pts: route.pts }, 'Finished')
  assert.equal(done.incomplete, undefined)
  assert.equal(validItem('plan/' + done.key, done), true)
  assert.equal(validItem('plan/' + p.key, { ...p, incomplete: false }), false)
  assert.equal(validItem('plan/' + p.key, { ...p, pts: [] }), false)
})
test('DA07: malformed layer flags, favorites, record keys and timestamps never enter the library', () => {
  const j = new Journal(() => new Memory()),
    backup = snapshot(j.view())
  for (const input of [
    { byChart: [] },
    { byChart: { terminal: [] } },
    { presets: [{ name: 'Bad', layers: {} }] },
    { presets: [{ name: 'Bad', layers: { wx: 'false' } }] },
  ]) {
    assert.equal(validPrefs({ ...initialPrefs, ...input }), false)
    assert.throws(() => readSnapshot(JSON.stringify({ ...backup, prefs: { ...initialPrefs, ...input } })))
  }
  for (const invalid of [
    { directory: 'fake' },
    { created: '2026-02-29T00:00:00.000Z' },
    { favorites: ['KSFO', 'KSFO'] },
    { created: 123 },
  ]) {
    assert.throws(() => readSnapshot(JSON.stringify({ ...backup, ...invalid })))
  }
  assert.equal(validItem('point/undefined', route.pts[0]), false)
  assert.equal(validItem('fav/KSFO', ['KSFO']), false)
})
test('DA08: UTC date filters include the full last day, and combine with both ends and free text', () => {
  const midnight = Date.parse('2026-12-21T00:00Z')
  const dated = (delta: number) => ({ ...copyPlan(route, 'Bay practice'), ts: midnight + delta })
  const a = dated(-1),
    b = dated(0),
    c = dated(86400000 - 1),
    d = dated(86400000)
  const source = [a, b, c, d],
    date = '2026-12-21'
  assert.deepEqual(filterPlans(source, 'practice', a.pts[0].id, a.pts[1].id, date, date), [c, b])
  assert.deepEqual(filterPlans(source, '', '', '', '', date), [c, b, a])
  assert.deepEqual(filterPlans(source, '', '', '', date), [d, c, b])
  assert.deepEqual(filterPlans(source, '', 'missing', '', date), [])
  assert.deepEqual(filterPlans(source, '', '', '', '2026-12-22', date), [])
  assert.deepEqual(source, [a, b, c, d])
})

import { openEdit, editChoice, pointPreview } from '../app/waypointEdit'
import { prepareRoute } from '../app/library'
import { routeLength, geodesic } from '../app/core'
import { newTimeline, travel, record } from '../app/planning'
import { parseEstimate } from '../app/estimates'
import { navlog } from '../app/performance'

test('R01/R32: first-leg preview, single revision, reloaded plan and parsed GPX agree even after undo/redo', () => {
  const airports = JSON.parse(gunzipSync(readFileSync('public/aero/2612/airports.bin')).toString()) as Airport[]
  const a = (id: string) => toWay(airports.find((p) => p.id === id)!)
  const disk = new Memory()
  const journal = new Journal(() => disk)
  const base = prepareRoute({
    speed: 120,
    burn: 9,
    alt: 5500,
    pts: [a('KPAE'), pointWay({ lat: 48.038, lon: -122.403 }), a('0S9'), a('S18')],
  })
  assert.equal(journal.write(journal.view(), 'active', base), true)
  const version = journal.view().heads.get('active')![0].rev
  const edit = { base, revision: version, at: 1, point: geodesic(base.pts[0], base.pts[1], 0.5) }
  const typed = pointWay({ lat: 48.01, lon: -122.45 })
  const select = { type: 'pick' as const, generation: 0, at: 1, point: typed }
  const selected = editChoice(openEdit(edit), select)
  const invalidated = editChoice(selected, { type: 'input' })
  const stale = editChoice(invalidated, select)
  const originalGPX = gpxtxt(base)
  for (const s of [openEdit(edit), invalidated, stale, editChoice(selected, { type: 'leg', at: 2 })]) {
    assert.equal(pointPreview(edit, s, base, version).plan, undefined)
    assert.equal(gpxtxt(new Journal(() => disk).reload().route!), originalGPX)
  }
  const before = disk.length
  assert.equal(parseEstimate('speed', '1001').value, undefined)
  assert.equal(journal.write(journal.view(), 'active', { ...base, speed: 1001 }), false)
  assert.equal(disk.length, before)
  const plan = pointPreview(edit, selected, base, version).plan!
  const route = prepareRoute({ ...base, pts: plan.next })
  assert.equal(plan.nm.toFixed(1), '92.1')
  const copy = copyPlan(route, 'Regression')
  assert.ok(
    journal.writeAll(journal.view(), [
      { key: 'active', value: route },
      { key: 'plan/' + copy.key, value: copy },
    ]),
  )
  const saved = new Journal(() => disk).reload()
  const current = saved.heads.get('active')![0].rev
  assert.equal(pointPreview(edit, selected, saved.route!, current).plan, undefined)
  assert.notEqual(version, current)
  for (const entry of [saved.route!, saved.plans[0]]) {
    assert.equal(entry.speed, 120)
    assert.deepEqual(entry.pts, plan.next)
    assert.equal(routeLength(entry.pts), plan.nm)
    assert.deepEqual(navlog(entry), navlog(route))
    const [parsed] = gpxPlans(
      gpxtxt(entry),
      new DOMParser() as unknown as Pick<globalThis.DOMParser, 'parseFromString'>,
    )
    const positions = (r: Route) => r.pts.map((p) => [p.lat, p.lon])
    assert.deepEqual(positions(parsed), positions(route))
    assert.equal(parsed.pts.length, 5)
    assert.deepEqual(positions(parsed)[1], [plan.point.lat, plan.point.lon])
  }
  const undo = travel(record(newTimeline, base, route, plan.label))!
  assert.deepEqual(undo.plan, base)
  const redo = travel(undo.timeline, true)!
  assert.deepEqual(redo.plan, route)
  assert.equal(gpxtxt(redo.plan), gpxtxt(copy))
})
