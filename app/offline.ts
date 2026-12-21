import { planRegion, verifiedPlate } from './planView'
import { cycle, cycleEnd, cycleStart } from './core'
import { browserPlate, plateURL, validPlate, type PlateEntry } from './plateIndex'

const cacheName = 'skyfoil-dtpp-1'
export const docEvent = 'skyfoil-plate-cache'
export const available = (item: PlateEntry, now = Date.now()) =>
  item.cycle === cycle.plateCycle && now >= cycleStart && now < cycleEnd
export function asSize(bytes: number) {
  if (!Number.isFinite(bytes)) return 'Size unknown'
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB'
}
export async function cacheIndex() {
  if (!('caches' in globalThis)) throw Error('Local PDF storage unavailable.')
  const cache = await caches.open(cacheName)
  const out: { url: string; bytes: number; cycle: string; file: string }[] = []
  for (const key of await cache.keys()) {
    const uri = new URL(key.url)
    const bundled = uri.pathname.match(/\/plates\/(\d{4})\/([A-Za-z0-9_-]+\.PDF)$/)
    const doc = await cache.match(key)
    if (doc)
      out.push({
        url: uri.pathname + uri.search,
        bytes: Number(doc.headers.get('Content-Length')),
        cycle: uri.searchParams.get('cycle') || bundled?.[1] || '',
        file: uri.searchParams.get('file') || bundled?.[2] || '',
      })
  }
  return out
}
function readURL(item: PlateEntry) {
  return plateURL(item.plate, item.cycle)
}
export function pdfBytes(data: Uint8Array) {
  const text = new TextDecoder()
  return (
    data.length > 16 &&
    data.length <= 20 * 1024 * 1024 &&
    text.decode(data.subarray(0, 5)) === '%PDF-' &&
    text.decode(data.subarray(-1024)).includes('%%EOF')
  )
}
export async function getCopy(item: PlateEntry) {
  if (!available(item)) return
  return cachedBytes(item)
}
// Historical study never makes a network request and never bypasses the
// active-cycle gate above. Require an exact, independently reviewed file.
export async function archivedPlate(item: PlateEntry) {
  if (available(item) || !validPlate(item) || item.plate[0] !== 'IAP') return
  const reg = planRegion(item.airport, item.plate[2], item.cycle)
  if (!reg) return
  const bytes = await cachedBytes(item)
  if (bytes && (await verifiedPlate(bytes, reg.checked[item.cycle]))) return bytes
}
async function cachedBytes(item: PlateEntry) {
  if (!('caches' in globalThis)) return
  try {
    const cache = await caches.open(cacheName)
    const copy = await cache.match(readURL(item))
    if (!copy) return
    const bytes = new Uint8Array(await copy.arrayBuffer())
    if (!pdfBytes(bytes) || String(bytes.length) !== copy.headers.get('Content-Length')) return
    return bytes
  } catch {
    return
  }
}
export async function keepCopy(item: PlateEntry, data?: Uint8Array) {
  if (!available(item)) throw Error('Edition unavailable.')
  if (browserPlate(item.plate[2], item.cycle))
    throw Error('Use the FAA link to save a PDF, then open it in Docs.')
  if (!data) {
    const response = await fetch(readURL(item))
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/pdf'))
      throw Error('FAA PDF unavailable. Check the connection.')
    data = new Uint8Array(await response.arrayBuffer())
  }
  if (!pdfBytes(data) || !available(item)) throw Error('Invalid PDF or inactive edition.')
  const cache = await caches.open(cacheName)
  await cache.put(
    readURL(item),
    new Response(new Uint8Array(data), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(data.length) },
    }),
  )
  if (!(await getCopy(item))) throw Error('Unable to verify the stored copy.')
  window.dispatchEvent(new Event(docEvent))
  return data.length
}
export async function removeCopy(url: string) {
  const cache = await caches.open(cacheName)
  await cache.delete(url)
  window.dispatchEvent(new Event(docEvent))
}
