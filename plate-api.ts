import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import cycles from './app/cycles.json' with { type: 'json' }

const indices = new Map<string, Set<string>>()
export function validFile(params: URLSearchParams, now: number, index?: (id: string) => Buffer) {
  const cycle = params.get('cycle') || '',
    file = params.get('file') || ''
  if (
    params.getAll('cycle').length !== 1 ||
    params.getAll('file').length !== 1 ||
    [...params].length !== 2 ||
    !/^[a-zA-Z0-9_-]{1,64}\.PDF$/.test(file)
  )
    return
  const current = cycles.find(
    (c) =>
      c.plateCycle === cycle &&
      Date.parse(c.effective + 'T09:01Z') <= now &&
      Date.parse(c.next + 'T09:01Z') > now,
  )
  if (!current) return
  if (!indices.has(cycle)) {
    const zipped = index ? index(cycle) : readFileSync(join(process.cwd(), 'public/aero', cycle, 'plates.bin'))
    const rows = JSON.parse(gunzipSync(zipped).toString()) as Record<string, string[][]>
    indices.set(cycle, new Set(Object.values(rows).flatMap((list) => list.map((p) => p[2]))))
  }
  if (!indices.get(cycle)?.has(file)) return
  return 'https://aeronav.faa.gov/d-tpp/' + cycle + '/' + file
}
export async function getPlate(params: URLSearchParams, index?: (id: string) => Buffer, now = Date.now()) {
  const no = (status: number) =>
    new Response('Chart unavailable.', { status, headers: { 'Cache-Control': 'no-store' } })
  try {
    const url = validFile(params, now, index)
    if (!url) return no(404)
    const r = await fetch(url, {
      headers: { accept: 'application/pdf', 'User-Agent': 'Skyfoil-local/1.1 (study viewer)' },
      signal: AbortSignal.timeout(22000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (!r.ok || !r.body || !/^application\/pdf\b/i.test(r.headers.get('content-type') || '')) return no(502)
    const chunks: Uint8Array[] = [],
      limit = 20 * 1024 * 1024,
      reader = r.body.getReader()
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((size += value.length) > limit) {
        await reader.cancel()
        return no(502)
      }
      chunks.push(value)
    }
    const data = Buffer.concat(chunks)
    if (data.subarray(0, 5).toString() !== '%PDF-' || !data.subarray(-1024).includes('%%EOF')) return no(502)
    return new Response(data, {
      headers: {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  } catch {
    return no(502)
  }
}
