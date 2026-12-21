import { type RunEnd } from './core'
import { type Metar, components, preciseWind, realAngle, stale, variableWind } from './weather'

export const tieKt = 0.5
const turn = (angle: number) => ((angle % 360) + 360) % 360
export function directionalArc(m: Metar) {
  const found = (m.raw || '').split(/\sRMK\b/)[0].match(/\b(\d{3})V(\d{3})\b/)
  if (!found) return
  const start = +found[1],
    stop = +found[2],
    width = turn(stop - start)
  if (!realAngle(start) || !realAngle(stop) || !width || width > 180)
    return { start, stop, width, issue: 'Variable sector needs review.' }
  return { start, stop, width }
}
export function windEnvelope(m: Metar, hdg: number | null, now: number) {
  const steady = preciseWind(m, hdg, now)
  if (!steady || !realAngle(hdg) || m.speed == null) return
  const gust = m.gust != null && Number.isFinite(m.gust) && m.gust > m.speed ? m.gust : undefined
  const peak = gust && m.speed && realAngle(m.dir) ? components(m.dir, hdg, gust) : undefined
  const sector = directionalArc(m)
  const cases = [steady]
  if (peak) cases.push(peak)
  if (sector && !sector.issue && m.speed) {
    const directions = [sector.start, sector.stop]
    for (const angle of [hdg, hdg + 90, hdg + 180, hdg + 270]) {
      if (turn(angle - sector.start) <= sector.width) directions.push(turn(angle))
    }
    for (const d of directions)
      for (const speed of [m.speed, gust]) if (speed != null) cases.push(components(d, hdg, speed))
  }
  const extrema = (key: 'head' | 'cross'): [number, number] => [
    Math.min(...cases.map((c) => c[key])),
    Math.max(...cases.map((c) => c[key])),
  ]
  return { steady, peak, sector, head: extrema('head'), cross: extrema('cross') }
}
export function windRanking(ends: RunEnd[], m: Metar | undefined, now: number) {
  const rows = ends.map((e) => ({ e, value: m ? windEnvelope(m, e.hdg, now) : undefined }))
  const max = Math.max(0, ...rows.map((r) => r.value?.steady.head ?? 0))
  const best = rows
    .filter((r) => r.value && max > 0 && r.value.steady.head > 0 && max - r.value.steady.head <= tieKt + 1e-10)
    .map((r) => r.e.id)
  const reason = !m
    ? 'No field observation'
    : stale(m, now)
      ? 'Observation stale or future'
      : m.speed === 0
        ? 'Calm · no favored direction'
        : variableWind(m)
          ? 'Variable · components unknown'
          : !realAngle(m.dir)
            ? 'Direction unknown'
            : m.speed == null || m.speed < 0 || !Number.isFinite(m.speed)
              ? 'Wind speed unknown'
              : rows.every((row) => !row.value)
                ? 'True headings unavailable'
                : best.length
                  ? ''
                  : 'No positive headwind'
  return { rows, best, max, reason }
}
export function windComponent(n: number, axis: 'head' | 'cross') {
  const kt = Math.abs(n)
  if (kt < 1e-8) return '0'
  const label = axis === 'head' ? (n < 0 ? 'Tail' : 'Head') : n < 0 ? 'Left' : 'Right'
  return label + ' ' + (kt < 0.05 ? '<0.1' : String(+kt.toFixed(1)))
}
