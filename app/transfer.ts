import type { Flight, StudySummary } from './flights'
import type { Revision } from './library'
import { cycle, pointWay, routeError, type Route, type SavedRoute, type Waypoint } from './core'
import { emptyRoute, type Prefs } from './model'
import {
  copyPlan,
  favorite,
  validPrefs,
  validItem,
  savedPlan,
  isRoute,
  idText,
  type ItemData,
  type Projection,
} from './library'

export const exportVersion = 2
export type TransferItem = { key: string; value: ItemData }
export type Snapshot = {
  format: 'Skyfoil'
  version: 2
  created: string
  directory: string
  active: Route
  plans: SavedRoute[]
  favorites: string[]
  prefs: Prefs
  items: TransferItem[]
  alternatives?: TransferItem[]
  recovery?: Record<string, string>
}
export function snapshot(view: Projection, recovery?: Record<string, string>): Snapshot {
  const { route: active, plans, favorites, prefs, latest, conflicts } = view
  const items = latest
    .filter((r) => r.value !== null && r.key !== 'active' && r.key !== 'prefs' && !/^(plan|fav)\//.test(r.key))
    .map(({ key, value }) => ({ key, value: value! }))
  const alternatives = [...conflicts.values()]
    .flatMap((group) => group.slice(1))
    .filter((r) => r.value !== null)
    .map(({ key, value }) => ({ key, value: value! }))
  return {
    format: 'Skyfoil',
    version: exportVersion,
    created: new Date().toISOString(),
    directory: cycle.plateCycle,
    active,
    plans,
    favorites,
    prefs,
    items,
    alternatives,
    ...(recovery && Object.keys(recovery).length ? { recovery } : {}),
  }
}
export function download(name: string, text: string, mime = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: mime }))
  a.download = name.replace(/[^\w. -]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export function readSnapshot(raw: string): Snapshot {
  let data: Snapshot
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Invalid backup JSON.')
  }
  const valid = (entry: TransferItem) => !!entry && entry.value !== null && validItem(entry.key, entry.value)
  if (data?.format !== 'Skyfoil' || data.version !== exportVersion)
    throw Error('Unsupported Skyfoil backup version.')
  if (
    !idText(data.directory) ||
    !/^\d{4}$/.test(data.directory) ||
    !idText(data.created) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(data.created) ||
    !Number.isFinite(Date.parse(data.created)) ||
    new Date(data.created).toISOString() !== data.created ||
    !isRoute(data.active) ||
    !validPrefs(data.prefs) ||
    !Array.isArray(data.favorites) ||
    !data.favorites.every(favorite) ||
    new Set(data.favorites).size !== data.favorites.length ||
    !Array.isArray(data.plans) ||
    !data.plans.every(savedPlan) ||
    !Array.isArray(data.items) ||
    !data.items.every((r) => valid(r) && !/^(plan\/|fav\/|active$|prefs$)/.test(r.key)) ||
    (data.alternatives !== undefined &&
      (!Array.isArray(data.alternatives) || !data.alternatives.every(valid))) ||
    new Set(data.items.map((i) => i.key)).size !== data.items.length ||
    new Set(data.plans.map((p) => p.key)).size !== data.plans.length
  )
    throw Error('Invalid or incomplete backup. No entries imported.')
  return data
}
const children = (el: Element, type: string) =>
  Array.from(el.childNodes).filter((x): x is Element => x.nodeType === 1 && (x as Element).localName === type)
const field = (el: Element, key: string) => children(el, key)[0]?.textContent?.trim()
export function gpxPlans(
  raw: string,
  parser: Pick<DOMParser, 'parseFromString'> = new DOMParser(),
): SavedRoute[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error('XML declarations for external data are not supported.')
  const doc = parser.parseFromString(raw, 'application/xml')
  const root = doc.documentElement
  if (!root || root.localName !== 'gpx' || doc.getElementsByTagName('parsererror').length)
    throw Error('Invalid GPX XML.')
  const records = children(root, 'rte').map((r) => ({ title: field(r, 'name'), nodes: children(r, 'rtept') }))
  for (const track of children(root, 'trk'))
    for (const seg of children(track, 'trkseg'))
      records.push({ title: field(track, 'name'), nodes: children(seg, 'trkpt') })
  if (!records.length)
    throw Error('Choose GPX with an ordered route or track segment. Standalone points have no route order.')
  return records.map(({ title, nodes }, index) => {
    const pts = nodes.map((e, i) => {
      const read = (key: string) => {
        const s = e.getAttribute(key)?.trim()
        if (!s || !/^[-+]?\d+(?:\.\d+)?$/.test(s))
          throw Error('Missing or invalid ' + key + ' at point ' + (i + 1) + '.')
        return Number(s)
      }
      const p = pointWay({ lat: read('lat'), lon: read('lon') })
      p.id = field(e, 'name') || p.id
      p.name = field(e, 'desc') || 'Imported GPX point'
      p.sourceCycle = 'GPX'
      return p
    })
    const r = { ...emptyRoute, pts, sourceCycle: 'GPX' }
    const error = routeError(r, 2)
    if (error || !isRoute(r, 2)) throw Error(error || 'Invalid waypoint names or descriptions.')
    return copyPlan(r, title || 'GPX route ' + (index + 1))
  })
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => JSON.stringify(k) + ':' + canonical(x))
        .join(',') +
      '}'
    )
  return JSON.stringify(v)
}
function fingerprint(p: SavedRoute) {
  const { ts: _ts, key: _key, ...rest } = p
  return canonical(rest)
}
export type DraftChoice = { id: string; local?: Flight; incoming: Flight; keep: boolean; reports: number }
export type ImportPreview = {
  label: string
  gpx: boolean
  items: TransferItem[]
  favorites: string[]
  plans: SavedRoute[]
  skipped: number
  prefs?: Prefs
  warnings: string[]
  draftChoices: DraftChoice[]
}

function fork(f: Flight): Flight {
  // A separate document key permits subsequent edits on either side. The version is
  // part of the original study evidence, so keep it paired with the summary.
  return { ...f, key: crypto.randomUUID(), forkOf: f.forkOf || f.key }
}
function draftIdentity(f: Flight) {
  const { key, forkOf, ...data } = f
  return canonical([forkOf || key, data])
}
function reportIdentity(s: StudySummary) {
  const { key: _key, ...data } = s
  return canonical(data)
}

// Resolve flight IDs before looking at any summaries. Export order can be
// arbitrary and archived summaries can refer to an older version of this draft.
function prepareDrafts(
  records: TransferItem[],
  view: Projection,
  result: ImportPreview,
  keep: ReadonlySet<string>,
) {
  const drafts = records.filter((x) => x.key.startsWith('flight/')).map((x) => x.value as Flight)
  const reports = records.filter((x) => x.key.startsWith('brief/')).map((x) => x.value as StudySummary)
  const taken = new Set(view.heads.keys())
  const known = new Map(view.all<Flight>('flight/').map((f) => [draftIdentity(f), f]))
  const current = new Map(view.all<Flight>('flight/').map((f) => [f.key, f]))
  const exact = new Map<string, string | null>(),
    primary = new Map<string, string | null>()
  const status = (f: Flight, target: string | null) => {
    const pair = f.key + '/' + f.version
    if (!primary.has(f.key)) primary.set(f.key, target)
    if (!exact.has(pair) || !exact.get(pair)) exact.set(pair, target)
  }
  drafts.forEach((f, index) => {
    const identity = draftIdentity(f),
      match = known.get(identity)
    if (match) {
      status(f, match.key)
      result.skipped++
      return
    }
    let target = f
    if (taken.has('flight/' + f.key)) {
      const id = index + '-' + f.key + '-' + f.version
      const choice = {
        id,
        local: current.get(f.key),
        incoming: f,
        keep: keep.has(id),
        reports: reports.filter((s) => s.flight === f.key && s.version === f.version).length,
      }
      result.draftChoices.push(choice)
      if (!choice.keep) {
        status(f, null)
        result.skipped++
        return
      }
      target = fork(f)
    }
    const key = 'flight/' + target.key
    taken.add(key)
    known.set(identity, target)
    current.set(target.key, target)
    status(f, target.key)
    result.items.push({ key, value: target })
  })
  const knownReports = new Set(view.all<StudySummary>('brief/').map(reportIdentity))
  let missing = 0
  for (const r of reports) {
    const pair = r.flight + '/' + r.version
    // Never attach a declined draft's material to the local version.
    const flight = exact.has(pair) ? exact.get(pair) : primary.get(r.flight)
    if (!flight) {
      result.skipped++
      if (!primary.has(r.flight)) missing++
      continue
    }
    let value = { ...r, flight }
    const identity = reportIdentity(value)
    if (knownReports.has(identity)) {
      result.skipped++
      continue
    }
    if (taken.has('brief/' + value.key)) value = { ...value, key: crypto.randomUUID() }
    const key = 'brief/' + value.key
    knownReports.add(identity)
    taken.add(key)
    result.items.push({ key, value })
  }
  if (missing)
    result.warnings.push(
      'Skipped ' +
        missing +
        ' archived ' +
        (missing === 1 ? 'summary' : 'summaries') +
        ' without a matching draft in the backup.',
    )
}

// Use a single validated local write batch when resolving two browser tabs.
// A quota error leaves the whole batch in the session for export and retry.
export function preserveAlternatives(view: Projection, name: string, chosen: Revision) {
  const options = view.conflicts.get(name) || []
  const items: { key: string; value: ItemData | null }[] = []
  if (!options.some((o) => o.rev === chosen.rev)) return items
  const versions = new Set<string>()
  if (name.startsWith('flight/') && chosen.value) versions.add((chosen.value as Flight).version)
  for (const alt of options) {
    if (alt.rev === chosen.rev || !alt.value) continue
    if (isRoute(alt.value, 1)) {
      const r = alt.value as SavedRoute
      const value = copyPlan(
        r,
        (r.name || 'Route').slice(0, 92) + ' · recovered ' + new Date(alt.at).toISOString().slice(0, 16) + 'Z',
      )
      items.push({ key: 'plan/' + value.key, value })
    } else if (name.startsWith('flight/')) {
      const f = fork(alt.value as Flight)
      items.push({ key: 'flight/' + f.key, value: f })
      if (versions.has(f.version)) continue
      versions.add(f.version)
      for (const s of view.all<StudySummary>('brief/')) {
        if (s.flight !== name.slice(7) || s.version !== f.version || view.conflicts.has('brief/' + s.key))
          continue
        items.push({ key: 'brief/' + s.key, value: { ...s, flight: f.key } })
      }
    }
  }
  items.push({ key: name, value: chosen.value })
  return items
}
export function preview(
  source: Snapshot | SavedRoute[],
  view: Projection,
  keep: ReadonlySet<string> = new Set(),
): ImportPreview {
  const existing = new Set(view.plans.map(fingerprint)),
    pins = new Set(view.favorites),
    keys = new Set(view.heads.keys())
  const result: ImportPreview = {
    label: 'GPX',
    gpx: Array.isArray(source),
    plans: [],
    favorites: [],
    items: [],
    skipped: 0,
    warnings: [],
    draftChoices: [],
  }
  function addPlan(p: SavedRoute) {
    const sig = fingerprint(p)
    if (existing.has(sig)) {
      result.skipped++
      return
    }
    existing.add(sig)
    if (keys.has('plan/' + p.key)) p = { ...p, key: crypto.randomUUID() }
    keys.add('plan/' + p.key)
    result.plans.push(p)
  }
  if (Array.isArray(source)) {
    source.forEach(addPlan)
    result.warnings.push(
      'GPX supplies ordered coordinates. Point types, cycle, performance and timing are unknown. Defaults are 120 kt, 9 gph and 5,500 ft.',
    )
    return result
  }
  result.label = 'Backup v' + source.version + ' · ' + source.directory + ' · ' + source.created.slice(0, 10)
  result.prefs = source.prefs
  source.plans.forEach(addPlan)
  prepareDrafts([...source.items, ...(source.alternatives || [])], view, result, keep)
  function addActive(r: Route, title: string) {
    if (!r.pts.length || canonical(view.route) === canonical(r)) return
    // Unfinished plans still own their settings, waypoint identity and notes.
    // Do not turn that first point into an unrelated user waypoint.
    const next = copyPlan(r, title)
    if (
      [...view.plans, ...result.plans].some((p) => fingerprint({ ...next, name: p.name }) === fingerprint(p))
    ) {
      result.skipped++
      return
    }
    addPlan(next)
  }
  function importItem({ key, value }: TransferItem) {
    if (key.startsWith('flight/') || key.startsWith('brief/')) return
    if (key === 'active') {
      addActive(value as Route, 'Recovered active plan')
      return
    }
    if (key.startsWith('plan/')) {
      addPlan(value as SavedRoute)
      return
    }
    if (key === 'prefs' || key.startsWith('fav/')) {
      result.skipped++
      return
    }
    if (key.startsWith('point/')) {
      const p = value as Waypoint
      if (
        [
          ...view.custom,
          ...result.items.filter((i) => i.key.startsWith('point/')).map((i) => i.value as Waypoint),
        ].some(
          (x) => x.id === p.id && x.lat === p.lat && x.lon === p.lon && x.name === p.name && x.note === p.note,
        )
      ) {
        result.skipped++
        return
      }
      const uid = keys.has(key) ? crypto.randomUUID() : key.slice(6)
      key = 'point/' + uid
      value = { ...p, uid }
    }
    if (keys.has(key)) {
      if (canonical(view.heads.get(key)?.[0].value) !== canonical(value))
        result.warnings.push('Kept local version of ' + key + '.')
      result.skipped++
      return
    }
    keys.add(key)
    result.items.push({ key, value })
  }
  for (const s of source.favorites) {
    if (pins.has(s)) result.skipped++
    else {
      result.favorites.push(s)
      pins.add(s)
    }
  }
  source.items.forEach(importItem)
  addActive(source.active, 'Imported active plan')
  source.alternatives?.forEach(importItem)
  if (result.items.some((i) => i.key.startsWith('doc/')))
    result.warnings.push(
      'Documents include notes and details only. Reattach each original PDF in Plates → Docs.',
    )
  if (source.recovery)
    result.warnings.push('The backup includes unverified storage records. They remain in the file only.')
  return result
}
