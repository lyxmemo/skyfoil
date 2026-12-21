export type Broadcast = {
  station: string
  use: 'Combined' | 'Arrival' | 'Departure' | 'Transcribed voice'
  code: string
  raw: string
  issued?: number
  sourceTime?: number
  received: number
  quality?: string
}
export type Bulletin = {
  station: string
  received: number
  messages: Broadcast[]
  note: string
  via?: 'Public trial' | 'Configured API'
  cached?: boolean
}
export function relayWarnings(value: unknown) {
  if (!obj(value)) return ''
  const items = [
    value.notice,
    value.warning,
    value.warnings,
    value.alerts,
    value.stale === true ? 'Provider marked stale.' : '',
    value.incomplete === true ? 'Provider marked incomplete.' : '',
  ]
  return items
    .flat()
    .filter((v) => v != null && v !== '' && v !== false)
    .map((v) => (typeof v === 'string' ? v : JSON.stringify(v)))
    .join(' · ')
    .slice(0, 2000)
}
export const broadcastAge = 60 * 60 * 1000
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const letter = (v: unknown) => (typeof v === 'string' && /^[A-Z]$/i.test(v) ? v.toUpperCase() : '')
function bulletinCode(raw: string, primary: unknown, secondary?: unknown) {
  const code = letter(primary) || letter(secondary)
  const printed = raw.match(/\bINFO(?:RMATION)?\s+([A-Z])\b/i)?.[1]
  const codes = new Set([primary, secondary, printed].map(letter).filter(Boolean))
  return { code: codes.size > 1 ? '' : code, conflict: codes.size > 1 }
}
const codeConflict = 'Conflicting information codes. Check the original broadcast.'
const epoch = (value: unknown, multiplier = 1) => {
  const n =
    typeof value === 'number'
      ? value * multiplier
      : typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value)
        ? Date.parse(value)
        : NaN
  return Number.isSafeInteger(n) && n > 946684800000 && n < 4102444800000 ? n : undefined
}
// The local reception time cannot be substituted for broadcast issue time.
// Resolve a printed UTC HHMM using a source timestamp, including midnight rollover.
export function broadcastTime(raw: string, sourceTime?: number, stamp?: unknown) {
  if (!sourceTime) return
  const dated =
    stamp && /^\d{5,6}$/.test(String(stamp))
      ? String(stamp)
          .padStart(6, '0')
          .match(/^([0-3]\d)([0-2]\d)([0-5]\d)$/)
      : null
  // A later runway closure or other effective time is not an issue time.
  const coded = raw.match(/\bINFO(?:RMATION)?\s+[A-Z]+[.,]?\s+([0-2]\d)([0-5]\d)Z\b/i)
  if (!coded && !dated) return
  const hour = Number(coded?.[1] ?? dated?.[2]),
    minute = Number(coded?.[2] ?? dated?.[3])
  if (hour >= 24 || (dated && (+dated[2] !== hour || +dated[3] !== minute))) return
  const day = new Date(sourceTime)
  day.setUTCHours(hour, minute, 0, 0)
  const stamps = [day.getTime(), day.getTime() - 86400000, day.getTime() + 86400000].filter(
    (t) => !dated || new Date(t).getUTCDate() === +dated[1],
  )
  return stamps
    .filter((t) => Math.abs(t - sourceTime) < 12 * 3600000)
    .sort((x, y) => Math.abs(sourceTime - x) - Math.abs(sourceTime - y))[0]
}
export function parseRelay(v: unknown, station: string, received: number, allowTranscript = false): Bulletin {
  if (!obj(v) || !obj(v.airport) || v.airport.icao !== station || !epoch(received))
    throw Error('Wrong station or malformed airport response.')
  const messages: Broadcast[] = []
  let note = ''
  if (station === 'KSEA' && obj(v.datis)) {
    for (const [key, use] of [
      ['arrival', 'Arrival'],
      ['departure', 'Departure'],
      ['atis', 'Combined'],
    ] as const) {
      const row = v.datis[key]
      if (row == null) continue
      if (
        !obj(row) ||
        row.airportID !== station ||
        typeof row.dataBody !== 'string' ||
        !row.dataBody.trim() ||
        row.dataBody.length > 16000
      )
        throw Error('Malformed digital broadcast.')
      const raw = row.dataBody
      const sourceTime = epoch(row.timestamp) ?? epoch(row.timestamp_at)
      const issued = broadcastTime(raw, sourceTime, row.DATISTime)
      const { code, conflict } = bulletinCode(raw, row.letter, row.atisCode)
      if (conflict) note = codeConflict
      messages.push({ station, use, raw, issued, code, received, sourceTime })
    }
  } else if (station === 'KPAE' && allowTranscript) {
    const raw = v.transcript
    const sourceTime = epoch(v.transcript_valid_time, 1000) ?? epoch(v.transcript_valid_at)
    const product = String(v.transcript_product || v.product || '')
      .trim()
      .toUpperCase()
    if (
      typeof raw === 'string' &&
      raw.trim() &&
      raw.length < 16000 &&
      v.call_status === 'ready' &&
      sourceTime &&
      (product === 'ATIS' || (!product && /\bATIS\b/i.test(raw) && !/\b(?:ASOS|AWOS)\b/i.test(raw)))
    ) {
      const quality =
        typeof v.transcript_quality === 'string' ? v.transcript_quality.slice(0, 120) : 'Quality not reported'
      // A validity or capture time alone does not establish when the voice message was issued.
      const issued = epoch(v.transcript_issued_at) ?? broadcastTime(raw, sourceTime)
      if (issued) {
        const { code, conflict } = bulletinCode(raw, v.transcript_letter)
        if (conflict) note = codeConflict
        messages.push({
          station,
          use: 'Transcribed voice',
          code,
          raw,
          issued,
          sourceTime,
          received,
          quality,
        })
      } else note = 'No verified original broadcast time. Confirm on frequency.'
    } else note = 'No identified ATIS transcript with a source time. Confirm on frequency.'
  }
  if (!messages.length && !note) note = 'No broadcast returned for this station.'
  const warnings = [
    relayWarnings(v),
    relayWarnings(v.datis),
    ...['arrival', 'departure', 'atis'].map((k) => obj(v.datis) && relayWarnings(v.datis[k])),
  ].filter(Boolean)
  return {
    received,
    station,
    note: [note, ...warnings].filter(Boolean).join(' · '),
    messages,
    via: 'Configured API',
  }
}
// The documented get_datis public tool returns a single native slot, using
// snake-case metadata. Never fill an absent arrival or departure with METAR.
export function parseTrialDatis(value: unknown, received: number): Bulletin {
  if (!obj(value) || value.airport_id !== 'KSEA' || !epoch(received)) throw Error('Unexpected D-ATIS station.')
  const slot = typeof value.display_type === 'string' ? value.display_type.toLowerCase() : ''
  const use =
    slot === 'atis'
      ? 'Combined'
      : slot === 'arrival'
        ? 'Arrival'
        : slot === 'departure'
          ? 'Departure'
          : undefined
  const raw = value.text
  if (!use || typeof raw !== 'string' || !raw.trim() || raw.length > 16000)
    throw Error('Unknown D-ATIS format.')
  const sourceTime = epoch(value.observed_at)
  const issued = broadcastTime(raw, sourceTime)
  const { code, conflict } = bulletinCode(raw, value.letter, value.atis_code)
  return {
    received,
    station: 'KSEA',
    via: 'Public trial',
    messages: [{ station: 'KSEA', received, use, raw, sourceTime, issued, code }],
    note: [conflict ? codeConflict : '', relayWarnings(value)].filter(Boolean).join(' · '),
  }
}
export function broadcastStatus(b: Broadcast, now: number, clockWarning = false) {
  if (clockWarning) return 'Clock unverified'
  if (!b.issued || !b.sourceTime || !b.code) return 'Incomplete report'
  if ([b.issued, b.sourceTime, b.received].some((t) => t > now + 60000)) return 'Time mismatch'
  if (now - Math.min(b.issued, b.sourceTime, b.received) >= broadcastAge) return 'Expired locally'
  return 'Verify on frequency'
}
