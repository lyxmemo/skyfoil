import { decodeGrid, gridKey, validRequest, type GridRequest, type GridProfile } from './app/aloft.js'
const memory = new Map<string, GridProfile>()
let active: { id: string; promise: Promise<GridProfile> } | undefined
let last = 0

export function gfsUrl(q: GridRequest) {
  const run = new Date(q.run).toISOString(),
    file = 'GFS_Global_0p25deg_' + run.slice(0, 10).replaceAll('-', '') + '_' + run.slice(11, 13) + '00.grib2'
  const url = new URL('https://thredds.ucar.edu/thredds/ncss/grid/grib/NCEP/GFS/Global_0p25deg/' + file)
  for (const key of [
    'Geopotential_height_isobaric',
    'Temperature_isobaric',
    'u-component_of_wind_isobaric',
    'v-component_of_wind_isobaric',
    'Pressure_surface',
  ])
    url.searchParams.append('var', key)
  url.searchParams.set('latitude', String(q.lat))
  url.searchParams.set('longitude', String(q.lon))
  url.searchParams.set('time', new Date(q.time).toISOString().replace('.000', ''))
  url.searchParams.set('accept', 'csv')
  return url
}

async function retrieve(q: GridRequest) {
  const response = await fetch(gfsUrl(q), {
    headers: { 'User-Agent': 'Skyfoil-US-Map/1.1 (aeronautical study viewer)' },
    signal: AbortSignal.timeout(23000),
    redirect: 'error',
  })
  if (!response.ok || Number(response.headers.get('content-length')) > 65536) throw Error('Unavailable grid')
  const raw = await response.text()
  if (raw.length > 65536 || !raw.startsWith('time,')) throw Error('Invalid product')
  const sample = decodeGrid(raw, q, Date.now())
  if (memory.size >= 48) memory.delete(memory.keys().next().value!)
  memory.set(gridKey(q), sample)
  return sample
}
const fail = (status: number) =>
  Response.json({ error: 'Grid unavailable' }, { status, headers: { 'Cache-Control': 'no-store' } })
export async function aloftApi(query: URLSearchParams) {
  const q = {
    lat: Number(query.get('lat')),
    lon: Number(query.get('lon')),
    time: Number(query.get('time')),
    run: Number(query.get('run')),
  }
  if (!validRequest(q, Date.now())) return fail(400)
  const id = gridKey(q)
  let value = memory.get(id)
  try {
    if (!value) {
      if ((active && active.id !== id) || (!active && Date.now() - last < 5000)) return fail(429)
      if (!active) {
        last = Date.now()
        active = {
          id,
          promise: retrieve(q).finally(() => {
            active = undefined
          }),
        }
      }
      value = await active.promise
    }
    return Response.json(value, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return fail(502)
  }
}
