import { validPos, type Coord, type AirwayGap, gapTypes } from './core'

export const filterMax = 18000
export const altitudeChoice = (ft: number) => ({ confirm: ft > filterMax, level: Math.min(filterMax, ft) })
export function gapSummary(list: AirwayGap[]) {
  return gapTypes
    .map((reason) => ({ reason, count: list.filter((g) => g.reason === reason).length }))
    .filter((g) => g.count > 0)
}
export type PositionSample = Coord & { time: number; accuracy?: number }
export type LocationSource = Pick<Geolocation, 'getCurrentPosition'>
export function requestPosition(geo?: LocationSource) {
  return new Promise<PositionSample>((resolve, reject) => {
    if (!geo) {
      reject(Error('Location is unavailable in this browser.'))
      return
    }
    geo.getCurrentPosition(
      (p) => {
        const q = { lat: p.coords.latitude, lon: p.coords.longitude },
          accuracy = p.coords.accuracy
        if (!validPos(q)) {
          reject(Error('Position outside the contiguous US map.'))
          return
        }
        if (!Number.isFinite(p.timestamp) || p.timestamp <= 0) {
          reject(Error('Sample time unavailable. Sample again.'))
          return
        }
        resolve({
          ...q,
          time: p.timestamp,
          accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : undefined,
        })
      },
      (e) => {
        reject(
          Error(
            e.code === 1
              ? 'Permission denied. Check browser location settings.'
              : e.code === 3
                ? 'Location timed out. Sample again or search for an airport.'
                : 'Location unavailable. Check the device and try again.',
          ),
        )
      },
      { timeout: 10000, maximumAge: 0 },
    )
  })
}
export function accuracyText(s: PositionSample) {
  return s.accuracy == null
    ? 'Accuracy unknown'
    : 'Accuracy ±' + Math.ceil(s.accuracy).toLocaleString('en-US') + ' m'
}
