import { cycle, routeLength, pointError, type Route, type Waypoint, type Catalog } from './core'
import { review } from './planning'

type FixRecord = [string, string, string]
type Transition = { code: string; name: string; path: FixRecord[] }
export type Stage = 'DP' | 'STAR' | 'Approach'
export type Procedure = {
  mode: 'DP' | 'STAR'
  code: string
  type: string
  body: string
  runways: string[]
  path: FixRecord[]
  transitions: Transition[]
  date: string
  rnav: string
}
export type ProcedureNote = {
  airport: string
  stage: Stage
  code: string
  body: string
  runway: string
  transition: string
  source: 'NASR' | 'CIFP' | 'd-TPP'
  cycle: string
  date: string
  legs: string[]
}
export type CodedGroup = {
  stage: Stage
  code: string
  routeType: string
  transition: string
  legs: {
    seq: number
    fix: string
    path: string
    missed: boolean
    mark: string
    qualifier: string
    alt: string
    alt2: string
    speed: string
    region: string
    type: string
  }[]
}
export type CodedIndex = Record<string, CodedGroup[]>
export type Published = {
  kind: 'PFR' | 'CDR'
  id: string
  limits: string
  route: string
  date: string
  nm?: number | null
}
export function validNotes(v: unknown) {
  if (v === undefined) return true
  if (!Array.isArray(v) || v.length > 3) return false
  const ok = (s: unknown) => typeof s === 'string' && s.length <= 250 && !/[\x00-\x1f]/.test(s)
  return (
    v.every(
      (n) =>
        n &&
        ['DP', 'STAR', 'Approach'].includes(n.stage) &&
        ['NASR', 'CIFP', 'd-TPP'].includes(n.source) &&
        [n.airport, n.code, n.cycle, n.date, n.body, n.runway, n.transition].every(ok) &&
        n.airport &&
        n.code &&
        /^\d{4}$/.test(n.cycle) &&
        Array.isArray(n.legs) &&
        n.legs.length < 300 &&
        n.legs.every(ok),
    ) && new Set(v.map((n) => n.stage)).size === v.length
  )
}
export function procedurePoints(p: Procedure, t?: Transition) {
  let points = p.path
  if (t) {
    const [a, b] = p.mode === 'DP' ? [p.path, t.path] : [t.path, p.path]
    if (!a.length || !b.length || a.at(-1)![0] !== b[0][0] || a.at(-1)![2] !== b[0][2]) return
    points = [...a, ...b.slice(1)]
  }
  return points
}
export function procedureWarning(r: Route, n: ProcedureNote) {
  const p = n.stage === 'DP' ? r.pts[0] : r.pts.at(-1)
  return p?.kind !== 'airport' || p.id !== n.airport
    ? 'Endpoint changed. Review this reference.'
    : n.cycle !== cycle.plateCycle
      ? 'Different edition. Review this reference.'
      : ''
}
export function changeNote(r: Route, n: ProcedureNote, remove = false) {
  const list = (r.procedures || []).filter((p) => p.stage !== n.stage)
  return { ...r, procedures: remove ? list : [...list, n] }
}
export function publishedPreview(cat: Catalog, r: Route, p: Published) {
  const first = r.pts[0],
    end = r.pts.at(-1)
  if (!first || !end || first.kind !== 'airport' || end.kind !== 'airport' || r.pts.length < 2)
    return { error: 'Choose airports at both ends.' }
  // Never reinterpret a SID, STAR, radial or coded vector as a similarly named local point.
  const words = p.route.split(/\s+/)
  if (words.some((s) => !/^[A-Z0-9]{2,6}$/.test(s) || (/\d$/.test(s) && !/^[VJQT]\d{1,4}$/.test(s))))
    return { error: 'Review procedures and special instructions manually.' }
  const checked = review(cat, p.route, {}, [first, end], 1)
  if (!checked.points || checked.error)
    return { error: checked.error || 'Further point identification is required.' }
  if (checked.points.some((x) => x.kind === 'airport' || x.kind === 'point'))
    return { error: 'Confirm these identifiers and procedure links manually.' }
  const pts: Waypoint[] = [first, ...checked.points, end]
  const issue = pointError(pts)
  return issue ? { error: issue } : { pts, nm: routeLength(pts) }
}

// Reads selected airport groups only. No coordinates or leg geometry are inferred.
// The fixed-length records are decoded in a worker on the user's own machine.
export function parseCifp(raw: string, edition: string, airports: string[]): CodedIndex {
  const header = raw.slice(0, 132)
  if (
    !header.startsWith('HDR01FAACIFP18') ||
    header.slice(24, 28) !== '0132' ||
    !/^\d{7}$/.test(header.slice(28, 35))
  )
    throw Error('Select an uncompressed FAACIFP18 file.')
  if (header.slice(35, 39) !== edition)
    throw Error('CIFP cycle ' + header.slice(35, 39) + ' does not match ' + edition + '.')
  const accept = new Set(airports),
    out: CodedIndex = {},
    groups = new Map<string, CodedGroup>()
  let line = 0,
    offset = 0,
    count = 0
  while (offset < raw.length) {
    const next = raw.indexOf('\n', offset),
      s = raw.slice(offset, next < 0 ? raw.length : next).replace(/\r$/, '')
    offset = next < 0 ? raw.length : next + 1
    line++
    if (s.length !== 132) throw Error('Incomplete CIFP record at line ' + line + '.')
    if (s.startsWith('HDR')) continue
    count++
    if (s[0] !== 'S' || s[4] !== 'P' || !['D', 'E', 'F'].includes(s[12]) || !['0', '1'].includes(s[38]))
      continue
    const a = s.slice(6, 10).trim()
    if (!accept.has(a) || !/^[A-Z0-9]{2,4}$/.test(a)) continue
    const stage = s[12] === 'D' ? 'DP' : s[12] === 'E' ? 'STAR' : 'Approach'
    const group = s.slice(6, 25) + s.slice(118, 120)
    let g = groups.get(group)
    const code = s.slice(13, 19).trim(),
      routeType = s[19],
      transition = s.slice(20, 25).trim()
    if (!g) {
      g = { stage, code, routeType, transition, legs: [] }
      groups.set(group, g)
      ;(out[a] ??= []).push(g)
    }
    const seq = Number(s.slice(26, 29))
    if (
      !/^\d{3}$/.test(s.slice(26, 29)) ||
      !code ||
      !s.slice(47, 49).trim() ||
      seq <= (g.legs.at(-1)?.seq ?? -1)
    )
      throw Error('Unresolved sequence at ' + a + ' ' + code + '. Check the source.')
    const missed = stage === 'Approach' && (!!g.legs.at(-1)?.missed || s[41] === 'M')
    g.legs.push({
      seq,
      fix: s.slice(29, 34).trim(),
      path: s.slice(47, 49),
      missed,
      mark: s[42].trim(),
      qualifier: s[82].trim(),
      alt: s.slice(84, 89).trim(),
      alt2: s.slice(89, 94).trim(),
      speed: s.slice(99, 102).trim(),
      region: s.slice(34, 36).trim(),
      type: s.slice(36, 38).trim(),
    })
  }
  if (count !== +header.slice(28, 35)) throw Error('CIFP record count does not match the header.')
  return out
}
export function codedLine(l: CodedGroup['legs'][number]) {
  return [
    l.seq,
    l.missed ? 'MISSED' : '',
    l.path,
    l.fix || '—',
    l.region,
    l.type,
    l.mark === 'M' ? 'MAP' : '',
    l.alt && [l.qualifier + l.alt, l.alt2].filter(Boolean).join('/'),
    l.speed && 'SPD ' + l.speed,
  ]
    .filter(Boolean)
    .join(' ')
}
export function codedJoin(transition: CodedGroup, approach: CodedGroup) {
  const a = transition.legs.at(-1),
    b = approach.legs[0]
  return (
    transition.stage === 'Approach' &&
    transition.routeType === 'A' &&
    approach.stage === 'Approach' &&
    transition.code === approach.code &&
    !!a?.fix &&
    a.fix === b?.fix &&
    a.region === b.region &&
    a.type === b.type &&
    b.path === 'IF'
  )
}
