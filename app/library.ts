import { fuelGrades, validAirportNote, validProvider, type AirportNote, type Provider } from './fields'
import {
  flightFields,
  validSummary,
  validNotice,
  type Flight,
  type StudySummary,
  type ManualNotice,
} from './flights'
import { validNotes } from './procedures'
import { type Aircraft, validAircraft, validPerformance, utcValue } from './performance'
import { validDensity } from './displayLayers'
import { validLayers } from './chartState'
import { type PlateEntry, validPlate, plateId } from './plateIndex'
import { charts, cycle, routeError, type Route, type SavedRoute, type Waypoint, pointError } from './core'
import { emptyRoute, type Prefs } from './model'

import { type StudyList, validStudyList, checkId } from './studyChecks'
import { type LogEntry, logIssue, logId } from './logEntries'
import { type PrivateDocument, validDocument, documentKey } from './privateDocuments'
export const currentPrefix = 'skyfoil-2-'
export const legacyPrefix = 'skyfoil-1-'
export const initialPrefs: Prefs = { fahrenheit: false, dms: false, opac: 1 }
export type ItemData =
  | Route
  | SavedRoute
  | Prefs
  | Waypoint
  | string
  | PlateEntry
  | Aircraft
  | Flight
  | StudySummary
  | ManualNotice
  | AirportNote
  | Provider
  | PrivateDocument
  | LogEntry
  | StudyList
export type Revision = { key: string; rev: string; parents: string[]; at: number; value: ItemData | null }
export const idText = (value: unknown, max = 120): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim() && !/[\x00-\x1F]/.test(value)
const optionalText = (v: unknown, max = 512) => v == null || (typeof v === 'string' && v.length <= max)
export const favorite = (s: unknown): s is string => idText(s, 10) && /^[A-Z0-9]+$/.test(s)
export function validPoint(p: Waypoint) {
  return (
    !pointError([p]) &&
    idText(p.id, 100) &&
    idText(p.name, 300) &&
    optionalText(p.st, 10) &&
    optionalText(p.type, 80) &&
    optionalText(p.sourceCycle, 12) &&
    optionalText(p.note, 4000) &&
    optionalText(p.via, 100) &&
    optionalText(p.visual, 80) &&
    optionalText(p.edition, 16) &&
    optionalText(p.uid)
  )
}
export function isRoute(value: unknown, min = 0): value is Route {
  if (!value || typeof value !== 'object') return false
  const r = value as Route
  return (
    !routeError(r, min) &&
    validPerformance(r) &&
    validNotes(r.procedures) &&
    r.pts.every(validPoint) &&
    optionalText(r.reviewedCycle, 12) &&
    optionalText(r.savedKey, 140) &&
    optionalText(r.savedRev, 260) &&
    optionalText(r.note, 10000) &&
    optionalText(r.sourceCycle, 12) &&
    (r.timeSource === undefined ||
      (!!r.departure &&
        !!r.timeSource &&
        ['active', 'draft'].includes(r.timeSource.from) &&
        idText(r.timeSource.revision, 256) &&
        optionalText(r.timeSource.title, 120))) &&
    (r.departure == null ||
      (typeof r.departure === 'string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.departure) &&
        utcValue(r.departure) != null))
  )
}
export function savedPlan(v: unknown): v is SavedRoute {
  const r = v as SavedRoute
  return (
    isRoute(r, 1) &&
    (r.pts.length === 1 ? r.incomplete === true : r.incomplete === undefined) &&
    idText(r.name, 120) &&
    idText(r.key) &&
    Number.isSafeInteger(r.ts) &&
    r.ts >= 0 &&
    r.ts < 8640000000000000
  )
}
export function validPrefs(v: unknown): v is Prefs {
  const p = v as Prefs
  return (
    !!p &&
    validDensity(p.density) &&
    (p.grade === undefined || fuelGrades.includes(p.grade)) &&
    (p.byChart === undefined ||
      (typeof p.byChart === 'object' &&
        p.byChart !== null &&
        !Array.isArray(p.byChart) &&
        Object.entries(p.byChart).every(([key, l]) => Object.hasOwn(charts, key) && validLayers(l)))) &&
    (p.presets === undefined ||
      (Array.isArray(p.presets) &&
        p.presets.length <= 20 &&
        new Set(p.presets.map((i) => i?.name)).size === p.presets.length &&
        p.presets.every((i) => i && idText(i.name, 80) && validLayers(i.layers) && validDensity(i.density)))) &&
    (p.metric === undefined || typeof p.metric === 'boolean') &&
    (p.deviceTime === undefined || typeof p.deviceTime === 'boolean') &&
    (p.lowLight === undefined || typeof p.lowLight === 'boolean') &&
    (p.shortcuts === undefined || ['letters', 'alt', 'off'].includes(p.shortcuts)) &&
    typeof p.fahrenheit === 'boolean' &&
    typeof p.dms === 'boolean' &&
    Number.isFinite(p.opac) &&
    p.opac >= 0.25 &&
    p.opac <= 1
  )
}
export function validItem(key: string, value: unknown): boolean {
  if (!idText(key, 220)) return false
  if (key === 'active') return isRoute(value)
  if (key === 'prefs') return validPrefs(value)
  if (key.startsWith('fav/'))
    return favorite(key.slice(4)) && (value === null || (favorite(value) && key === 'fav/' + value))
  if (key.startsWith('plan/')) return value === null || (savedPlan(value) && key === 'plan/' + value.key)
  if (key.startsWith('fieldnote/'))
    return (
      value === null ||
      (validAirportNote(value as AirportNote) && key === 'fieldnote/' + (value as AirportNote).airport)
    )
  if (key.startsWith('provider/'))
    return value === null || (validProvider(value as Provider) && key === 'provider/' + (value as Provider).key)
  if (key.startsWith('flight/')) {
    const f = value as Flight
    return (
      value === null ||
      (!!f &&
        isRoute(f.route, 2) &&
        (!f.alternate || validPoint(f.alternate)) &&
        flightFields(f) &&
        key === 'flight/' + f.key)
    )
  }
  if (key.startsWith('brief/'))
    return (
      value === null || (validSummary(value as StudySummary) && key === 'brief/' + (value as StudySummary).key)
    )
  if (key.startsWith('notice/'))
    return (
      value === null || (validNotice(value as ManualNotice) && key === 'notice/' + (value as ManualNotice).key)
    )
  if (key.startsWith('aircraft/'))
    return value === null || (validAircraft(value) && key === 'aircraft/' + value.key)
  if (key.startsWith('check/'))
    return value === null || (validStudyList(value as StudyList) && key === checkId((value as StudyList).key))
  if (key.startsWith('log/'))
    return value === null || (!logIssue(value as LogEntry) && key === logId((value as LogEntry).key))
  if (key.startsWith('doc/'))
    return value === null || (validDocument(value) && key === documentKey(value.digest))
  if (key.startsWith('plate/'))
    return value === null || (validPlate(value) && key === plateId(value.airport, value.plate[2]))
  if (key.startsWith('point/'))
    return (
      value === null ||
      (validPoint(value as Waypoint) &&
        idText((value as Waypoint).uid) &&
        key === 'point/' + (value as Waypoint).uid)
    )
  return false
}
const newest = (a: Revision, b: Revision) => b.at - a.at || b.rev.localeCompare(a.rev)
function validRevision(r: Revision, key: string) {
  return (
    r &&
    idText(r.rev, 256) &&
    r.rev === key &&
    Number.isSafeInteger(r.at) &&
    r.at >= 0 &&
    r.at < 8640000000000000 &&
    Array.isArray(r.parents) &&
    r.parents.every((x) => idText(x, 256) && x !== r.rev) &&
    validItem(r.key, r.value)
  )
}
export function projectLibrary(rows: Iterable<Revision>) {
  const groups = new Map<string, Revision[]>(),
    heads = new Map<string, Revision[]>(),
    conflicts = new Map<string, Revision[]>()
  for (const r of rows) {
    const values = groups.get(r.key) || []
    values.push(r)
    groups.set(r.key, values)
  }
  const latest: Revision[] = []
  for (const [key, list] of groups) {
    list.sort(newest)
    const retired = new Set(list.flatMap((x) => x.parents))
    const leaves = list
      .filter((v) => !retired.has(v.rev) && !(v.rev.startsWith('legacy:') && list.length > 1))
      .sort((a, b) => Number(b.value === null) - Number(a.value === null) || newest(a, b))
    if (!leaves.length) continue
    heads.set(key, leaves)
    if (
      !key.startsWith('fav/') &&
      leaves.length > 1 &&
      new Set(leaves.map((l) => JSON.stringify(l.value))).size > 1
    )
      conflicts.set(key, leaves)
    latest.push(leaves[0])
  }
  latest.sort(newest)
  const all = <T>(prefix: string) =>
    latest.filter((r) => r.key.startsWith(prefix) && r.value != null).map((r) => r.value as T)
  return {
    groups,
    heads,
    latest,
    conflicts,
    all,
    route: (heads.get('active')?.[0]?.value as Route) || emptyRoute,
    prefs: (heads.get('prefs')?.[0]?.value as Prefs) || initialPrefs,
    plans: all<SavedRoute>('plan/'),
    favorites: all<string>('fav/'),
    custom: all<Waypoint>('point/'),
  }
}
export type Projection = ReturnType<typeof projectLibrary>
export type Disk = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
// One immutable storage key per edit. Different windows never write the
// same key. Parents are what the editor actually saw, not an inferred clock.
export class Journal {
  rows = new Map<string, Revision>()
  pending = new Set<string>()
  broken = new Map<string, string>()
  unavailable = false
  constructor(private open: () => Disk) {
    this.reload()
  }
  view() {
    return {
      ...projectLibrary(this.rows.values()),
      pending: this.pending.size,
      broken: this.broken.size,
      unavailable: this.unavailable,
    }
  }
  reload() {
    const rows = new Map<string, Revision>(),
      broken = new Map<string, string>()
    try {
      const store = this.open()
      for (const name of ['favorites', 'routes', 'prefs', 'plan']) {
        const raw = store.getItem(legacyPrefix + name)
        if (!raw) continue
        const add = (key: string, value: ItemData, at = 0) => {
          const rev = 'legacy:' + key
          if (validItem(key, value)) rows.set(rev, { key, rev, parents: [], value, at })
          else broken.set(name, raw)
        }
        try {
          const v = JSON.parse(raw)
          if (name === 'favorites' && Array.isArray(v)) v.forEach((s, i) => add('fav/' + s, s, v.length - i))
          else if (name === 'routes' && Array.isArray(v)) v.forEach((r) => add('plan/' + r?.key, r, r?.ts || 0))
          else if (name === 'plan' || name === 'prefs') add(name === 'plan' ? 'active' : name, v)
          else broken.set(name, raw)
        } catch {
          broken.set(name, raw)
        }
      }
      const keys = Array.from({ length: store.length }, (_, i) => store.key(i))
      for (const key of keys) {
        if (!key?.startsWith(currentPrefix)) continue
        const raw = store.getItem(key)
        if (!raw) continue
        try {
          const item = JSON.parse(raw) as Revision
          if (validRevision(item, key.slice(currentPrefix.length))) rows.set(item.rev, item)
          else broken.set(key, raw)
        } catch {
          broken.set(key, raw)
        }
      }
      for (const rev of this.pending) {
        const r = this.rows.get(rev)
        if (r) rows.set(rev, r)
      }
      this.rows = rows
      this.broken = broken
      this.unavailable = false
    } catch {
      this.unavailable = true
    }
    return this.view()
  }
  write(view: Projection, key: string, value: ItemData | null, resolve = false) {
    return this.writeAll(view, [{ key, value }], resolve)
  }
  writeAll(view: Projection, items: { key: string; value: ItemData | null }[], resolve = false) {
    if (items.some((i) => !validItem(i.key, i.value)) || new Set(items.map((i) => i.key)).size !== items.length)
      return false
    for (const { key, value } of items) {
      const visible = view.heads.get(key) || []
      const parents =
        resolve || key.startsWith('fav/') || !view.conflicts.has(key) ? visible : visible.slice(0, 1)
      const row: Revision = {
        key,
        rev: crypto.randomUUID(),
        parents: parents.map((r) => r.rev),
        value,
        at: Date.now(),
      }
      this.rows.set(row.rev, row)
      this.pending.add(row.rev)
    }
    return this.flush()
  }
  flush() {
    try {
      const store = this.open()
      for (const id of this.pending) {
        const row = this.rows.get(id)!
        const raw = JSON.stringify(row)
        store.setItem(currentPrefix + id, raw)
        if (store.getItem(currentPrefix + id) !== raw) throw Error('Local write was not retained.')
        this.pending.delete(id)
      }
      this.unavailable = false
      this.shrink(store)
    } catch {
      this.unavailable = true
    }
    return !this.pending.size && !this.unavailable
  }
  // Discard only old, unbranched ancestors (oldest first) after a verified
  // write. Retain recent history and never collect a deletion or a live branch.
  private shrink(store: Disk) {
    const { groups, heads } = projectLibrary(this.rows.values())
    for (const [key, list] of groups) {
      if (list.length < 25 || heads.get(key)?.length !== 1) continue
      const lineage: Revision[] = []
      let node: Revision | undefined = heads.get(key)?.[0]
      while (
        node &&
        node.parents.length <= 1 &&
        !node.rev.startsWith('legacy:') &&
        node.value !== null &&
        lineage.length <= list.length
      ) {
        lineage.push(node)
        node = this.rows.get(node.parents[0])
      }
      if (node && !node.rev.startsWith('legacy:')) continue
      for (const old of lineage.slice(20).reverse()) {
        store.removeItem(currentPrefix + old.rev)
        this.rows.delete(old.rev)
      }
    }
  }
}
export function prepareRoute(r: Route): Route {
  return { ...r, sourceCycle: r.sourceCycle || cycle.plateCycle }
}
export function copyPlan(r: Route, name: string): SavedRoute {
  const {
    savedKey: _key,
    savedRev: _rev,
    incomplete: _incomplete,
    ...data
  } = prepareRoute(r) as Route & { incomplete?: true }
  return {
    ...data,
    ...(r.pts.length === 1 ? { incomplete: true as const } : {}),
    name: name.slice(0, 120),
    ts: Date.now(),
    key: crypto.randomUUID(),
  }
}

// Filter on the saved modification date, not the possibly absent planned departure.
export function filterPlans(
  list: SavedRoute[],
  term: string,
  from: string,
  to: string,
  since = '',
  through = '',
) {
  const includes = (text: string, q: string) => text.toUpperCase().includes(q.trim().toUpperCase())
  return list
    .filter((p) => {
      const date = new Date(p.ts).toISOString().slice(0, 10)
      return (
        (!since || date >= since) &&
        (!through || date <= through) &&
        includes([p.name, p.note, ...p.pts.map((x) => x.id)].join(' '), term) &&
        includes(p.pts[0].id, from) &&
        (!to.trim() || (p.pts.length > 1 && includes(p.pts.at(-1)!.id, to)))
      )
    })
    .sort((a, b) => b.ts - a.ts)
}
