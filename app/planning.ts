import {
  type Coord,
  type Catalog,
  type Route,
  type Waypoint,
  type Leg,
  toWay,
  routeLength,
  pointError,
  pointGap,
  distance,
} from './core'
import { correctedPlace, exactPlacename, exactSites } from './checkpoints'
import { pointResults, routeTokens } from './places'
import { type Token } from './coordinates'

export function entryAirport(params: URLSearchParams, cat: Catalog, failed = false) {
  const id = (params.get('airport') || '').trim().toUpperCase()
  const airport = cat.indexed.get(id)
  if (failed) return { id, error: 'The airport directory could not load.' }
  if (!params.has('airport')) return { id, airport: cat.indexed.get('KSFO'), default: true }
  if (airport) return { id, airport }
  const outside =
    /^(?:P[AHFPOW][A-Z]{2}|T[IJ][A-Z]{2}|CY[A-Z]{2}|MM[A-Z]{2}|EG[A-Z]{2}|HNL|ANC|OGG|KOA|ITO|LIH|FAI|JNU|SJU)$/.test(
      id,
    )
  return {
    id,
    error: !id
      ? 'The airport link is empty.'
      : outside
        ? id + ' is outside coverage.'
        : 'No match for ' + id + ' in this directory.',
  }
}
export function pointId(p: Waypoint) {
  return [p.kind, p.id, p.lat, p.lon, p.type || ''].join('|')
}
export function mergePoints(pts: Waypoint[]) {
  return pts.reduce<Waypoint[]>((out, p) => {
    if (!out.length || distance(out.at(-1)!, p) >= pointGap) out.push(p)
    return out
  }, [])
}
export type Action = { name: string; before: Route; after: Route }
export type Timeline = { back: Action[]; forward: Action[] }
export const newTimeline: Timeline = { back: [], forward: [] }
export function record(t: Timeline, before: Route, after: Route, name: string): Timeline {
  if (JSON.stringify(before) === JSON.stringify(after)) return t
  return { back: [...t.back.slice(-49), { before, after, name }], forward: [] }
}
export function travel(t: Timeline, redo = false) {
  const prev = redo ? 'forward' : 'back',
    next = redo ? 'back' : 'forward'
  const change = t[prev].at(-1)
  if (!change) return
  return {
    timeline: { ...t, [prev]: t[prev].slice(0, -1), [next]: [...t[next], change] },
    plan: redo ? change.after : change.before,
  }
}

export type Path = { points: Waypoint[]; error?: string; reverse?: boolean }
export function airwayPath(segments: Leg[], from: Waypoint, to: Waypoint, code: string): Path {
  const failure = (error: string) => ({ points: [], error: code + ' · ' + error })
  if (!segments.length) return failure('No local airway data.')
  if (pointId(from) === pointId(to)) return failure('Entry and exit must differ.')
  const paths: Path[] = []
  // Follow the published chain in either order, never jumping over omitted gaps or branching silently.
  for (const reverse of [false, true]) {
    const out = new Map<string, Waypoint[]>()
    for (const leg of segments) {
      if (leg.id !== code) continue
      const a = toWay(reverse ? leg.to : leg.from),
        b = toWay(reverse ? leg.from : leg.to)
      const fromId = pointId(a),
        list = out.get(fromId) || []
      if (!list.some((x) => pointId(x) === pointId(b))) list.push(b)
      out.set(fromId, list)
    }
    const walk = (p: Waypoint, seen: Set<string>, pts: Waypoint[]) => {
      if (paths.length > 1 || pts.length > 300) return
      const here = pointId(p)
      if (here === pointId(to)) {
        paths.push({ points: pts, reverse })
        return
      }
      seen.add(here)
      for (const wp of out.get(here) || [])
        if (!seen.has(pointId(wp))) walk(wp, seen, [...pts, { ...wp, via: code }])
      seen.delete(here)
    }
    walk(from, new Set(), [])
  }
  if (paths.length > 1) return failure('Multiple branches. Specify an intermediate fix.')
  return (
    paths[0] ||
    failure(
      'No continuous chain from ' +
        from.id +
        ' to ' +
        to.id +
        '. Check entry, exit and gaps. Choose fixes or navaids on the airway.',
    )
  )
}
export type Choice = { wp: Waypoint; nm?: number; error?: string }
export type Picks = Record<number, Waypoint>
export type Review = {
  error?: string
  token?: Token
  index?: number
  options?: Choice[]
  ambiguous?: boolean
  hint?: string
  points?: Waypoint[]
  preview?: string
  nm?: number
  provisional?: boolean
}
export function insert(pts: Waypoint[], at: number, added: Waypoint[]) {
  return [...pts.slice(0, at), ...added, ...pts.slice(at)]
}
const airwayCode = /^[VJQT]\d{1,4}$/
export function pairedAirportHint(cat: Catalog, t?: Token) {
  if (!t || (!t.point && !t.error)) return ''
  const words = t.word.split(/[\s,\/]+/)
  if (words.length !== 2 || !words.every((id) => cat.indexed.has(id))) return ''
  return 'For two airports, enter ' + words.join(' DCT ') + ' in FPL.'
}
export function review(
  cat: Catalog,
  raw: string,
  picks: Picks = {},
  base: Waypoint[] = [],
  at = base.length,
  one = false,
  custom: Waypoint[] = [],
): Review {
  const tokens = routeTokens(raw, cat, custom)
  if (!tokens.length) return { error: 'Enter a point, a coordinate pair or a route.' }
  if (one && tokens.length > 1) return { error: 'Choose a single point.' }
  const fields = tokens.map((t, i) => {
    const named = !t.point && !cat.exact(t.word).length && exactPlacename(t.word)
    const choices = named
      ? pointResults(cat, custom, t.word)
      : t.point
        ? [t.point]
        : [...cat.exact(t.word).map(toWay), ...custom.filter((p) => p.id.toUpperCase() === t.word)]
    // Examples such as T03 are exact airport identifiers, even in a longer route.
    const airwayLike = airwayCode.test(t.word)
    const existing = picks[i]
    const approved =
      existing &&
      (choices.length ? choices : pointResults(cat, custom, t.word)).some(
        (c) =>
          pointId(c) === pointId(existing) &&
          c.uid === existing.uid &&
          c.edition === existing.edition &&
          c.name === existing.name &&
          c.visual === existing.visual &&
          c.st === existing.st &&
          c.note === existing.note,
      )
        ? existing
        : undefined
    const via = cat.airways.has(t.word) || (airwayLike && !choices.length)
    return {
      t,
      i,
      via,
      choices,
      wp: approved || (choices.length === 1 && !t.point && !named && !airwayLike ? choices[0] : undefined),
    }
  })
  for (const { via, t, i } of fields) {
    if (t.error) return { token: t, error: t.error, hint: pairedAirportHint(cat, t) }
    if (via && (!fields[i + 1] || fields[i + 1].via || (!i && !base[at - 1]) || fields[i - 1]?.via))
      return { token: t, error: 'Enter ' + t.word + ' between airway points, for example MZB V25 JARRD.' }
  }
  function build(choice?: number, candidate?: Waypoint): Review {
    const points: Waypoint[] = [],
      messages: string[] = []
    let code = ''
    for (const { wp, via, t, choices, i } of fields) {
      if (via) {
        code = t.word
        continue
      }
      const next = choice === i ? candidate : wp || choices[0]
      if (!next) return {}
      if (code) {
        const a = points.at(-1) || base[at - 1]
        const path = airwayPath(cat.airways.get(code) || [], a, next, code)
        if (path.error) return { error: path.error }
        messages.push(
          code + ' ' + a.id + ' → ' + next.id + (path.reverse ? ' (reverse order)' : ' (listed order)'),
        )
        points.push(...path.points)
        code = ''
      } else points.push(next)
    }
    const all = insert(base, at, points)
    const error = pointError(all)
    return { points, error, nm: routeLength(all), preview: messages.length ? messages.join(' · ') : undefined }
  }
  const pending = fields.filter((f) => !f.wp && !f.via)
  if (!pending.length) return build()
  const { choices, t, i } = pending[0]
  // A chart name may also be a published identifier (e.g. PIR). A
  // name match must never suppress a real navaid / airport ambiguity.
  const byIdentifier = !t.point && cat.exact(t.word).length > 0
  const options = choices.length ? choices : pointResults(cat, custom, t.word)
  return {
    token: t,
    index: i,
    hint: byIdentifier && choices.length > 1 ? 'Choose the intended facility or fix.' : correctedPlace(t.word)
      ? 'Did you mean ' + correctedPlace(t.word) + '? Confirm this suggestion.'
      : exactPlacename(t.word)
        ? 'Check the location and source before choosing.'
        : airwayCode.test(t.word)
          ? 'Confirm ' + t.word + ' as an airport. No airway with that exact ID is in this directory.'
          : pairedAirportHint(cat, t),
    ambiguous: choices.length > 1 && (byIdentifier || !exactPlacename(t.word) || exactSites(t.word).length > 1),
    provisional: pending.length > 1,
    error: !choices.length
      ? options.length
        ? 'No exact match for ' + t.word + '. Select a result.'
        : 'Unknown point ' + t.word + '. Check the ID or enter individual fixes.'
      : undefined,
    options: options.map((wp) => {
      const { nm, error } = build(i, wp)
      return { wp, nm, error }
    }),
  }
}
export function detour(pts: Coord[], i: number, p: Coord) {
  const a = pts[i - 1],
    b = pts[i]
  return (a ? distance(a, p) : 0) + (b ? distance(p, b) : 0) - (a && b ? distance(a, b) : 0)
}
