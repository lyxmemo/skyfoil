import { validPos, pointWay, type Waypoint } from './core'

export type Token = { word: string; point?: Waypoint; error?: string; start: number; end: number }
// Match one entire pair before falling back to airport identifiers such as 39N.
const magnitude = String.raw`\d{1,7}(?:\.\d+)?(?:\s*(?:°|:|\s)\s*\d{1,2}(?:\.\d+)?(?:\s*(?:['′]|:|\s)\s*\d{1,2}(?:\.\d+)?\s*(?:["″]|'')?|\s*['′]?)?|\s*°)?`
const between = '(?:\\s*[,/]\\s*|\\s*)'
const prefix = new RegExp(
  '^([NS])\\s*(' + magnitude + ')' + between + '([EW])\\s*(' + magnitude + ')(?=$|[\\s,;])',
)
const suffix = new RegExp(
  '^(' + magnitude + ')\\s*([NS])' + between + '(' + magnitude + ')\\s*([EW])(?=$|[\\s,;])',
)
const decimal = /^([+-]?\d{1,3}(?:\.\d+)?)\s*°?(?:\s*[,/]\s*|\s+)([+-]?\d{1,3}(?:\.\d+)?)°?(?=$|[\s,;])/
function angle(s: string, h: string) {
  const digits = /[NS]/.test(h) ? 2 : 3
  let values = s.match(/\d+(?:\.\d+)?/g)!
  if (values.length === 1 && values[0].split('.')[0].length > digits) {
    const str = values[0],
      n = str.split('.')[0].length
    if (n !== digits + 2 && n !== digits + 4) return NaN
    values = [
      str.slice(0, digits),
      ...(n === digits + 2 ? [str.slice(digits)] : [str.slice(digits, digits + 2), str.slice(digits + 2)]),
    ]
  }
  if (values.slice(0, -1).some((v) => v.includes('.'))) return NaN
  const [deg, min = 0, sec = 0] = values.map(Number)
  if (min >= 60 || sec >= 60) return NaN
  return (deg + min / 60 + sec / 3600) * (/[SW]/.test(h) ? -1 : 1)
}
function scan(raw: string, start: number): Token | undefined {
  const s = raw.slice(start).toUpperCase()
  const match = prefix.exec(s) || suffix.exec(s) || decimal.exec(s)
  if (!match) return
  const [word, a, b, c, d] = match
  const lat = !d ? +a : /[NS]/.test(a) ? angle(b, a) : angle(a, b)
  const lon = !d ? +b : /[EW]/.test(c) ? angle(d, c) : angle(c, d)
  const token = { word, start, end: start + word.length }
  if (!Number.isFinite(lat + lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return { ...token, error: 'Invalid coordinates. Check degrees, minutes (0–59), seconds and hemispheres.' }
  if (!validPos({ lat, lon }))
    return {
      ...token,
      error:
        'Outside map coverage. Use a point in the contiguous US (20–53°N, 59–132°W). Check N and W or use a negative longitude.',
    }
  return { ...token, point: { ...pointWay({ lat, lon }), name: 'Entered coordinates' } }
}
export function coordinate(raw: string) {
  const word = raw.trim()
  const t = scan(word, 0)
  if (t && t.end === word.length) return t
  if (/^(?:[NS]\s*)?[+-]?\d+(\.\d+|°)/i.test(word) || /\d[°′″]/.test(word))
    return {
      word,
      start: 0,
      end: word.length,
      error: 'Check the coordinate pair. Try 37.6188, -122.3754 or 3731N12220W.',
    } as Token
  return undefined
}
export function tokenize(raw: string): Token[] {
  const result: Token[] = []
  let i = 0
  while (i < raw.length) {
    if (/[\s,;]/.test(raw[i])) {
      i++
      continue
    }
    const t = scan(raw, i)
    if (t) {
      result.push(t)
      i = t.end
      continue
    }
    const word = raw
      .slice(i)
      .match(/^[^\s,;]+/)![0]
      .toUpperCase()
    if (word !== 'DCT')
      result.push({
        word,
        start: i,
        end: i + word.length,
        ...(coordinate(word)?.error ? { error: coordinate(word)?.error } : {}),
      })
    i += word.length
  }
  return result
}

export type DecimalPair = [string, string]
export function coordinateText(p: { lat: number; lon: number }): DecimalPair {
  // Preserve both coordinates exactly when only one axis or a name changes.
  return [String(p.lat), String(p.lon)]
}
const signedDecimal = (v: string) => /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v.trim())
export function readDecimalPair(value: DecimalPair) {
  if (!value.every(signedDecimal)) return { error: 'Enter signed decimal degrees.', point: undefined }
  const parsed = coordinate(value.map((v) => v.trim()).join(', '))
  return {
    point: parsed?.point,
    error: parsed?.point ? '' : parsed?.error || 'Check both decimal coordinates.',
  }
}
export function nudgeCoordinate(raw: string, up: boolean, large: boolean) {
  if (!signedDecimal(raw) || !Number.isFinite(Number(raw)) || Math.abs(+raw) > 360) return raw
  const precision = Math.min(12, Math.max(6, raw.trim().split('.')[1]?.length || 0))
  return (+raw + (up ? 1 : -1) * (large ? 0.001 : 0.0001)).toFixed(precision)
}
