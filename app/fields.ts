import { fuelNames, type Airport, type Runway } from './core'
import { quantity } from './units'

// FAA airport master records list pads and balloonports in the runway table.
// A single "X" record with no dimensions at some fields has no opposite end.
export function surfaceKind(r: Runway) {
  if (r.id.includes('/')) return 'Runway'
  if (r.id.startsWith('H')) return 'Helipad'
  if (/^B\d+$/.test(r.id)) return 'Balloonport'
  return 'FAA record'
}
export function diagramEnds(r: Runway) {
  const kind = surfaceKind(r)
  const expected = kind === 'Runway' ? 2 : kind === 'Helipad' || kind === 'Balloonport' ? 1 : 0
  const valid = r.ends.filter((e) => Number.isFinite(e.p[0]) && Number.isFinite(e.p[1]))
  if (valid.length !== expected || !expected) return []
  if (expected === 2 && valid[0].p[0] === valid[1].p[0] && valid[0].p[1] === valid[1].p[1]) return []
  return valid
}
export function surfaceSummary(rows: Runway[]) {
  const categories = (['Runway', 'Helipad', 'Balloonport', 'FAA record'] as const)
    .map((label) => ({ label, items: rows.filter((r) => surfaceKind(r) === label) }))
    .filter((v) => v.items.length)
  const primary = categories[0],
    extra = categories
      .slice(1)
      .map((v) => quantity(v.items.length, v.label === 'FAA record' ? 'other record' : v.label.toLowerCase()))
  const longest = Math.max(0, ...(primary?.items || []).map((r) => r.length))
  const missing = rows.filter((r) => surfaceKind(r) !== 'FAA record' && !diagramEnds(r).length).map((r) => r.id)
  return {
    label: primary ? primary.label + 's' : 'Runways',
    count: primary?.items.length || 0,
    longest,
    extra: extra.join(' · '),
    totals: categories
      .map((v) => quantity(v.items.length, v.label === 'FAA record' ? 'other record' : v.label.toLowerCase()))
      .join(' · '),
    missing,
  }
}
export type FacilityFilter = { kind: string; access: string; tower: string }
export const publicFields: FacilityFilter = { kind: 'A', access: 'public', tower: '' }
export function facilityMatch(a: Airport, { kind, access, tower }: FacilityFilter) {
  return (
    (!kind || kind === a.kind) &&
    (!access || a.pub === (access === 'public')) &&
    (!tower || a.tw === (tower === 'yes'))
  )
}
export type FieldInfo = {
  manager: string
  attention: string[]
  fuel: string
  other: string
  tie: string
  hangar: string
  landing: string
  airframe: string
  engine: string
  notam: string
  remarks: [string, string][]
}
export const towerHours = (hours: string) =>
  hours === '24' ? '24 hours' : hours ? hours + ' · local time' : 'Hours unknown'
export const services = [
  '100LL',
  'Jet A',
  'Hangar',
  'Tie-down',
  'Airframe',
  'Engine',
  'Rental',
  'Instruction',
] as const
export type GroundService = (typeof services)[number]
export function fieldService(v: FieldInfo, k: GroundService) {
  if (k === '100LL' || k === 'Jet A')
    return fuelNames(v.fuel)
      .split(', ')
      .some((item) => (k === '100LL' ? item === k : item.startsWith(k)))
  if (k === 'Hangar' || k === 'Tie-down') return (k === 'Hangar' ? v.hangar : v.tie) === 'Y'
  if (k === 'Airframe' || k === 'Engine')
    return ['MAJOR', 'MINOR'].includes(k === 'Airframe' ? v.airframe : v.engine)
  return v.other.split(',').includes(k === 'Rental' ? 'RNTL' : 'INSTR')
}
export const fuelGrades = ['100LL', 'Jet A', 'Jet A-1', 'UL94', 'MOGAS'] as const
export type FuelGrade = (typeof fuelGrades)[number]
export type Price = {
  grade: FuelGrade
  price: number
  currency: string
  unit: 'US gal' | 'L'
  tax: 'Included' | 'Excluded' | 'Unknown'
  kind: 'Retail' | 'Contract'
  observed: number
  expires: number
}
export type Provider = {
  key: string
  airport: string
  name: string
  contact: string
  source: string
  hours: string
  checked: number
  offer: GroundService[]
  absent: GroundService[]
  quote?: Price
}
export type AirportNote = { airport: string; text: string; cycle: string; updated: number }
const str = (s: unknown, max = 160) => typeof s === 'string' && s.length <= max
const date = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0 && Number(n) < 8640000000000000
const code = (s: unknown) => str(s, 10) && /^[A-Z0-9]+$/.test(s as string)
export const validAirportNote = (n: AirportNote) =>
  !!n &&
  code(n.airport) &&
  str(n.text, 6000) &&
  !!n.text.trim() &&
  str(n.cycle, 4) &&
  /^\d{4}$/.test(n.cycle) &&
  date(n.updated)
export function validQuote(q: Price) {
  return (
    !!q &&
    fuelGrades.includes(q.grade) &&
    Number.isFinite(q.price) &&
    q.price >= 0 &&
    q.price <= 1e5 &&
    str(q.currency, 3) &&
    /^[A-Z]{3}$/.test(q.currency) &&
    ['US gal', 'L'].includes(q.unit) &&
    ['Included', 'Excluded', 'Unknown'].includes(q.tax) &&
    ['Retail', 'Contract'].includes(q.kind) &&
    date(q.observed) &&
    date(q.expires) &&
    q.expires > q.observed
  )
}
export function validProvider(v: Provider) {
  return (
    !!v &&
    code(v.airport) &&
    str(v.key, 90) &&
    /^[\w-]+$/.test(v.key) &&
    str(v.name) &&
    !!v.name.trim() &&
    str(v.contact, 260) &&
    str(v.source, 240) &&
    !!v.source.trim() &&
    str(v.hours, 240) &&
    date(v.checked) &&
    Array.isArray(v.offer) &&
    Array.isArray(v.absent) &&
    [...v.offer, ...v.absent].every((k) => services.includes(k)) &&
    new Set([...v.offer, ...v.absent]).size === v.offer.length + v.absent.length &&
    (!v.quote || validQuote(v.quote))
  )
}
export function priceState(q: Price | undefined, now: number) {
  if (!q) return 'No quote'
  if (q.observed > now) return 'Future date'
  if (q.expires <= now) return 'Expired'
  return q.kind
}
export function priceText(q: Price) {
  return q.grade + ' · ' + q.currency + ' ' + q.price.toFixed(2) + '/' + q.unit
}
export function latestPrices(list: Provider[], now: number, grade: FuelGrade) {
  const map = new Map<string, Provider>()
  for (const p of list) {
    const q = p.quote
    if (!q || q.grade !== grade || priceState(q, now) !== 'Retail') continue
    const prior = map.get(p.airport)?.quote
    if (!prior || prior.observed < q.observed) map.set(p.airport, p)
  }
  return map
}
