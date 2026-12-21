import { siteUrl } from './hosting'
import editions from './sectional.json'
import type { Chart } from './core'

const boundary = (date: string) => Date.parse(date + 'T09:01:00Z')

export function selectSectional(now: number) {
  return editions.filter((ed) => boundary(ed.effective) <= now).at(-1) ?? editions[0]
}
export const sectional = selectSectional(Date.now())
export const sectionalInDate = (now: number) =>
  now >= boundary(sectional.effective) && now < boundary(sectional.next)

const coverage = new Set(sectional.tiles)
export const hasSectionalTile = (z: number, x: number, y: number) => coverage.has([z, x, y].join('-'))
export const isOverview = (chart: Chart, zoom: number) => chart === 'sectional' && zoom <= 7

// Each local XYZ cell covers 256 logical pixels at its own level. Its 512
// source pixels sample the same area as four children from a 256 px grid.
export function overviewLevel(zoom: number, ratio: number) {
  const desired = zoom + Math.log2(Math.max(1.65, ratio) / 2)
  return Math.max(3, Math.min(7, Math.ceil(desired - 0.1)))
}

export function overviewUrl(z: number, x: number, y: number) {
  return siteUrl('sectional/') + sectional.effective + '/' + [z, x, y].join('-') + '.webp'
}
