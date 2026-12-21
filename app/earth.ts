export type Coord = { lat: number; lon: number }
export const validPos = (p: Coord) =>
  Number.isFinite(p?.lat) &&
  p.lat >= 20 &&
  p.lat <= 53 &&
  Number.isFinite(p.lon) &&
  p.lon >= -132 &&
  p.lon <= -59
export const RAD = Math.PI / 180
export const earth = 3440.065
export function distance(a: Coord, b: Coord) {
  const s =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(s)))
}
export function bearing(a: Coord, b: Coord) {
  const d = (b.lon - a.lon) * RAD,
    y = Math.sin(d) * Math.cos(b.lat * RAD),
    x =
      Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
      Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(d)
  return (Math.atan2(y, x) / RAD + 360) % 360
}
export function geodesic(a: Coord, b: Coord, t: number): Coord {
  if (t === 0) return a
  if (t === 1) return b
  const theta = bearing(a, b) * RAD,
    delta = (distance(a, b) * t) / earth
  const lat = Math.asin(
    Math.sin(a.lat * RAD) * Math.cos(delta) + Math.cos(a.lat * RAD) * Math.sin(delta) * Math.cos(theta),
  )
  const lon =
    a.lon * RAD +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(a.lat * RAD),
      Math.cos(delta) - Math.sin(a.lat * RAD) * Math.sin(lat),
    )
  return { lat: lat / RAD, lon: lon / RAD }
}
