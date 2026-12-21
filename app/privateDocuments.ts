import { pdfBytes } from './offline'

export type PrivateDocument = {
  digest: string
  title: string
  edition: string
  source: string
  bytes: number
  pages: number
  archived: boolean
  page: number
  folder: string
  note: string
  bookmarks: number[]
  pageNotes: Record<string, string>
  added: number
}
export const documentKey = (id: string) => 'doc/' + id
const filePath = (id: string) => '/private-documents/' + id + '.pdf'
const cacheName = 'skyfoil-documents-1'
const validId = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const field = (s: unknown, n: number) => typeof s === 'string' && s.length <= n && !/[\x00-\x1F]/.test(s)
export function validDocument(value: unknown): value is PrivateDocument {
  const v = value as PrivateDocument
  if (
    !v ||
    !validId(v.digest) ||
    !field(v.title, 160) ||
    !v.title.trim() ||
    !field(v.edition, 80) ||
    !field(v.source, 180) ||
    !field(v.folder, 64) ||
    !Number.isSafeInteger(v.pages) ||
    v.pages < 1 ||
    v.pages > 1000 ||
    !Number.isSafeInteger(v.bytes) ||
    v.bytes <= 16 ||
    v.bytes > 20 * 1024 * 1024 ||
    !Number.isSafeInteger(v.added) ||
    v.added <= 0 ||
    v.added > 8.64e15 ||
    typeof v.archived !== 'boolean' ||
    typeof v.note !== 'string' ||
    v.note.length > 4000
  )
    return false
  const page = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= v.pages
  return (
    page(v.page) &&
    Array.isArray(v.bookmarks) &&
    v.bookmarks.length <= v.pages &&
    v.bookmarks.every(page) &&
    new Set(v.bookmarks).size === v.bookmarks.length &&
    !!v.pageNotes &&
    typeof v.pageNotes === 'object' &&
    !Array.isArray(v.pageNotes) &&
    Object.entries(v.pageNotes).every(
      ([p, s]) => page(+p) && String(+p) === p && typeof s === 'string' && s.length <= 1600,
    ) &&
    JSON.stringify(v.pageNotes).length <= 64000
  )
}
export async function fileId(bytes: Uint8Array) {
  if (!pdfBytes(bytes)) throw Error('Select a complete PDF up to 20 MB.')
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
}
export function matchesDocument(d: PrivateDocument, query: string) {
  const haystack = [d.title, d.folder, d.source, d.edition, d.note, ...Object.values(d.pageNotes)]
    .join(' ')
    .toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => haystack.includes(term))
}
// Synthetic keys only. A missing private document must never trigger a request.
export async function storedDocuments() {
  const cache = await caches.open(cacheName)
  const valid = new Set<string>()
  for (const req of await cache.keys()) {
    const id =
      new URL(req.url).pathname
        .split('/')
        .pop()
        ?.replace(/\.pdf$/, '') || ''
    if (validId(id)) valid.add(id)
  }
  return valid
}
export async function readDocument(item: PrivateDocument) {
  if (!validDocument(item)) throw Error('Invalid document entry.')
  const cache = await caches.open(cacheName)
  const entry = await cache.match(filePath(item.digest))
  if (!entry) throw Error('Reattach your PDF to read it.')
  const bytes = new Uint8Array(await entry.arrayBuffer())
  if (bytes.length !== item.bytes || (await fileId(bytes)) !== item.digest)
    throw Error('File verification failed. Reattach the same edition.')
  return bytes
}
export async function storeDocument(item: PrivateDocument, data: Uint8Array) {
  if (!validDocument(item) || item.bytes !== data.length || item.digest !== (await fileId(data)))
    throw Error('Document does not match. Select the original file.')
  const cache = await caches.open(cacheName)
  await cache.put(
    filePath(item.digest),
    new Response(new Uint8Array(data), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(data.length) },
    }),
  )
  await readDocument(item)
}
export async function detachDocument(item: PrivateDocument) {
  if (!validDocument(item)) throw Error('Invalid document.')
  await (await caches.open(cacheName)).delete(filePath(item.digest))
}
export async function downloadDocument(item: PrivateDocument) {
  const data = await readDocument(item)
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }))
  anchor.download =
    (item.title.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}._ -]/gu, '_') || 'My document') + '.pdf'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 5000)
}
