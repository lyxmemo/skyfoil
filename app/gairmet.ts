import { number, zTime, type Zone } from './core'
import { geometry } from './weather'

export type AdvisoryFilters = { hour: number | null; hazard: string; low: number | null; high: number | null }
export const allAdvisories: AdvisoryFilters = { hour: null, hazard: '', low: null, high: null }
export function xmlValue(text: string, key: string) {
  return (
    text
      .split('<' + key + '>')[1]
      ?.split('</' + key + '>')[0]
      ?.trim()
      .replace(/^<!\[CDATA\[|\]\]>$/g, '')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&') || ''
  )
}
const ft = (value: string) => (value === 'SFC' ? 0 : /^\d{1,6}$/.test(value) ? Number(value) : undefined)
const level = (s: string) =>
  s === 'SFC'
    ? 'SFC'
    : s === 'FZL'
      ? 'Freezing level'
      : ft(s) != null
        ? number(ft(s)) + ' ft MSL'
        : 'Unspecified'
export function parseGAirmets(input: string) {
  if (!input.includes('<GAIRMET>') && !/<data\b[^>]*num_results="0"/.test(input)) throw Error('G-AIRMET format')
  const result: Zone[] = []
  for (const m of input.matchAll(/<GAIRMET>([\s\S]*?)<\/GAIRMET>/g)) {
    const body = m[1],
      value = (k: string) => xmlValue(body, k)
    const attr = (k: string) => body.match(new RegExp('\\b' + k + '="([^"]*)"'))?.[1] || ''
    const hazard = body.match(/<hazard[^>]*\btype="([^"]+)"/)?.[1],
      lineOnly = value('geometry_type') === 'LINE'
    const pairs = [...body.matchAll(/<point>(.*?)<\/point>/gs)].map((m) => [
      xmlValue(m[1], 'longitude'),
      xmlValue(m[1], 'latitude'),
    ])
    if (
      !hazard ||
      pairs.length < (lineOnly ? 2 : 3) ||
      pairs.some(
        ([x, y]) =>
          !x || !y || !Number.isFinite(+x) || !Number.isFinite(+y) || Math.abs(+x) > 180 || Math.abs(+y) > 90,
      )
    )
      continue
    const valid = Date.parse(value('valid_time')),
      issued = Date.parse(value('issue_time')),
      to = Date.parse(value('expire_time'))
    const a = attr('level_ft_msl') || attr('min_ft_msl'),
      b = attr('level_ft_msl') || attr('max_ft_msl')
    const product = value('product'),
      tag = value('tag')
    result.push(
      geometry([pairs.flat().map(Number)], {
        type: 'airmet',
        agency: 'NOAA Aviation Weather Center',
        k: 'G-AIRMET',
        id: product + ' ' + tag,
        hazard,
        n: [product, tag, attr('severity'), hazard].filter(Boolean).join(' '),
        lo: level(a),
        hi: level(b),
        minFt: ft(a),
        maxFt: ft(b),
        lineOnly,
        issued,
        forecast: valid,
        to,
        from: issued,
        raw: m[0],
        remarks: value('due_to') || 'Refer to the AWC graphic for details.',
        hours:
          'Forecast ' +
          zTime(valid, true) +
          ' · issued ' +
          zTime(issued, true) +
          ' · bulletin ends ' +
          zTime(to, true),
      }),
    )
  }
  if (input.includes('<GAIRMET>') && !result.length) throw Error('Unusable G-AIRMET geometry')
  return result
}
export function advisoryHours(zones: Zone[]) {
  return [...new Set(zones.map((z) => z.forecast!).filter(Number.isFinite))].sort((a, b) => a - b)
}
export function selectedHour(zones: Zone[], requested: number | null, now: number) {
  const hours = advisoryHours(zones)
  if (requested != null && hours.includes(requested)) return requested
  return hours.find((h) => h >= now) ?? hours.at(-1)
}
export function filterAdvisories(zones: Zone[], filter: AdvisoryFilters, now: number) {
  const h = selectedHour(zones, filter.hour, now)
  return zones.filter(
    (z) =>
      z.forecast === h &&
      (!filter.hazard || filter.hazard === z.hazard) &&
      (filter.low == null || z.maxFt == null || filter.low <= z.maxFt) &&
      (filter.high == null || z.minFt == null || filter.high >= z.minFt),
  )
}
