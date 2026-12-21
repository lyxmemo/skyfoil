import { number, type Encounter, type Pirep } from './core'

type Cloud = [string, number | null]
export type Visibility = { value: number | null; qualifier: '<' | '>' | '+' | '' }
export type CeilingState = 'known' | 'unknown' | 'check' | 'unlimited'

const beforeRemarks = (raw: string) => raw.toUpperCase().split(/\bRMK\b/)[0]
export function readCeiling(
  raw: string,
  layers: Cloud[],
  vv: number | null,
): { ceil: number | null; ceilingState: CeilingState } {
  const body = beforeRemarks(raw)
  const tokens = [...body.matchAll(/(?:^|\s)VV(\d{3}|\/\/\/)(?=\s|$|=)/g)].map((m) => m[1])
  const obscured = layers.filter(([c]) => c === 'OVX' || c === 'VV')
  const bases = obscured.map(([, ft]) => ft).filter((ft): ft is number => ft != null)
  const uncertain = { ceil: null, ceilingState: 'unknown' as const }
  const check = { ceil: null, ceilingState: 'check' as const }
  if (new Set(tokens).size > 1) return check
  if (tokens[0] === '///') return uncertain
  // Some AWC CSV rows put the encoded hundreds in vert_vis_ft, but
  // cloud_base_ft_agl is already in feet. Check against the primary report.
  if (tokens.length || obscured.length || vv != null) {
    const expected = tokens.length ? Number(tokens[0]) * 100 : bases[0]
    if (expected == null) return vv == null ? uncertain : check
    if (bases.some((ft) => ft !== expected) || (vv != null && vv !== expected && vv * 100 !== expected))
      return check
    if (layers.some(([code]) => ['BKN', 'OVC'].includes(code))) return check
    return { ceil: expected, ceilingState: 'known' }
  }
  const ceilings = layers.filter(([c]) => c === 'BKN' || c === 'OVC')
  if (ceilings.some(([, ft]) => ft == null)) return uncertain
  if (ceilings.length) return { ceil: Math.min(...ceilings.map(([, ft]) => ft!)), ceilingState: 'known' }
  if (
    /\b(CLR|SKC|CAVOK|NSC)\b/.test(body) ||
    (layers.length > 0 && layers.every(([c]) => c === 'FEW' || c === 'SCT'))
  )
    return { ceil: null, ceilingState: 'unlimited' }
  return uncertain
}

export function readVisibility(raw: string, field: string): Visibility {
  const g = beforeRemarks(raw).match(/(?:^|\s)([MP]?)(?:(\d{1,2})\s+)?(\d{1,3})(?:\/(\d{1,2}))?SM(?=\s|=|$)/)
  if (g) {
    if (g[4] === '0') return { value: null, qualifier: '' }
    const value = Number(g[2] || 0) + Number(g[3]) / Number(g[4] || 1)
    const qualifier = g[1] === 'M' ? '<' : g[1] === 'P' ? '>' : field === value + '+' ? '+' : ''
    return { value: Number.isFinite(value) ? value : null, qualifier }
  }
  if (/(?:^|\s)\/+SM\b/.test(beforeRemarks(raw))) return { value: null, qualifier: '' }
  const p = field.trim().match(/^([MP<>]?)(\d+(?:\.\d+)?)(\+?)$/)
  if (!p) return { value: null, qualifier: '' }
  return { value: +p[2], qualifier: p[3] ? '+' : p[1] === 'M' || p[1] === '<' ? '<' : p[1] ? '>' : '' }
}
export function visibilityText(v: Visibility) {
  if (v.value === null) return ''
  const amount = String(Math.round(v.value * 1000) / 1000)
  return v.qualifier === '+' ? amount + '+' : v.qualifier + amount
}

export function encounter(raw: string, code: 'IC' | 'TB', values: string[]): Encounter {
  // A PIREP can contain several layers, including NEG at one altitude and
  // positive intensity at another. Never count an unrelated remark as icing.
  const body = raw.toUpperCase().split(/\/\s*RM\b/)[0]
  const groups = [
    ...body.matchAll(
      new RegExp('/\\s*' + code + '\\s*(.*?)(?=/\\s*(?:OV|TM|FL|TP|SK|WX|TA|WV|TB|IC|RM)|$)', 'g'),
    ),
  ].map((m) => m[1])
  const read = (fields: string[]) => {
    const value = fields.join(' ').toUpperCase().replace(/_/g, ' ')
    const negative = /\b(?:NEG|NONE|SMTH|SMOOTH|NIL)\b/.test(value)
    const positive = /\b(?:TRC|TRACE|LGT|LIGHT|MOD|MODERATE|SEV|SEVERE|EXTRM|EXTREME|HVY|HEAVY)\b/.test(value)
    return positive ? (negative ? 'mixed' : 'reported') : negative ? 'negative' : 'unknown'
  }
  const decoded = read(groups)
  return decoded === 'unknown' ? read(values) : decoded
}
export function encounterText(what: 'icing' | 'turbulence', status: Encounter) {
  return status === 'negative'
    ? 'No ' + what
    : status === 'unknown'
      ? 'Unknown'
      : status === 'mixed'
        ? 'Mixed by layer'
        : 'Reported'
}
export function pirepKind(turbulence: Encounter, icing: Encounter) {
  const fields: [string, Encounter][] = [
    ['Turbulence', turbulence],
    ['Icing', icing],
  ]
  const positive = fields
    .filter(([, state]) => state === 'reported' || state === 'mixed')
    .map(([name, s]) => (s === 'mixed' ? name + ' (mixed)' : name))
  const negative = fields
    .filter(([, state]) => state === 'negative')
    .map(([name]) => 'No ' + name.toLowerCase())
  return [...(positive.length ? positive : ['Pilot report']), ...negative].join(' · ')
}
export function pilotAltitude(raw: string, field: string, noLevel = false): Pick<Pirep, 'alt' | 'phase'> {
  const body = raw.toUpperCase()
  const token = body.match(/\/\s*FL\s*(UNKN?|DURC|DURD|\d{3})(?=\s|\/|$|=)/)?.[1]
  const phase =
    token === 'DURC' || /\bDURC\b/.test(body)
      ? 'Climbing'
      : token === 'DURD' || /\bDURD\b/.test(body)
        ? 'Descending'
        : ''
  if (token) return { alt: /^\d{3}$/.test(token) ? String(+token * 100) : '', phase }
  return { alt: !noLevel && /^\d+$/.test(field) && !(+field === 0 && phase) ? field : '', phase }
}
export function altitudeText(p: Pick<Pirep, 'alt' | 'phase'>) {
  return [p.phase, p.alt !== '' ? number(+p.alt) + ' ft MSL' : 'Altitude unknown'].filter(Boolean).join(' · ')
}
