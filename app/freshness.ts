import { freshFrames } from './imagery'
import { recentStormFrames } from './stormHistory'
import { zTime, type Zone } from './core'
import { stale, type Weather, type Product, type Status } from './weather'

export type Period = 'Future' | 'Current' | 'Expired' | 'Unknown'
export function period(
  { from, to, issued }: { from?: number; to?: number; issued?: number },
  now: number,
): Period {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to) || from >= to)
    return 'Unknown'
  if (now >= to) return 'Expired'
  if (now < from || (issued != null && Number.isFinite(issued) && issued > now)) return 'Future'
  return 'Current'
}
export type FeedState = 'Loading' | 'Unavailable' | 'Cached' | 'Out of date' | 'Partial' | 'Ready'
export const sourceNames: Record<Product, string> = {
  metar: 'METAR',
  taf: 'TAF',
  pirep: 'PIREPs',
  sigmet: 'SIGMETs',
  airmet: 'G-AIRMETs',
  tfr: 'TFR boundaries',
  notices: 'FAA TFR list',
  radar: 'MRMS base',
  composite: 'MRMS composite',
  satellite: 'GOES IR',
  lightning: 'Lightning density',
  tracks: 'Storm tracks',
}
export function feedState(s: Status[Product], now = Date.now()): FeedState {
  if (!s?.time) return s?.error ? 'Unavailable' : 'Loading'
  if (!Number.isFinite(s.time) || s.time > now + 60000 || now - s.time > 20 * 60000) return 'Out of date'
  return s.error ? 'Cached' : s.partial ? 'Partial' : 'Ready'
}
export function sourceText(k: Product, s: Status[Product], now: number) {
  const state = feedState(s, now)
  const stamp = s?.time ? zTime(s.time, true) : ''
  const failed = s?.error && s.failedAt ? ' · failed ' + zTime(s.failedAt) : ''
  const text =
    state === 'Loading'
      ? 'Checking…'
      : state === 'Unavailable'
        ? 'Unavailable' + failed
        : state === 'Out of date'
          ? 'Out of date · last success ' + stamp + failed
          : state === 'Cached'
            ? 'Cached · last success ' + stamp + failed
            : 'Retrieved ' + stamp
  return sourceNames[k] + ' · ' + text + (s?.partial ? ' · Partial coverage' : '')
}
// Source cache age is a separate display guard. It does not extend or
// shorten the published validity window printed on a report.
export function currentWeather(raw: Weather, status: Status, now: number): Weather {
  const usable = (k: Product) => ['Ready', 'Cached', 'Partial'].includes(feedState(status[k], now))
  const current = (z: Zone) => period(z, now) === 'Current'
  const regionalReports = usable('metar')
  return {
    metar: Object.fromEntries(
      Object.entries(raw.metar).filter(([, r]) => {
        const fresh =
          r.stationReceived == null
            ? regionalReports
            : r.stationReceived <= now + 60000 && now - r.stationReceived <= 20 * 60000
        return fresh && !stale(r, now)
      }),
    ),
    taf: Object.fromEntries(
      Object.entries(raw.taf).filter(([, r]) => {
        const fresh =
          r.provider === 'NWS'
            ? !!r.received && r.received <= now + 60000 && now - r.received <= 20 * 60000
            : usable('taf')
        return fresh && period({ ...r, issued: r.ms }, now) === 'Current'
      }),
    ),
    pirep: usable('pirep') ? raw.pirep.filter((r) => r.time <= now && now - r.time < 7200000) : [],
    sigmet: usable('sigmet') ? raw.sigmet.filter(current) : [],
    airmet: usable('airmet') ? raw.airmet.filter((z) => current(z) && Number.isFinite(z.forecast)) : [],
    radar: usable('radar') ? freshFrames(raw.radar, now, 'radar') : [],
    composite: usable('composite') ? freshFrames(raw.composite, now, 'composite') : [],
    satellite: usable('satellite') ? freshFrames(raw.satellite, now, 'satellite') : [],
    lightning: usable('lightning') ? freshFrames(raw.lightning, now, 'lightning') : [],
    tracks: usable('tracks') ? recentStormFrames(raw.tracks, now) : [],
    notices: usable('notices') ? raw.notices : [],
    tfr: usable('tfr') ? raw.tfr.filter((z) => !z.to || z.to > now) : [],
  }
}
