export const imageProducts = ['satellite', 'radar', 'composite', 'lightning'] as const
export const optionalFeeds = ['satellite', 'composite', 'lightning', 'tracks'] as const
export const timedLayers = ['radar', 'composite', 'satellite', 'lightning', 'tracks'] as const
export type ImageProduct = (typeof imageProducts)[number]
export type TimedLayer = (typeof timedLayers)[number]
export type ImageTimes = Partial<Record<ImageProduct, number>>
const conus = 'https://opengeo.ncep.noaa.gov/geoserver/conus/'
const coast = 'https://nowcoast.noaa.gov/geoserver/observations/'
export const sources = {
  radar: {
    title: 'Base',
    name: 'MRMS base reflectivity',
    url: conus + 'conus_bref_qcd/ows',
    layer: 'conus_bref_qcd',
    opacity: 0.74,
  },
  composite: {
    title: 'Composite',
    name: 'MRMS composite reflectivity',
    url: conus + 'conus_cref_qcd/ows',
    layer: 'conus_cref_qcd',
    opacity: 0.74,
  },
  satellite: {
    title: 'GOES IR',
    name: 'GOES longwave IR · band 14',
    url: coast + 'satellite/ows',
    layer: 'goes_longwave_imagery',
    opacity: 0.61,
  },
  lightning: {
    title: 'Lightning',
    name: 'Lightning density · 15 min',
    url: coast + 'lightning_detection/ows',
    layer: 'ldn_lightning_strike_density',
    opacity: 0.96,
  },
}
export const layerTitle = (k: TimedLayer) => (k === 'tracks' ? 'Tracks' : sources[k].title)
export const indexUrl = (k: ImageProduct) => sources[k].url + '?service=WMS&request=GetCapabilities'
export const legendUrl = (k: ImageProduct) =>
  sources[k].url +
  '?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&layer=' +
  sources[k].layer
export function readImagery(input: string, k: ImageProduct) {
  const block = input
    .split(/<Layer(?:\s[^>]*)?>/)
    .find((s) => s.split('</Layer>')[0].includes('<Name>' + sources[k].layer + '</Name>'))
  if (!block) throw Error('Missing image layer')
  return framesFromDimension(block.split('</Layer>')[0])
}
export function framesFromDimension(input: string) {
  const dim = input.match(/<Dimension[^>]*\bname="time"[^>]*>([^<]+)<\/Dimension>/)?.[1]
  if (!dim) throw Error('Image time index')
  const t = dim
    .split(',')
    .filter((x) => /^\s*\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z\s*$/.test(x))
    .map((x) => Date.parse(x.trim()))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  if (!t.length) throw Error('No frames')
  const latest = t.at(-1)!,
    frames: number[] = []
  for (let i = 6; i >= 0; i--) {
    const target = latest - i * 600000
    const closest = t.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a))
    if (!frames.includes(closest) && Math.abs(target - closest) <= 8 * 60000) frames.push(closest)
  }
  return frames
}
export function freshFrames(samples: number[], now: number, k: ImageProduct) {
  const times = samples.filter((t) => t <= now && now - t < 135 * 60000)
  const maxAge = k === 'lightning' ? 50 : k === 'satellite' ? 35 : 30
  return times.length && now - times.at(-1)! < maxAge * 60000 ? times : []
}
export function pickedTime(frames: number[], stamp?: number) {
  return (stamp && frames.includes(stamp) ? stamp : frames.at(-1)) || 0
}
