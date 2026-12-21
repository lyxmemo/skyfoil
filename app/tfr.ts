import { type Zone, type Coord, tfrLink, number, unpack } from './core'
import type { Notice } from './weather'
import { xmlValue } from './gairmet'

export const detailLink = (id: string) =>
  /^\d\/\d{4}$/.test(id) ? tfrLink + '?page=detail_' + id.replace('/', '_') : tfrLink
export function noticeGroups(notices: Notice[], features: Zone[]) {
  const groups = new Map<string, { notice: Notice; areas: Zone[] }>()
  for (const n of notices) groups.set(n.notam_id, { notice: n, areas: [] })
  for (const feature of features) groups.get(feature.id)?.areas.push(feature)
  return [...groups.values()]
}
export function boundsOf(areas: Zone[]): Coord[] {
  if (!areas.length) return []
  return [
    { lat: Math.min(...areas.map((z) => z.b[1])), lon: Math.min(...areas.map((z) => z.b[0])) },
    { lat: Math.max(...areas.map((z) => z.b[3])), lon: Math.max(...areas.map((z) => z.b[2])) },
  ]
}
export type Schedule = { label: string; from: number; to: number; low: string; high: string }
export type Detail = {
  id: string
  fetched: number
  raw: string
  issued: number
  windows: Schedule[]
  mod: string
}
export type TfrStore = Record<string, { busy?: boolean; data?: Detail; error?: boolean }>
export type TfrPhase = 'Upcoming' | 'In published window' | 'Between windows' | 'Ended' | 'Schedule unknown'
export function tfrPhase(w: Schedule[] | undefined, now: number): TfrPhase {
  if (!w?.length || w.some((x) => !Number.isFinite(x.from) || !Number.isFinite(x.to) || x.from >= x.to))
    return 'Schedule unknown'
  if (w.every((x) => now < x.from)) return 'Upcoming'
  if (w.every((x) => now >= x.to)) return 'Ended'
  if (w.some((x) => now >= x.from && now < x.to)) return 'In published window'
  return 'Between windows'
}
const instant = (s: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z?$/.test(s) ? Date.parse(s.endsWith('Z') ? s : s + 'Z') : NaN
function vertical(area: string, direction: string) {
  const read = (field: string) => xmlValue(area, field + direction)
  const amount = read('valDistVer'),
    unit = read('uomDistVer'),
    basis = read('codeDistVer')
  if (!/^\d+$/.test(amount)) return 'Unknown'
  const mark = read('codeExclVer') === 'EXCLUDE' ? (direction === 'Upper' ? '<' : '>') : ''
  if (unit === 'FL') return mark + 'FL' + amount
  if (unit !== 'FT' || !['ALT', 'HEI'].includes(basis)) return 'See text'
  if (basis === 'HEI' && +amount === 0) return mark + 'SFC'
  return mark + number(+amount) + ' ft ' + (basis === 'HEI' ? 'AGL' : 'MSL')
}
export function parseTfrDetail(xml: string, id: string, mod = '', fetched = Date.now()): Detail {
  const metadata = xml.split('<TfrNot>')[0]
  const key =
    xmlValue(metadata, 'dateIndexYear').slice(-1) + '/' + xmlValue(metadata, 'noSeqNo').padStart(4, '0')
  const raw = xmlValue(xml, 'txtDescrUSNS') || xmlValue(xml, 'txtDescrTraditional')
  if (!/^\d\/\d{4}$/.test(id) || id !== key || !raw || !raw.includes(id)) throw Error('Mismatched FDC notice')
  const windows: Schedule[] = []
  // Names on the schedule can outnumber the WFS geometries. Keep these
  // datasets grouped by notice, without assigning an area by array index.
  for (const [, area] of xml.matchAll(/<aseTFRArea>([\s\S]*?)<\/aseTFRArea>/g)) {
    const intervals = [...area.matchAll(/<ScheduleGroup>([\s\S]*?)<\/ScheduleGroup>/g)]
    for (const [, window] of intervals.length ? intervals : [['', '']]) {
      const starts = instant(xmlValue(window, 'dateEffective')),
        ends = instant(xmlValue(window, 'dateExpire'))
      const verified =
        xmlValue(metadata, 'codeDailyOper') !== 'true' && xmlValue(window, 'isTimeSeparate') !== 'TRUE'
      windows.push({
        label: xmlValue(area, 'txtName') || 'Area ' + (windows.length + 1),
        from: verified ? starts : NaN,
        to: verified ? ends : NaN,
        low: vertical(area, 'Lower'),
        high: vertical(area, 'Upper'),
      })
    }
  }
  windows.sort((a, b) => a.from - b.from)
  return { id, raw, windows, mod, fetched, issued: instant(xmlValue(metadata, 'dateIssued')) }
}
export async function getTfrDetail(id: string, mod: string) {
  const response = await fetch('/api/briefing?product=tfr-detail&id=' + encodeURIComponent(id), {
    signal: AbortSignal.timeout(22000),
  })
  if (!response.ok) throw Error('Notice not available')
  const fetched = Date.parse(response.headers.get('X-Fetched-At') || '') || Date.now()
  return parseTfrDetail(unpack(new Uint8Array(await response.arrayBuffer())), id, mod, fetched)
}
export function enrichTfr(areas: Zone[], notices: Notice[], details: TfrStore, now: number) {
  return areas
    .map((z) => {
      const entry = details[z.id]
      const d = entry?.data
      const notice = notices.find((n) => n.notam_id === z.id)
      const phase =
        d &&
        !entry.error &&
        d.mod === notice?.mod_abs_time &&
        now >= d.fetched - 60_000 &&
        now - d.fetched < 20 * 60000
          ? tfrPhase(d.windows, now)
          : 'Schedule unknown'
      return { ...z, phase }
    })
    .filter((z) => z.phase !== 'Ended')
}
