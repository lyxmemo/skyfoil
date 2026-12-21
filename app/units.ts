export function temperature(v: number | null | undefined, fahrenheit: boolean, spread = false, fraction = 0) {
  if (v == null || !Number.isFinite(v)) return '—'
  const n = fahrenheit ? v * 1.8 + (spread ? 0 : 32) : v
  return +n.toFixed(fraction) + '°' + (fahrenheit ? 'F' : 'C')
}
export function quantity(n: number, one: string, many = one + 's') {
  return n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
}

export function spread(temp: number | null, dew: number | null) {
  return temp == null || dew == null ? null : temp - dew
}
export function stationReading(
  w: { temp: number | null; dew: number | null },
  layers: { temperature: boolean; spread: boolean },
  far: boolean,
) {
  return [
    layers.temperature ? 'T ' + temperature(w.temp, far) : '',
    layers.spread ? 'Δ ' + temperature(spread(w.temp, w.dew), far, true) : '',
  ]
    .filter(Boolean)
    .join('  ')
}

export const kmPerNm = 1.852
export const metersPerFoot = 0.3048
const rounded = (n: number, digits: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export function rangeText(value: number | null | undefined, metric = false, digits = 1) {
  if (value == null || !Number.isFinite(value)) return '—'
  return rounded(value * (metric ? kmPerNm : 1), digits) + (metric ? ' km' : ' NM')
}
export function heightText(ft: number | null | undefined, metric = false, suffix = '', digits = 0) {
  if (ft == null || !Number.isFinite(ft)) return '—'
  return (
    rounded(ft, digits) +
    ' ft' +
    (suffix ? ' ' + suffix : '') +
    (metric ? ' · ' + rounded(ft * metersPerFoot, 0) + ' m' : '')
  )
}
export function speedText(kt: number | null | undefined, metric = false) {
  if (kt == null || !Number.isFinite(kt)) return '—'
  return +kt.toFixed(1) + ' kt' + (metric ? ' · ' + rounded(kt * kmPerNm, 0) + ' km/h' : '')
}
export function clockAt(t?: number) {
  if (t == null || !Number.isFinite(t) || Math.abs(t) > 8.64e15) return '—'
  return new Date(t).toISOString().slice(0, 16).replace('T', ' ') + 'Z'
}
export function clockText(t: number | undefined, device = false, estimate = false) {
  if (t == null || !Number.isFinite(t) || Math.abs(t) > 8.64e15) return '—'
  const stamp = estimate ? Math.round(t / 60000) * 60000 : t
  const utc = clockAt(stamp)
  if (!device) return utc
  const local = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
    hourCycle: 'h23',
  }).format(stamp)
  return utc + ' · Device ' + local
}
