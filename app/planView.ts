import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PlateEntry } from './plateIndex'
import { cycle, cycleStart, cycleEnd, type Plate } from './core'
import table from './registrations.json'

export type Calibration = {
  airport: string
  clip: number[][]
  world: number[]
  poly: number[][]
  checked: Record<string, string>
  controls: (number | string)[][]
  residual: number
  maxOffset: number
}
export type PlanView = {
  entry: PlateEntry
  image: HTMLCanvasElement
  world: number[]
  opacity: number
  hidden?: boolean
}
export const calibrations: Record<string, Calibration> = table
export function planRegion(airport: string, file: string, edition: string) {
  const region = Object.hasOwn(calibrations, file) && calibrations[file]
  return region && region.airport === airport && Object.hasOwn(region.checked, edition) ? region : undefined
}
export function overlayReason(
  entry: Pick<PlateEntry, 'plate' | 'airport' | 'cycle'>,
  time: number,
  page = 1,
  clockWarning = false,
) {
  if (clockWarning || !Number.isFinite(time) || time < cycleStart) return 'Check clock or effective date'
  if (time >= cycleEnd || cycle.plateCycle !== entry.cycle) return 'Edition changed or expired'
  if (page !== 1) return 'Plan view is on page 1 only'
  if (entry.plate[0] !== 'IAP') return 'No reviewed approach plan'
  if (!planRegion(entry.airport, entry.plate[2], entry.cycle)) return 'Plan scale and crop unverified'
  return ''
}
export function canPlace(entry: PlateEntry, time: number, page: number) {
  return !overlayReason(entry, time, page)
}
export function overlayCount(airport: string, plates: Plate[], time: number, clockWarning = false) {
  const approaches = plates.filter((p) => p[0] === 'IAP')
  const reviewed = approaches.filter((p) => !!planRegion(airport, p[2], cycle.plateCycle)).length
  const eligible = approaches.filter(
    (plate) => !overlayReason({ airport, plate, cycle: cycle.plateCycle }, time, 1, clockWarning),
  ).length
  return { approaches: approaches.length, reviewed, eligible }
}
export function cropExtent(world: number[]) {
  const [a, b] = regionBounds(world)
  return [a, b].map((p) => p.lat.toFixed(2) + '°N ' + (-p.lon).toFixed(2) + '°W').join(' – ')
}
export async function verifiedPlate(bytes: Uint8Array, expected: string) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('') === expected
}
export function pageCoord(c: number[], u: number, v: number) {
  return (
    c[0] +
    c[1] * u +
    c[2] * v +
    c[3] * u * u +
    c[4] * u * v +
    c[5] * v * v +
    c[6] * u * u * u +
    c[7] * u * u * v +
    c[8] * u * v * v +
    c[9] * v * v * v
  )
}
export function regionBounds(world: number[]) {
  const [x, y, x1, y1] = world
  const latitude = (w: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * w))) * 180) / Math.PI
  return [
    { lon: x * 360 - 180, lat: latitude(y) },
    { lon: x1 * 360 - 180, lat: latitude(y1) },
  ]
}
// Build a north-up image once. The reviewed clip is applied before the
// inverse lookup. Never stretch an unregistered inset over the base map.
export async function renderPlanView(doc: PDFDocumentProxy, entry: PlateEntry): Promise<PlanView> {
  const cal = planRegion(entry.airport, entry.plate[2], entry.cycle)
  if (
    !cal ||
    doc.numPages !== 1 ||
    !canPlace(entry, Date.now(), 1) ||
    !(await verifiedPlate(await doc.getData(), cal.checked[entry.cycle]))
  )
    throw Error('File not reviewed')
  const source = document.createElement('canvas'),
    image = document.createElement('canvas')
  const page = await doc.getPage(1),
    scale = 4
  const view = page.getViewport({ scale: scale * 1.5 })
  if (
    view.rotation ||
    Math.abs(view.width / scale - 581.04) > 0.02 ||
    Math.abs(view.height / scale - 891) > 0.02
  )
    throw Error('Unexpected size')
  const xs = cal.clip.map((v) => v[0]),
    ys = cal.clip.map((v) => v[1]),
    left = Math.min(...xs),
    top = Math.min(...ys)
  source.width = (Math.max(...xs) - left) * scale
  source.height = (Math.max(...ys) - top) * scale
  try {
    const g = source.getContext('2d', { willReadFrequently: true })!
    await page.render({ canvas: source, viewport: view, transform: [1, 0, 0, 1, -left * scale, -top * scale] })
      .promise
    g.globalCompositeOperation = 'destination-in'
    g.fillStyle = 'black'
    g.beginPath()
    for (const [x, y] of cal.clip) g.lineTo((x - left) * scale, (y - top) * scale)
    g.closePath()
    g.fill()
    const src = g.getImageData(0, 0, source.width, source.height)
    const pixels = new Uint32Array(src.data.buffer)
    const [wx, wy, X, Y] = cal.world
    const factor = 1550 / Math.max(X - wx, Y - wy)
    const w = (image.width = Math.ceil((X - wx) * factor)),
      h = (image.height = Math.ceil((Y - wy) * factor))
    const dest = image.getContext('2d')!,
      data = dest.createImageData(w, h),
      out = new Uint32Array(data.data.buffer)
    for (let j = 0; j < h; j++) {
      const v = (j + 0.5) / h
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w
        const x = Math.floor((pageCoord(cal.poly[0], u, v) - left) * scale)
        const y = Math.floor((pageCoord(cal.poly[1], u, v) - top) * scale)
        if (x >= 0 && x < source.width && y >= 0 && y < source.height)
          out[j * w + i] = pixels[y * source.width + x]
      }
    }
    dest.putImageData(data, 0, 0)
    return { image, world: cal.world, entry: { ...entry, page: 1 }, opacity: 0.68 }
  } finally {
    source.width = source.height = 1
  }
}
