// FAA SUA/GW n24sua (non-MTR). Retain raw schedule IDs and UTC intervals.
// https://sua.faa.gov/ops/docs/suagwDataFmt.html
export const reservationsUrl = 'https://sua.faa.gov/'
export type Reservation = {
  id: string
  area: string
  state: 'P' | 'W' | 'H'
  type: string
  name: string
  from: number
  to: number
  low: string
  high: string
  raw: string
}
export type Schedule = {
  requested: number
  generated: number
  received: number
  source: 'Gateway' | 'File'
  notes: string[]
  records: Reservation[]
}
const bad = () => {
  throw Error('The FAA SUA/GW response is incomplete or invalid. Activity unknown.')
}
function stamp(day: string) {
  const t = day.match(/^(\d{4})\/(\d{2})(\d{2}) (\d{2}):(\d{2})$/)
  if (!t) return bad()
  const iso = t[1] + '-' + t[2] + '-' + t[3] + 'T' + t[4] + ':' + t[5] + ':00.000Z'
  const dt = Date.parse(iso)
  if (!Number.isFinite(dt) || new Date(dt).toISOString() !== iso) return bad()
  return dt
}
export function readSchedule(raw: string, received: number, source: Schedule['source']): Schedule {
  if (typeof raw !== 'string' || raw.length > 5e6 || !Number.isFinite(received)) return bad()
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length)
  const header = lines[0]?.match(/^\[(\d+)\]\s+([a-z]{3} [a-z]{3}\s+\d{1,2} \d\d:\d\d:\d\d \d{4} UTC)$/i)
  const created = lines[2]?.match(/^#\[(\d{1,2})\/([A-Za-z]{3})\/(\d{4}):(\d\d:\d\d:\d\d) \+0000\]$/)
  if (!header || !created || !lines[1]?.startsWith('#') || !lines.at(-1)?.startsWith('#') || lines.length < 4)
    return bad()
  const generated = Date.parse([created[1], created[2], created[3], created[4], 'UTC'].join(' '))
  const requested = Date.parse(header[2])
  if (
    !Number.isFinite(generated) ||
    !Number.isFinite(requested) ||
    generated > requested + 60000 ||
    new Date(generated).getUTCDate() !== +created[1]
  )
    return bad()
  const items = lines.slice(3, -1)
  if (items.length !== Number(header[1]) - 3) return bad()
  const seen = new Set<string>()
  const records = items.map((raw): Reservation => {
    const fields = raw.split('|').map((s) => s.trim())
    const [id, area, state, type, name, start, end, low, high, rule] = fields
    if (
      fields.length !== 10 ||
      !/^\d+$/.test(id) ||
      seen.has(id) ||
      !/^\d+$/.test(area) ||
      !['W', 'H', 'P'].includes(state) ||
      !/^[WRMPLAOB]$/.test(type) ||
      !name ||
      name.length > 45 ||
      !/^\d{3}$/.test(low) ||
      !/^\d{3}$/.test(high) ||
      !/^[AO]?$/.test(rule)
    )
      return bad()
    const from = stamp(start),
      to = stamp(end)
    if (to <= from) return bad()
    seen.add(id)
    return { id, area, state: state as Reservation['state'], type, name, from, to, low, high, raw }
  })
  return { generated, requested, received, source, records, notes: [lines[1], lines.at(-1)!] }
}
export const reservationStatus = {
  H: 'Reported hot at source time',
  P: 'Pending approval',
  W: 'Waiting to start',
}
const norm = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, '')
type Area = { k: string; n: string; s: string }
function matches(r: Reservation, z: Area) {
  const type = ({ MOA: 'M', A: 'L', R: 'R', W: 'W', P: 'P' } as Record<string, string>)[z.k]
  return type === r.type && [norm(z.n), norm(z.n + z.s)].includes(norm(r.name))
}
export function checkSchedule(
  z: Area,
  s: Schedule | undefined,
  now: number,
  entry?: number,
  exit = entry,
  clockWarning = false,
) {
  const at = entry ?? now
  const rows = s?.records.filter((r) => matches(r, z)) || []
  const overlapping = rows.filter((r) => r.from <= (exit ?? at) && r.to > at)
  const unknown = 'Activity unknown'
  let reason = ''
  if (clockWarning) reason = 'Check device time.'
  else if (!s) reason = 'No reservation feed loaded.'
  else if (now < Math.max(s.generated, s.received, s.requested) - 60000 || now - s.generated >= 5 * 60000)
    reason = 'Schedule stale or clock mismatch.'
  else if (at < s.generated || (exit ?? at) >= s.generated + 24 * 3600000)
    reason = 'Outside the 24-hour schedule window.'
  else if (!overlapping.length) reason = 'No corresponding reservation found. Other changes may apply.'
  else reason = 'Time overlap only. Verify the exact section, altitude and NOTAM changes.'
  return { rows, overlapping, at, reason, headline: unknown }
}
