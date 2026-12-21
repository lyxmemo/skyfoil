import { stormFiles, reduceStorms, type StormFrame } from './app/stormHistory.js'
const base = 'https://mrms.ncep.noaa.gov/ProbSevere/PROBSEVERE/'
const frames = new Map<string, StormFrame>()
let pending: Promise<{ time: number; data: StormFrame[] }> | undefined
let prior: { time: number; data: StormFrame[] } | undefined
async function text(path: string) {
  const r = await fetch(base + path, {
    headers: { 'User-Agent': 'Skyfoil-US-Map/1.1 (aeronautical study viewer)' },
    signal: AbortSignal.timeout(6000),
  })
  if (!r.ok || Number(r.headers.get('content-length')) > 6e6) throw Error('MRMS')
  const s = await r.text()
  if (s.length > 6e6) throw Error('MRMS size')
  return s
}
async function update() {
  const files = stormFiles(await text(''), Date.now())
  const missing = files.filter((s) => !frames.has(s))
  async function next() {
    for (let f = missing.pop(); f; f = missing.pop()) {
      try {
        const frame = reduceStorms(await text('MRMS_PROBSEVERE_' + f + '.json'), f)
        frames.set(f, frame)
      } catch {
        /* Keep missing frames as gaps. */
      }
    }
  }
  await Promise.all([next(), next()])
  for (const id of frames.keys()) if (!files.includes(id)) frames.delete(id)
  if (!files.length || !frames.has(files.at(-1)!)) throw Error('No latest track frame')
  prior = { time: Date.now(), data: files.flatMap((f) => frames.get(f) || []) }
  return prior
}
export async function stormApi() {
  try {
    const snapshot =
      prior && Date.now() - prior.time < 110000
        ? prior
        : await (pending ??= update().finally(() => {
            pending = undefined
          }))
    return Response.json(snapshot.data, {
      headers: { 'Cache-Control': 'no-store', 'X-Fetched-At': new Date(snapshot.time).toISOString() },
    })
  } catch {
    return Response.json(
      { error: 'MRMS history unavailable' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
