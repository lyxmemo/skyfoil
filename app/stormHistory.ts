export type StormCenter = { id: string; lat: number; lon: number }
export type StormFrame = { time: number; published: number; centers: StormCenter[]; skipped: number }
export type StormTrack = { id: string; points: (StormCenter & { time: number })[] }

const stamp = (s: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2}) UTC$/.exec(s)
  if (!m) return NaN
  return Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + 'Z')
}
// An area centroid of the published footprint in lon/lat space,
// never a precise convective core or a projected position.
function center(id: string, ring: unknown): StormCenter | undefined {
  if (!/^\d{1,15}$/.test(id) || !Array.isArray(ring) || ring.length < 4 || ring.length > 20000) return
  let x = 0,
    y = 0,
    total = 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    if (
      !Array.isArray(p) ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      p[0] < -135 ||
      p[0] > -56 ||
      p[1] < 17 ||
      p[1] > 56
    )
      return
    if (!i) continue
    const a = ring[i - 1],
      v = a[0] * p[1] - p[0] * a[1]
    x += (a[0] + p[0]) * v
    y += (a[1] + p[1]) * v
    total += v
  }
  if (Math.abs(total) < 1e-9 || ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) return
  const lon = x / (3 * total),
    lat = y / (3 * total)
  if (lon >= -132 && lon <= -59 && lat >= 20 && lat <= 53) return { id, lon, lat }
}
export function reduceStorms(s: string, expected?: string): StormFrame {
  const raw = JSON.parse(s)
  if (
    raw.type !== 'FeatureCollection' ||
    raw.product !== 'ProbSevere 3.0' ||
    !Array.isArray(raw.features) ||
    (expected && raw.validTime !== expected + ' UTC')
  )
    throw Error('Unexpected MRMS product')
  const time = stamp(raw.validTime),
    published = stamp(raw.productionTime)
  if (!Number.isFinite(time) || !Number.isFinite(published) || published < time) throw Error('Unknown time')
  const centers = new Map<string, StormCenter>(),
    seen = new Set<string>()
  for (const row of raw.features) {
    const id = String(row?.properties?.ID)
    if (seen.has(id)) {
      centers.delete(id)
      continue
    }
    seen.add(id)
    if (row?.geometry?.type !== 'Polygon' || row.geometry.coordinates?.length !== 1) continue
    const point = center(id, row.geometry.coordinates[0])
    if (point) centers.set(id, point)
  }
  return { time, published, centers: [...centers.values()], skipped: raw.features.length - centers.size }
}
export function stormFiles(index: string, now: number) {
  const names = Array.from(index.matchAll(/href="MRMS_PROBSEVERE_(\d{8}_\d{6})\.json"/g), (m) => m[1])
  return stormTimes(names, now)
}
export function stormTimes(names: string[], now: number) {
  return [...new Set(names)]
    .filter((s) => {
      const t = stamp(s + ' UTC')
      return t <= now && now - t < 30 * 60000
    })
    .sort()
    .slice(-7)
}
export function recentStormFrames(input: StormFrame[], now: number) {
  const frames = input
    .filter((r) => r.time <= now && r.published <= now && now - r.time < 30 * 60000)
    .sort((a, b) => a.time - b.time)
  return frames.length && now - frames.at(-1)!.time < 15 * 60000 ? frames : []
}
export function stormTracks(frames: StormFrame[]): StormTrack[] {
  const last = frames.at(-1)
  if (!last) return []
  return last.centers.map((row) => {
    const points = [{ ...row, time: last.time }]
    for (let i = frames.length - 2; i >= 0; i--) {
      const before = frames[i],
        p = before.centers.find((c) => c.id === row.id),
        a = points[0]
      const dt = a.time - before.time
      if (!p || dt <= 0 || dt > 3 * 60000) break
      const approxNm = Math.hypot(p.lat - a.lat, (p.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180)) * 60
      if (approxNm > 20) break
      points.unshift({ ...p, time: before.time })
    }
    return { id: row.id, points }
  })
}
