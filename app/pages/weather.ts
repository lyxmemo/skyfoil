import { type Product, type Weather, type Taf, geometry, parseMetars, parsePireps } from '../weather'
import { indexUrl, imageProducts, readImagery, type ImageProduct } from '../imagery'
import { stormTimes, reduceStorms, type StormFrame } from '../stormHistory'
import { type Zone, validPos, zTime, number } from '../core'

export const awcMap =
  'https://mapservices.weather.noaa.gov/vector/rest/services/aviation/awc_aviation_weather/MapServer'
const area = 'latitude >= 20 AND latitude <= 53 AND longitude >= -132 AND longitude <= -59'
const metarFields =
  'station_id,observation_time,latitude,longitude,temp_c,dewpoint_c,winddir,wind_speed_kt,wind_gust_kt,visibility_statute_mi,altim_in_hg,wx_string,sky_cover,cloud_base_ft_agl,sky_cover_1,cloud_base_ft_agl_1,sky_cover_2,cloud_base_ft_agl_2,sky_cover_3,cloud_base_ft_agl_3,flight_category,vert_vis_ft,raw_text'
const pirepFields =
  'report_type,observation_time,latitude,longitude,bad_location,no_flt_lvl,altitude_ft_msl,turbulence_intensity,icing_intensity,raw_text'
const tafFields = 'station_id,latitude,longitude,raw_text,issue_time,valid_time_from,valid_time_to'
type Attr = Record<string, string | number | null>
type Feature = { attributes: Attr; geometry?: { rings?: number[][][] } }
type Arc = { features?: Feature[]; error?: unknown; exceededTransferLimit?: boolean }
const sourceDate = (v: unknown) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v !== 'string') return NaN
  const m = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)?\+00$/.exec(v)
  if (!m) return NaN
  return Date.parse([m[1], m[2], m[3]].join('-') + 'T' + m[4] + 'Z')
}
const coordinate = (lat: unknown, lon: unknown) =>
  typeof lat === 'number' && typeof lon === 'number' && validPos({ lat, lon }) ? { lat, lon } : undefined
function raw(v: unknown) {
  return typeof v === 'string' ? v.trim() : ''
}

// A gateway failure at the NOAA edge can be a visible 502 or a CORS
// network error. Retry only transient failures, inside the original deadline.
async function text(url: string, signal: AbortSignal) {
  const transient = [408, 500, 502, 503, 504]
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      const r = await fetch(url, {
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
      if (r.ok) {
        const data = await r.text()
        if (!data || data.length > 12_000_000) throw Error('Invalid weather payload')
        return data
      }
      if (attempt >= 2 || !transient.includes(r.status) || r.headers.has('retry-after')) {
        throw Error('Source HTTP ' + r.status)
      }
      await r.body?.cancel()
    } catch (e) {
      if (signal.aborted || attempt >= 2 || !(e instanceof TypeError)) throw e
    }
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer)
        reject(signal.reason)
      }
      const timer = setTimeout(
        () => {
          signal.removeEventListener('abort', abort)
          resolve()
        },
        attempt ? 1100 : 380,
      )
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
    })
  }
}

async function records(id: number, fields: string, where: string, signal: AbortSignal) {
  const result: Feature[] = []
  for (let start = 0; start < 12000; start += 2000) {
    const params = new URLSearchParams({
      f: 'json',
      where,
      outFields: fields,
      returnGeometry: id >= 110 ? 'true' : 'false',
      outSR: '4326',
      resultRecordCount: '2000',
      orderByFields: 'objectid ASC',
      resultOffset: String(start),
    })
    const response: Arc = JSON.parse(await text(awcMap + '/' + id + '/query?' + params, signal))
    if (response.error || !Array.isArray(response.features)) throw Error('Invalid NOAA response')
    result.push(...response.features)
    if (!response.exceededTransferLimit) return result
    if (response.features.length !== 2000) throw Error('Incomplete NOAA response')
  }
  throw Error('NOAA record limit')
}

// Reuse the same decoder as the local CSV feed, including the handling
// of missing winds, vertical visibility, sentinel values and repeated clouds.
function asCsv(data: Feature[], fields: string) {
  const cols = fields.split(',')
  const header = cols.map((n) => n.replace(/_[123]$/, '').replace(/^winddir$/, 'wind_dir_degrees')).join(',')
  const lines = data.map(({ attributes: a }) =>
    cols
      .map((k) => {
        let v = a[k]
        if (k === 'observation_time')
          v = Number.isFinite(sourceDate(v)) ? new Date(sourceDate(v)).toISOString() : ''
        if (k === 'winddir' && a.wind_speed_kt == null) v = null
        return (
          '"' +
          String(v ?? '')
            .replace(/[\r\n]+/g, ' ')
            .replaceAll('"', '""') +
          '"'
        )
      })
      .join(','),
  )
  return [header, ...lines].join('\n')
}
export function reports(data: Feature[]) {
  const values = parseMetars(asCsv(data, metarFields))
  if (!Object.keys(values).length) throw Error('No readable reports')
  return values
}
export function forecasts(data: Feature[]) {
  const results: Weather['taf'] = {}
  for (const { attributes: a } of data) {
    const id = raw(a.station_id)
    const location = coordinate(a.latitude, a.longitude)
    const body = raw(a.raw_text)
    const ms = sourceDate(a.issue_time),
      from = sourceDate(a.valid_time_from),
      to = sourceDate(a.valid_time_to)
    if (
      !location ||
      !/^[A-Z0-9]{3,5}$/.test(id) ||
      !body.split(/\s+/).includes(id) ||
      ![ms, from, to].every(Number.isFinite) ||
      to <= from ||
      results[id]?.ms >= ms
    )
      continue
    results[id] = { id, location, raw: body, ms, from, to }
  }
  if (!Object.keys(results).length) throw Error('No readable forecasts')
  return results
}
function height(s: unknown) {
  const v = String(s ?? '').trim()
  if (v === 'SFC') return { text: 'SFC', ft: 0 }
  if (v === 'FZL') return { text: 'Freezing level' }
  if (!/^\d{1,3}$/.test(v)) return { text: 'See AWC' }
  const ft = +v * 100
  return { text: number(ft) + ' ft MSL', ft }
}
export function advisories(rows: Feature[], k: 'airmet' | 'sigmet') {
  const output: Zone[] = []
  for (const { attributes: a, geometry: shape } of rows) {
    const rings = shape?.rings
    if (
      !Array.isArray(rings) ||
      !rings.length ||
      rings.some(
        (r) =>
          r.length < 3 ||
          r.some(
            ([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90,
          ),
      )
    )
      continue
    const paths = rings.map((r) => r.flatMap((p) => p.slice(0, 2)))
    const agency = 'NOAA Aviation Weather Center'
    const hazard = raw(a.hazard)
    const label = [raw(a.severity), hazard].filter(Boolean).join(' ')
    if (k === 'airmet') {
      const issued = sourceDate(a.issuetime)
      const forecast = sourceDate(a.validtime)
      if (!hazard || !Number.isFinite(issued) || !Number.isFinite(forecast) || forecast <= issued) continue
      const lo = height(a.base),
        hi = height(a.top)
      const id = raw(a.product) + ' · ' + a.objectid
      // The map service publishes a time slice, not the bulletin expiry.
      // Retire the slice at its timestamp and expose that timestamp directly.
      output.push(
        geometry(paths, {
          agency,
          hazard,
          k: 'G-AIRMET',
          type: k,
          id,
          n: raw(a.product) + ' ' + label,
          from: issued,
          to: forecast,
          issued,
          forecast,
          lo: lo.text,
          hi: hi.text,
          minFt: lo.ft,
          maxFt: hi.ft,
          remarks: raw(a.dueto) || 'Verify the complete advisory with AWC.',
          hours: 'Forecast for ' + zTime(forecast, true) + ' · issued ' + zTime(issued, true),
        }),
      )
    } else {
      const from = sourceDate(a.valid_time_from),
        to = sourceDate(a.valid_time_to)
      const body = raw(a.raw_text)
      if (!body || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue
      const title = body.match(/\bSIGMET\s+([A-Z]+\s+\d+[A-Z]?)\b/)?.[1] || ''
      const minFt = typeof a.min_ft_msl === 'number' && a.min_ft_msl >= 0 ? a.min_ft_msl : undefined
      const maxFt = typeof a.max_ft_msl === 'number' && a.max_ft_msl >= 0 ? a.max_ft_msl : undefined
      output.push(
        geometry(paths, {
          agency,
          hazard,
          k: 'SIGMET',
          type: k,
          id: title || String(a.objectid),
          n: ['SIGMET', title, label].filter(Boolean).join(' '),
          from,
          to,
          minFt,
          maxFt,
          lo: minFt == null ? 'See text' : minFt === 0 ? 'SFC' : number(minFt) + ' ft MSL',
          hi: maxFt == null ? 'See text' : number(maxFt) + ' ft MSL',
          raw: body,
          remarks: body,
          hours: 'Valid ' + zTime(from, true) + ' – ' + zTime(to, true),
        }),
      )
    }
  }
  if (rows.length && !output.length) throw Error('Unreadable advisory geometry')
  return output
}

const bucket = 'https://noaa-mrms-pds.s3.amazonaws.com/'
const stormCache = new Map<string, StormFrame>()
export function timestamps(index: string, day: string) {
  if (!index.includes('<IsTruncated>false</IsTruncated>')) throw Error('Incomplete MRMS index')
  return Array.from(
    index.matchAll(/<Key>ProbSevere\/(\d{8})\/MRMS_PROBSEVERE_(\d{8}_\d{6})\.json<\/Key>/g),
  ).flatMap(([, dir, tag]) => (dir === day && tag.startsWith(day + '_') ? [tag] : []))
}
async function history(signal: AbortSignal) {
  const now = Date.now()
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '')
  const days = [...new Set([day(now), day(now - 30 * 60000)])]
  // Limit the public object listing to the last half-hour. The index and
  // object metadata are checked independently, including across midnight.
  const names = await Promise.all(
    days.map(async (d) => {
      const start = new Date(now - 31 * 60000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_')
      const prefix = 'ProbSevere/' + d + '/'
      const index = await text(
        bucket +
          '?' +
          new URLSearchParams({
            'list-type': '2',
            prefix,
            'start-after': prefix + 'MRMS_PROBSEVERE_' + start + '.json',
          }),
        signal,
      )
      return timestamps(index, d)
    }),
  )
  const tags = stormTimes(names.flat(), now)
  for (const key of stormCache.keys()) if (!tags.includes(key)) stormCache.delete(key)
  await Promise.all(
    tags.map(async (tag) => {
      if (stormCache.has(tag)) return
      try {
        const value = await text(
          bucket + 'ProbSevere/' + tag.slice(0, 8) + '/MRMS_PROBSEVERE_' + tag + '.json',
          signal,
        )
        stormCache.set(tag, reduceStorms(value, tag))
      } catch {
        signal.throwIfAborted()
      }
    }),
  )
  if (!tags.length || !stormCache.has(tags.at(-1)!)) throw Error('No latest storm frame')
  return tags.flatMap((tag) => stormCache.get(tag) || [])
}

async function regionalObservations(signal: AbortSignal) {
  const regions = [
    'latitude >= 20 AND latitude <= 53 AND longitude >= -132 AND longitude < -91',
    'latitude >= 20 AND latitude <= 53 AND longitude >= -91 AND longitude <= -59',
  ]
  const replies = await Promise.allSettled(
    regions.map(async (region) => reports(await records(42, metarFields, region, signal))),
  )
  const data: Weather['metar'] = {}
  for (const reply of replies) {
    if (reply.status === 'fulfilled') Object.assign(data, reply.value)
  }
  if (!Object.keys(data).length) throw Error('No regional METAR coverage')
  return { data, partial: replies.some((r) => r.status === 'rejected') }
}

// The directory supplies the station ID. Never put user-entered text or
// coordinates into this request. The airport view also checks distance.
export async function stationObservation(id: string, abort: AbortSignal) {
  if (!/^K[A-Z0-9]{3}$/.test(id)) return
  const signal = AbortSignal.any([abort, AbortSignal.timeout(12500)])
  const list = await records(42, metarFields, "station_id = '" + id + "'", signal)
  const rows = list.filter(({ attributes }) => {
    const label = raw(attributes.raw_text).match(/^(?:(?:METAR|SPECI)\s+)?([A-Z0-9]{4})\s+\d{6}Z\b/)
    return attributes.station_id === id && label?.[1] === id
  })
  if (!rows.length) return
  const result = reports(rows)[id]
  if (result) return { ...result, stationReceived: Date.now() }
}

async function load(k: Product, signal: AbortSignal): Promise<Weather[Product]> {
  if (k === 'taf') return forecasts(await records(51, tafFields, area, signal))
  if (k === 'tracks') return history(signal)
  if (k === 'pirep') return parsePireps(asCsv(await records(1, pirepFields, area, signal), pirepFields))
  if (k === 'airmet' || k === 'sigmet')
    return advisories(await records(k === 'airmet' ? 110 : 111, '*', '1=1', signal), k)
  if (imageProducts.some((product) => product === k)) {
    const layer = k as ImageProduct
    return readImagery(await text(indexUrl(layer), signal), layer)
  }
  throw Error('Requires the local data service')
}
export async function publicWeather<K extends Product>(k: K) {
  const signal = AbortSignal.timeout(22000)
  if (k === 'metar') {
    const { data, partial } = await regionalObservations(signal)
    return { data: data as Weather[K], time: Date.now(), partial }
  }
  const data = await load(k, signal)
  return { data: data as Weather[K], time: Date.now() }
}

// NWS issues text bulletins indexed by a three-character product location.
// Accept a match only if the full ICAO token also occurs in the TAF header.
export function stationBulletin(
  station: string,
  item: { issuanceTime?: string; productText?: string; productCode?: string },
): Taf | undefined {
  if (!/^K[A-Z0-9]{3}$/.test(station) || item.productCode !== 'TAF') return
  const body = raw(item.productText).replace(/\r/g, '')
  const issue = Date.parse(item.issuanceTime || '')
  if (!Number.isFinite(issue)) return
  const match = body.match(
    /(?:^|\n)\s*(TAF(?:\s+(?:AMD|COR))?\s+)?(K[A-Z0-9]{3})\s+(\d{2})(\d{2})(\d{2})Z\s+(\d{2})(\d{2})\/(\d{2})(\d{2})\b/,
  )
  if (!match || match[2] !== station || /\b(CNL|NIL)\b/.test(body)) return
  const time = (d: string, h: string, m = '0') => {
    const date = new Date(issue)
    if (+d < 1 || +d > 31 || +h > 24 || +m > 59 || (+h === 24 && +m)) return NaN
    const valid = [-1, 0, 1]
      .flatMap((n) => {
        const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + n, +d)
        if (new Date(start).getUTCDate() !== +d) return []
        return [start + (+h * 60 + +m) * 60000]
      })
      .sort((a, b) => Math.abs(a - issue) - Math.abs(b - issue))
    return valid[0] ?? NaN
  }
  const ms = time(match[3], match[4], match[5])
  const from = time(match[6], match[7]),
    to = time(match[8], match[9])
  if (
    ![ms, from, to].every(Number.isFinite) ||
    Math.abs(ms - issue) > 3 * 3600000 ||
    from >= to ||
    to - from > 36 * 3600000 ||
    Math.abs(from - issue) > 12 * 3600000
  )
    return
  const bulletin = body.slice(match.index).split('=')[0].trim()
  return { id: station, ms, from, to, raw: bulletin, provider: 'NWS' }
}
export async function stationForecast(id: string, abort: AbortSignal) {
  if (!/^K[A-Z0-9]{3}$/.test(id)) return
  const signal = AbortSignal.any([abort, AbortSignal.timeout(12500)])
  const base = 'https://api.weather.gov/products/'
  const list = JSON.parse(await text(base + 'types/TAF/locations/' + id.slice(1), signal))
  if (!Array.isArray(list['@graph'])) throw Error('TAF index unavailable')
  const latest = list['@graph'][0]
  if (!latest || !/^[-0-9a-f]{36}$/.test(latest.id) || latest.productCode !== 'TAF') return
  const record = JSON.parse(await text(base + latest.id, signal))
  if (record.id !== latest.id) throw Error('TAF source mismatch')
  const forecast = stationBulletin(id, record)
  if (forecast && forecast.to > Date.now()) return forecast
}
