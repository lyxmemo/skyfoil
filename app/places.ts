import { toWay, type Catalog, type Waypoint } from './core'
import { correctedPlace, exactPlacename } from './checkpoints'
import { customMatches } from './myPoints'
import { tokenize, type Token } from './coordinates'

export function searchPlaces(cat: Catalog, custom: Waypoint[], query: string, limit = 18) {
  const correction=correctedPlace(query)
  const publicPoints = cat
    .find(query, limit)
    .filter((p) => !correction || ('visual' in p && p.visual === exactPlacename(query)?.key))
  const privatePoints = correction ? [] : customMatches(custom, query).slice(0, 8)
  return { publicPoints, privatePoints }
}
export function pointResults(cat: Catalog, custom: Waypoint[], query: string) {
  const { publicPoints, privatePoints } = searchPlaces(cat, custom, query)
  return [...publicPoints.map(toWay), ...privatePoints]
}
// Preserve the original spans, including DCT separators. Explicit ID chains,
// airway syntax and coordinate pairs must retain their old parsing rules.
export function routeTokens(raw: string, cat: Catalog, custom: Waypoint[]) {
  const a = tokenize(raw)
  const out: Token[] = []
  const phrase = (i: number, n: number) =>
    raw
      .slice(a[i].start, a[i + n - 1].end)
      .trim()
      .toUpperCase()
  for (let i = 0; i < a.length; ) {
    let count = 1
    if (!a[i].point && !a[i].error) {
      for (let n = Math.min(12, a.length - i); n > 1; n--) {
        const q = phrase(i, n)
        if (/\bDCT\b|;/.test(q) || a.slice(i, i + n).some((t) => t.error || t.point)) continue
        if (q.includes(',') && !/^[^,]+,\s*[A-Z]{2}$/.test(q)) continue
        if (
          exactPlacename(q) ||
          (!cat.exact(a[i].word).length && custom.some((p) => p.name.toUpperCase() === q))
        ) {
          count = n
          break
        }
      }
    }
    const t = count === 1 ? a[i] : { word: phrase(i, count), start: a[i].start, end: a[i + count - 1].end }
    out.push(t)
    i += count
  }
  if (
    out.length > 1 &&
    !out.some(
      (t) =>
        t.point || t.error || cat.exact(t.word).length || cat.airways.has(t.word) || exactPlacename(t.word),
    ) &&
    !/\bDCT\b|[;,]/i.test(raw) &&
    pointResults(cat, custom, raw).length
  )
    return [{ word: raw.trim().toUpperCase(), start: a[0].start, end: a.at(-1)!.end }]
  return out
}
