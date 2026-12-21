import { csvValue } from './csv'
import { type Route } from './core'
export const logMetrics = ['minutes', 'pic', 'dual', 'night', 'instrument', 'landings'] as const
export type Metric = (typeof logMetrics)[number]
export type LogEntry = {
  key: string
  date: string
  utc: string
  aircraft: string
  from: string
  to: string
  crew: string
  remarks: string
  state: 'draft' | 'confirmed'
  source: 'Manual' | 'Plan' | 'CSV' | 'TSV'
  archived: boolean
} & Record<Metric, number | null>
export type LogDraft = Omit<LogEntry, Metric> & Record<Metric, string>
export function logDraft(entry: LogEntry): LogDraft {
  const numbers = Object.fromEntries(logMetrics.map((k) => [k, entry[k]?.toString() || ''])) as Record<
    Metric,
    string
  >
  return { ...entry, ...numbers }
}
export const logId = (key: string) => 'log/' + key
export function draftFrom(route?: Route): LogEntry {
  return {
    key: crypto.randomUUID(),
    date: route?.departure?.slice(0, 10) || new Date().toISOString().slice(0, 10),
    utc: '',
    aircraft: route?.profile?.aircraft.name || '',
    from: route?.pts[0]?.id || '',
    to: route?.pts.at(-1)?.id || '',
    crew: '',
    remarks: '',
    state: 'draft',
    source: route ? 'Plan' : 'Manual',
    archived: false,
    minutes: null,
    pic: null,
    night: null,
    instrument: null,
    dual: null,
    landings: null,
  }
}
export function validDate(s: string) {
  const t = Date.parse(s + 'T00:00:00Z')
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s
}
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max && !/[\x00-\x1f]/.test(v)
export function logIssue(v: LogEntry) {
  if (
    !v ||
    !str(v.key, 120) ||
    !v.key.length ||
    typeof v.archived !== 'boolean' ||
    !['Manual', 'Plan', 'CSV', 'TSV'].includes(v.source) ||
    !['draft', 'confirmed'].includes(v.state)
  )
    return 'Invalid record.'
  if (!str(v.date, 10) || (v.date && !validDate(v.date))) return 'Enter a calendar date in YYYY-MM-DD format.'
  if (!str(v.utc, 5) || (v.utc && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.utc)))
    return 'Use 24-hour UTC for the optional start time.'
  if (
    !str(v.crew, 160) ||
    !str(v.aircraft, 120) ||
    !str(v.from, 120) ||
    !str(v.to, 120) ||
    typeof v.remarks !== 'string' ||
    /[\x00-\x08\x0B\x0C\x0E-\x1f]/.test(v.remarks) ||
    v.remarks.length > 2000
  )
    return 'Check the field lengths and text.'
  for (const k of logMetrics) {
    const n = v[k]
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > (k === 'landings' ? 999 : 1440)))
      return 'Use whole counts from 0 to 999 and minutes from 0 to 1,440.'
    if (k !== 'landings' && v.minutes != null && n != null && n > v.minutes)
      return 'Each time category must fit within the flight duration.'
  }
  if (v.minutes === 0) return 'Enter a positive flight duration or leave blank in a draft.'
  if (
    v.state === 'confirmed' &&
    (!v.date || !v.aircraft.trim() || !v.from.trim() || !v.to.trim() || !v.minutes)
  )
    return 'Check date, aircraft, endpoints and actual duration before confirming.'
  return ''
}
export function makeLog(v: LogDraft, confirm = false): LogEntry {
  const values = Object.fromEntries(
    logMetrics.map((k) => [k, !v[k].trim() ? null : /^\d+$/.test(v[k].trim()) ? +v[k] : NaN]),
  ) as Record<Metric, number | null>
  const item: LogEntry = { ...v, ...values, state: confirm ? 'confirmed' : 'draft' }
  const issue = logIssue(item)
  if (issue) throw Error(issue)
  return item
}
// A report is deliberately descriptive. Missing values remain separate from zero.
export function logReport(rows: LogEntry[]) {
  const entries = rows.filter((v) => v.state === 'confirmed' && !v.archived)
  const sums = Object.fromEntries(
    logMetrics.map((k) => {
      const present = entries.flatMap((v) => (v[k] === null ? [] : [v[k]]))
      return [
        k,
        {
          value: present.length ? present.reduce((a, b) => a + b, 0) : null,
          unknown: entries.length - present.length,
        },
      ]
    }),
  ) as Record<Metric, { value: number | null; unknown: number }>
  return { count: entries.length, sums }
}
const columns = [
  'date',
  'utc',
  'aircraft',
  'from',
  'to',
  ...logMetrics,
  'crew',
  'remarks',
  'state',
  'source',
] as const
export function logCSV(rows: LogEntry[]) {
  return (
    [columns.join(','), ...rows.map((v) => columns.map((k) => csvValue(v[k])).join(','))].join('\r\n') + '\r\n'
  )
}
function table(text: string, delim: string) {
  if (text.length > 2_000_000) throw Error('File exceeds 2 MB.')
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quotes = false,
    closed = false
  function end() {
    row.push(cell)
    cell = ''
    closed = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quotes = false
          closed = true
        }
      } else cell += c
    } else if (c === delim) end()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      end()
      if (row.some((s) => s.trim())) rows.push(row)
      row = []
    } else if (c === '"' && !cell && !closed) quotes = true
    else if (closed || c === '"') throw Error('Invalid quoted field near row ' + (rows.length + 1) + '.')
    else cell += c
  }
  if (quotes) throw Error('Unclosed quoted field.')
  end()
  if (row.some((s) => s.trim())) rows.push(row)
  return rows
}
const identity = (v: LogEntry) =>
  JSON.stringify([v.date, v.utc, ...[v.aircraft, v.from, v.to].map((s) => s.toUpperCase().trim()), v.minutes])
export function duplicatesOf(v: LogEntry, rows: LogEntry[]) {
  return rows.filter((r) => r.key !== v.key && identity(v) === identity(r))
}
export function importLogs(raw: string, existing: LogEntry[]) {
  const text = raw.replace(/^\uFEFF/, '')
  const tsv = text.split(/\r?\n/, 1)[0].includes('\t')
  const [first, ...rows] = table(text, tsv ? '\t' : ',')
  if (!rows.length || rows.length > 500) throw Error('Choose a file with 1–500 data rows.')
  const headers = first.map((k) => k.trim().toLowerCase())
  const missing = ['date', 'aircraft', 'from', 'to', 'minutes'].filter((k) => !headers.includes(k))
  if (
    missing.length ||
    headers.some((k) => !columns.some((c) => c === k)) ||
    new Set(headers).size !== headers.length
  )
    throw Error(
      'Use the template headers. Required fields are date, aircraft, from, to and minutes. Times are whole minutes.',
    )
  const seen = new Set(existing.map(identity)),
    added: LogEntry[] = [],
    skipped: LogEntry[] = []
  rows.forEach((cells, i) => {
    try {
      if (cells.length !== headers.length) throw Error('Unexpected number of fields.')
      const read = (field: string) => {
        const value = cells[headers.indexOf(field)] || ''
        return /^'(?:'|\s*[=+\-@＝＋－＠]|\t|\r|\n)/.test(value) ? value.slice(1) : value
      }
      const draft = logDraft(draftFrom())
      for (const k of columns) if (k !== 'source' && k !== 'state') draft[k] = read(k)
      draft.source = tsv ? 'TSV' : 'CSV'
      if (!draft.date || !draft.aircraft.trim() || !draft.from.trim() || !draft.to.trim())
        throw Error('Missing date, aircraft or endpoint.')
      const entry = makeLog(draft)
      const fingerprint = identity(entry)
      if (seen.has(fingerprint)) skipped.push(entry)
      else {
        seen.add(fingerprint)
        added.push(entry)
      }
    } catch (e) {
      throw Error('Row ' + (i + 2) + ' · ' + (e as Error).message)
    }
  })
  return { added, skipped }
}
