import test from 'node:test'
import assert from 'node:assert/strict'
import {
  type PrivateDocument,
  documentKey,
  readDocument,
  storeDocument,
  detachDocument,
  validDocument,
  matchesDocument,
  fileId,
} from '../app/privateDocuments'
import { projectLibrary, validItem } from '../app/library'
import { snapshot, readSnapshot, preview } from '../app/transfer'
const bytes = new TextEncoder().encode('%PDF-1.7\nsample edition A\n%%EOF')
const other = new TextEncoder().encode('%PDF-1.7\nsample edition B\n%%EOF')
async function make(): Promise<PrivateDocument> {
  return {
    title: 'Bay study',
    edition: '3.1',
    source: 'Local',
    folder: 'Home',
    added: Date.now(),
    pageNotes: { 2: 'Remember this example' },
    page: 2,
    bookmarks: [2],
    note: 'Private',
    archived: false,
    bytes: bytes.length,
    pages: 4,
    digest: await fileId(bytes),
  }
}
test('CH05: validate page notes, search, file identity, transfer and reattachment warning', async () => {
  const d = await make(),
    key = documentKey(d.digest)
  assert.ok(validDocument(d))
  assert.ok(validItem(key, d))
  assert.ok(validItem(key, { ...d, archived: true }))
  assert.ok(!validItem(key + '7', d))
  assert.ok(matchesDocument(d, 'home 3.1 example'))
  assert.ok(!matchesDocument(d, 'missing text'))
  for (const patch of [
    { pages: 1 },
    { added: NaN },
    { bookmarks: [0] },
    { pageNotes: { 5: 'missing page' } },
    { title: '' },
    { source: 7 },
    { digest: 'not a file' },
    { page: 1.9 },
    { note: 'a'.repeat(4001) },
  ]) {
    assert.equal(validDocument({ ...d, ...patch }), false)
  }
  const view = projectLibrary([{ key, value: d, parents: [], at: 1, rev: 'valid' }])
  const backup = readSnapshot(JSON.stringify(snapshot(view)))
  assert.deepEqual(backup.items[0], { key, value: d })
  assert.equal(preview(backup, view).skipped, 1)
  assert.match(preview(backup, projectLibrary([])).warnings.join(' '), /Reattach/)
})
test('CH05: cached files never use a network fallback or accept a different edition', async () => {
  const doc = await make()
  const store = new Map<string, Response>()
  const cache = {
    put: async (key: string, v: Response) => store.set(key, v),
    match: async (key: string) => store.get(key)?.clone(),
    delete: async (key: string) => store.delete(key),
  }
  const saved = globalThis.caches
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } })
  try {
    await assert.rejects(readDocument(doc), /Reattach/)
    await assert.rejects(storeDocument(doc, other), /does not match/)
    await assert.rejects(fileId(new Uint8Array(100)), /PDF/)
    await storeDocument(doc, bytes)
    assert.deepEqual(await readDocument(doc), bytes)
    store.set([...store.keys()][0], new Response(other))
    await assert.rejects(readDocument(doc), /verification/)
    await detachDocument(doc)
    assert.equal(store.size, 0)
  } finally {
    Object.defineProperty(globalThis, 'caches', { configurable: true, value: saved })
  }
})
