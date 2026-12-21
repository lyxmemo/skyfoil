import type { Taf } from './weather'

export type TafChange = 'Base' | 'FM' | 'BECMG' | 'TEMPO' | 'PROB'
export type TafGroup = {
  change: TafChange
  start: number
  end: number
  becoming?: number
  before?: string
  temporary?: boolean
  probability?: number
  text: string
}

const day = 86_400_000

// A TAF DDHH group has no month. Only resolve it against this report's
// published window, including 24 as an end-of-day time and FM minutes.
function within(s: string, report: Taf, end = false) {
  const date = Number(s.slice(0, 2)),
    h = Number(s.slice(2, 4)),
    m = Number(s.slice(4) || '0')
  if (!/^\d{4}(?:\d{2})?$/.test(s) || h > (end ? 24 : 23) || m > 59 || date < 1 || date > 31) return
  for (let d = Math.floor(report.from / day) * day - day; d <= report.to; d += day) {
    const t = d + (60 * h + m) * 60000
    if (new Date(d).getUTCDate() === date && t >= report.from && t <= report.to) return t
  }
}

// Keep original groups intact. No weather is inferred from an unrecognized
// bulletin, and a temporary change never replaces the prevailing forecast.
export function tafTimeline(t: Taf): TafGroup[] {
  if (
    !Number.isFinite(t.from) ||
    !Number.isFinite(t.to) ||
    t.from >= t.to ||
    t.to - t.from > 2 * day ||
    !t.raw ||
    /\b(?:CNL|NIL|INTER)\b/.test(t.raw)
  )
    return []
  const parts = t.raw.trim().split(/\s+(?=(?:FM\d*|BECMG|TEMPO|PROB\d*)\b)/)
  const base = parts.shift()!
  const range = base.match(/\b(\d{4})\/(\d{4})\s+\S/)
  if (!range || within(range[1], t) !== t.from || within(range[2], t, true) !== t.to) return []
  let prevailing: TafGroup = { change: 'Base', start: t.from, end: t.to, text: base }
  const groups = [prevailing]
  for (let i = 0; i < parts.length; i++) {
    let text = parts[i]
    if (/^PROB(?:30|40)$/.test(text) && /^TEMPO\b/.test(parts[i + 1] || '')) text += ' ' + parts[++i]
    const fm = text.match(/^FM(\d{6})\s+\S/)
    const period = text.match(/^(TEMPO|BECMG|PROB(30|40)(\s+TEMPO)?)\s+(\d{4})\/(\d{4})\s+\S/)
    if (!fm && !period) return []
    const start = within(fm?.[1] || period![4], t),
      end = period ? within(period[5], t, true) : t.to
    if (start == null || end == null || start >= end) return []
    const change: TafChange = fm ? 'FM' : period![2] ? 'PROB' : period![1] === 'BECMG' ? 'BECMG' : 'TEMPO'
    if (change === 'FM' || change === 'BECMG') {
      if (
        start < prevailing.start ||
        start < (prevailing.becoming ?? 0) ||
        (start === prevailing.start && change !== 'BECMG')
      )
        return []
      prevailing.end = start
      prevailing = {
        change,
        start,
        end: t.to,
        before: change === 'BECMG' ? prevailing.text : undefined,
        becoming: change === 'BECMG' ? end : undefined,
        text,
      }
      groups.push(prevailing)
    } else
      groups.push({
        change,
        start,
        end,
        text,
        probability: period?.[2] ? +period[2] : undefined,
        temporary: change === 'TEMPO' || !!period?.[3],
      })
  }
  return groups.filter((g) => g.end > g.start)
}

export function tafAt(groups: TafGroup[], at: number) {
  return groups.filter((g) => at >= g.start && at < g.end)
}

export function groupLabel(g: TafGroup, time: number) {
  switch (g.change) {
    case 'Base':
      return 'Initial conditions'
    case 'FM':
      return 'FM · prevailing'
    case 'BECMG':
      return time < g.becoming! ? 'BECMG · transition' : 'BECMG · change complete'
    case 'TEMPO':
      return 'TEMPO · temporary'
    case 'PROB':
      return g.probability + '% chance' + (g.temporary ? ' · temporary' : '')
  }
}
