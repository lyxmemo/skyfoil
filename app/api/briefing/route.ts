// Keep the publisher's gzipped bulk products intact. The client decodes them
// once for the entire map, without making an upstream request per airport.
export const dynamic = 'force-dynamic'
import { indexUrl } from '../../imagery.js'
import { stormApi } from '../../../storm-api.js'
const AWC = 'https://aviationweather.gov/data/cache/'
const sources: Record<string, [string, number]> = {
  metar: [AWC + 'metars.cache.csv.gz', 90],
  taf: [AWC + 'tafs.cache.xml.gz', 180],
  airmet: [AWC + 'gairmets.cache.xml.gz', 300],
  sigmet: [AWC + 'sigmets.cache.json.gz', 180],
  pirep: [AWC + 'aircraftreports.cache.csv.gz', 180],
  tfr: [
    'https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=TFR:V_TFR_LOC&outputFormat=application/json&srsName=EPSG:4326',
    120,
  ],
  notices: ['https://tfr.faa.gov/tfrapi/getTfrList', 120],
  radar: [indexUrl('radar'), 120],
  composite: [indexUrl('composite'), 120],
  satellite: [indexUrl('satellite'), 240],
  lightning: [indexUrl('lightning'), 300],
}
type Item = { bytes: ArrayBuffer; time: number }
const cache = new Map<string, Item>()
const pending = new Map<string, Promise<Item>>()
function sourceFor(name: string): [string, number] {
  if (/^detail_\d_\d{4}$/.test(name)) return ['https://tfr.faa.gov/download/' + name + '.xml', 300]
  return sources[name]
}
async function retrieve(name: string): Promise<Item> {
  const [url, ttl] = sourceFor(name)
  const prior = cache.get(name)
  if (prior && Date.now() - prior.time < ttl * 1000) return prior
  if (pending.has(name)) return pending.get(name)!
  const request = (async () => {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Skyfoil-US-Map/1.1 (aeronautical study viewer)', Accept: '*/*' },
      cache: 'no-store',
      signal: AbortSignal.timeout(16000),
    })
    if (!resp.ok) throw Error('Upstream ' + resp.status)
    const bytes = await resp.arrayBuffer()
    if (bytes.byteLength < 2 || bytes.byteLength > 24 * 1024 * 1024) throw Error('Size')
    const first = new TextDecoder().decode(bytes.slice(0, 180))
    if (/<html|<!doctype html|ServiceException/i.test(first)) throw Error('No data')
    const output = { bytes, time: Date.now() }
    if (cache.size >= 96) cache.delete(cache.keys().next().value!)
    cache.set(name, output)
    return output
  })()
  pending.set(name, request)
  try {
    return await request
  } finally {
    pending.delete(name)
  }
}
export async function GET(req: Request) {
  const query = new URL(req.url).searchParams
  const product = query.get('product') || ''
  if (product === 'tracks') return stormApi()
  const id = query.get('id') || ''
  const name = product === 'tfr-detail' && /^\d\/\d{4}$/.test(id) ? 'detail_' + id.replace('/', '_') : product
  if (!Object.hasOwn(sources, product) && !(product === 'tfr-detail' && name !== product))
    return Response.json({ error: 'Unknown data product' }, { status: 400 })
  try {
    if (product === 'tfr-detail') {
      const list = await retrieve('notices')
      const notices = JSON.parse(new TextDecoder().decode(list.bytes)) as { notam_id: string }[]
      if (!notices.some((n) => n.notam_id === id))
        return Response.json({ error: 'Not in FAA list' }, { status: 404 })
    }
    const item = await retrieve(name)
    const ttl = Math.max(0, sourceFor(name)[1] - Math.floor((Date.now() - item.time) / 1000))
    return new Response(item.bytes.slice(0), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Fetched-At': new Date(item.time).toISOString(),
        'Cache-Control': 'private, max-age=' + ttl,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return Response.json(
      { error: 'Upstream data is currently unavailable.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
