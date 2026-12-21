import { altFmt, contains, zoneName, type Coord, type Zone } from './core'
import { sameZone, zoneKey } from './intersections'

export const normalizeSUA = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, '')
// Text references are leads for manual review. Keep the complete identifier
// so that W-237A won't match W-237AB or a suffix of a different designator.
export function areaReference(name: string) {
  const id = normalizeSUA(name)
  if (id.length < 3 || id.length > 100) return () => false
  const pattern = new RegExp('(?:^|[^A-Z0-9])' + id.split('').join('[\\s-]*') + '(?:$|[^A-Z0-9])', 'i')
  return (body: string) => pattern.test(body)
}
export function airspaceResults(zones: Zone[], term: string, limit = 20) {
  const s = normalizeSUA(term)
  if (s.length < 2) return []
  const items = zones
    .filter((z) => z.type === 'sua')
    .map((z) => {
      const name = normalizeSUA(z.n)
      const withSection = normalizeSUA(z.n + ' ' + z.s)
      const rank =
        s === name || s === withSection ? 0 : name.startsWith(s) ? 1 : s.length >= 3 && name.includes(s) ? 2 : 3
      return { z, rank }
    })
    .filter((r) => r.rank < 3)
  return items
    .sort((a, b) => a.rank - b.rank || a.z.n.localeCompare(b.z.n) || a.z.s.localeCompare(b.z.s))
    .slice(0, limit)
    .map((r) => r.z)
}

export function pickedLayers(layers: Zone[], p: Coord, selected?: Zone) {
  const hits = layers.filter((z) => sameZone(z, selected) || contains(z, p))
  const archived = !!selected && !hits.some((z) => sameZone(z, selected))
  if (selected && archived) hits.unshift(selected)
  const priority = (z: Zone) =>
    sameZone(z, selected) ? 0 : z.type === 'sua' ? 1 : z.type === 'tfr' ? 2 : z.type === 'class' ? 3 : 4
  hits.sort((a, b) => priority(a) - priority(b) || a.k.localeCompare(b.k) || a.n.localeCompare(b.n))
  const lead = selected ? hits.shift() : undefined
  const weather = hits.filter((z) => z.type === 'sigmet' || z.type === 'airmet')
  const operational = hits.filter((z) => z.type === 'sua' || z.type === 'tfr')
  const general = hits.filter((z) => z.type === 'class')
  return { lead, operational, general, weather, archived, all: lead ? [lead, ...hits] : hits }
}
export const zoneLimits = (z: Zone) =>
  [
    (z.lx ? 'Above ' : '') + (altFmt(z.lo) || 'Lower unknown'),
    (z.hx ? 'below ' : '') + (altFmt(z.hi) || 'upper unknown'),
  ].join(' – ')
export const boundaryName = (z: Zone) => [z.n || zoneName(z), z.s].filter(Boolean).join(' · ')
export const zoneBounds = (z: Zone) => [
  { lat: z.b[1], lon: z.b[0] },
  { lat: z.b[3], lon: z.b[2] },
]
export function labelPoint(z: Zone): Coord {
  if (z.pos.length === 2 && z.pos.every(Number.isFinite)) return { lon: z.pos[0], lat: z.pos[1] }
  return { lon: (z.b[0] + z.b[2]) / 2, lat: (z.b[1] + z.b[3]) / 2 }
}
export const zoneOption = (z: Zone) => 'zone-' + encodeURIComponent(zoneKey(z))
export const summaryId = (z: Zone) => [zoneName(z), boundaryName(z), zoneLimits(z)].join(' · ')
