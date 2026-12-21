import { pages, siteUrl } from './hosting'
import registrations from './registrations.json'
import type { Plate } from './core'

export const plateGroups: Record<string, string> = {
  APD: 'Airport diagrams',
  IAP: 'Instrument approaches',
  DP: 'Departures',
  STR: 'Arrivals',
  MIN: 'Minimums',
  HOT: 'Hot spots',
  LAH: 'LAHSO',
  CVFP: 'Charted visual approaches',
  ODP: 'Obstacle departures',
  DAU: 'Departure instructions',
}
const designator = /^(?:RWY?|RUNWAY)?(0?[1-9]|[12]\d|3[0-6])([LRC])$/
export function plateTerms(q: string) {
  return q
    .toUpperCase()
    .trim()
    .replace(/\bRUNWAYS?\b/g, 'RWY')
    .split(/[\s,]+/)
    .filter(Boolean)
}
export function plateMatch([k, title]: Plate, terms: string[], airport = '') {
  if (!terms.length) return true
  const text = (k + ' ' + title + ' ' + (plateGroups[k] || '')).toUpperCase()
  return terms.every((t) => {
    const rw = designator.exec(t)
    if (!rw) return airport.includes(t) || text.includes(t)
    for (const match of title.toUpperCase().matchAll(/\b(0?[1-9]|[12]\d|3[0-6])([LRC](?:\s*\/\s*[LRC])*)\b/g)) {
      if (Number(match[1]) === Number(rw[1]) && match[2].includes(rw[2])) return true
    }
    return false
  })
}
export type PlateEntry = {
  airport: string
  plate: Plate
  cycle: string
  page: number
  bound: boolean
  note?: string
  folder?: string
  bookmarks?: number[]
  notices?: string[]
}
export function plateId(airport: string, file: string) {
  return 'plate/' + airport + '/' + file
}
export function packagedPlate(file: string, cycle: string) {
  return (
    Object.hasOwn(registrations, file) &&
    Object.hasOwn(registrations[file as keyof typeof registrations].checked, cycle)
  )
}
export function browserPlate(file: string, cycle: string) {
  return pages && !packagedPlate(file, cycle)
}
export function plateURL(plate: Plate, cycle: string) {
  if (pages) {
    if (!/^\d{4}$/.test(cycle) || !/^[a-zA-Z0-9_-]{1,64}\.PDF$/.test(plate[2])) throw Error('Invalid plate')
    if (browserPlate(plate[2], cycle)) return 'https://aeronav.faa.gov/d-tpp/' + cycle + '/' + plate[2]
    return siteUrl('plates/' + cycle + '/' + plate[2])
  }
  return '/api/plate?cycle=' + encodeURIComponent(cycle) + '&file=' + encodeURIComponent(plate[2])
}
export function validPlate(v: unknown): v is PlateEntry {
  const p = v as PlateEntry
  return (
    !!p &&
    (p.notices === undefined ||
      (Array.isArray(p.notices) &&
        p.notices.length <= 200 &&
        p.notices.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 150))) &&
    (p.note === undefined || (typeof p.note === 'string' && p.note.length <= 4000)) &&
    (p.folder === undefined || (typeof p.folder === 'string' && p.folder.length <= 64)) &&
    (p.bookmarks === undefined ||
      (Array.isArray(p.bookmarks) &&
        p.bookmarks.every((n) => Number.isSafeInteger(n) && n > 0 && n <= 1000))) &&
    typeof p.airport === 'string' &&
    /^[A-Z0-9]{2,8}$/.test(p.airport) &&
    typeof p.cycle === 'string' &&
    /^\d{4}$/.test(p.cycle) &&
    typeof p.bound === 'boolean' &&
    Number.isSafeInteger(p.page) &&
    p.page > 0 &&
    p.page <= 1000 &&
    Array.isArray(p.plate) &&
    p.plate.length === 3 &&
    p.plate.every((s) => typeof s === 'string' && s.length > 0 && s.length < 256) &&
    /^[a-zA-Z0-9_-]{1,64}\.PDF$/.test(p.plate[2])
  )
}
