import type { Plate } from './core'
export function endName(id: string) {
  const m = id
    .trim()
    .toUpperCase()
    .match(/^0?([1-9]|[12]\d|3[0-6])([LRC]?)$/)
  return m ? m[1].padStart(2, '0') + m[2] : ''
}
// No inference from magnetic numbers, equipment, or the title of a circling procedure.
export function runwayNames(text: string) {
  const result = new Set<string>()
  for (const match of text
    .toUpperCase()
    .matchAll(
      /\b(?:R(?:WY?|UNWAY)S?)\s*([0-3]?\d[LRC]?(?:\s*(?:\/|-|,|&|\bAND\b|\bOR\b)\s*(?:(?:RWY|RUNWAY)\s*)?(?:[0-3]?\d[LRC]?|[LRC]))*)\b/g,
    )) {
    const tokens = match[1].split(/\s*(?:\/|-|,|&|\bAND\b|\bOR\b)\s*/g)
    let last = ''
    for (const s of tokens) {
      const t = s.replace(/^(?:RWY|RUNWAY)\s*/, '')
      const code = endName(/^[LRC]$/.test(t) && last ? last.slice(0, 2) + t : t)
      if (code) {
        result.add(code)
        last = code
      }
    }
  }
  return [...result]
}
export function procedureIndex(plates: Plate[] | undefined, cycle: string, airport: string) {
  const byEnd = new Map<string, Plate[]>(),
    unassigned: Plate[] = []
  const iaps = plates?.filter((p) => p[0] === 'IAP') || []
  for (const plate of iaps) {
    const ids = runwayNames(plate[1])
    if (!ids.length) unassigned.push(plate)
    for (const id of ids) byEnd.set(id, [...(byEnd.get(id) || []), plate])
  }
  return { byEnd, unassigned, airport, cycle, count: plates ? iaps.length : undefined }
}
