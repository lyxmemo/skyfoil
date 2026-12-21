import { areaReference } from './airspace'
import { type Airport, type Plate } from './core'
import { supersessions, type ManualNotice } from './flights'
import { endName, runwayNames } from './endUse'
import { footprint, includesPoint } from './noticeGeometry'

type Target = { airport: Airport; plate?: Plate; ends?: string[] } | { sua: string }
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
export function facilityUse(n: ManualNotice) {
  const text = n.raw.toUpperCase()
  const ends = runwayNames(text)
  const facility =
    n.facility !== 'Other'
      ? n.facility
      : /\b(?:IAP|APCH|PROC|APPROACH|PROCEDURE)\b/.test(text)
        ? 'Procedure'
        : /\b(?:TWY|TAXIWAY)\b/.test(text)
          ? 'Taxiway'
          : ends.length
            ? 'Runway'
            : 'Other'
  const stop =
    /\b(?:CLSD|CLOSED|CLOSURE|NA|U\/S|UNSERVICEABLE|UNAVAILABLE|NOT (?:AVBL|AVAILABLE|AUTHORIZED|AUTH))\b/.test(
      text,
    )
  const label =
    facility === 'Runway' && stop
      ? 'Runway restriction'
      : facility === 'Procedure' && stop
        ? 'Procedure restriction'
        : facility + ' notice'
  return { ends, facility, stop, label }
}
function applies(n: ManualNotice, { airport: a, ends, plate }: Exclude<Target, { sua: string }>) {
  const location = !!n.station && (a.id === n.station || a.lid === n.station)
  const geometry = footprint(n.file)
  if (!location && !(geometry && includesPoint(geometry, a))) return false
  const use = facilityUse(n)
  const overlap = (list: string[]) => !use.ends.length || list.some((id) => use.ends.includes(endName(id)))
  if (ends) return use.facility === 'Runway' && overlap(ends)
  if (!plate) return true
  const [group, title, file] = plate
  if (norm(n.raw).includes(norm(file))) return true
  if (group === 'APD') return ['Runway', 'Airport', 'Taxiway'].includes(use.facility)
  if (!['Procedure', 'Navigation', 'Runway', 'Airport'].includes(use.facility)) return false
  if (use.facility === 'Procedure' && norm(n.raw).includes(norm(title))) return true
  const refs = runwayNames(title)
  if (refs.length && !overlap(refs)) return false
  if (group === 'IAP' && use.facility === 'Procedure') {
    const ids = (s: string) => s.toUpperCase().match(/\b(?:RNAV|LOC|VOR|NDB|ILS|LDA|SDF|RNP|GLS)\b/g) || []
    const list = ids(n.raw)
    if (
      list.length &&
      !list.some((t) =>
        ids(title).some((u) => u === t || (['RNAV', 'RNP'].includes(u) && ['RNAV', 'RNP'].includes(t))),
      )
    )
      return false
  }
  return true
}
export function linkedNotices(records: ManualNotice[], target: Target, now: number) {
  const replaced = supersessions(records, now)
  const changes = new Set(replaced.values())
  const mentioned = 'sua' in target ? areaReference(target.sua) : undefined
  const relevant = new Set(records.filter((n) => ('sua' in target ? mentioned!(n.raw) : applies(n, target))))
  // Follow chained replacement/cancellation links, even when a later
  // message refers only to its predecessor and omits a runway number.
  for (const item of relevant) {
    const next = replaced.get(item)
    if (next) relevant.add(next)
  }
  const items = records.filter((n) => relevant.has(n))
  return items
    .map((n) => {
      const change = replaced.get(n)
      const review =
        n.file?.schedule || !n.from || !n.to || (n.file?.action === 'Replacement' && !changes.has(n))
      const state = change
        ? (change.file!.action === 'Cancellation' ? 'Cancelled by ' : 'Replaced by ') + change.id
        : n.file?.action === 'Cancellation'
          ? changes.has(n)
            ? 'Cancellation'
            : 'Cancellation target unverified'
          : n.from != null && n.from > now
            ? 'Starts later'
            : !n.file?.schedule && n.to != null && n.to <= now
              ? 'Expired'
              : review
                ? 'Verify time and action'
                : 'In stated window'
      const current = !change && !['Cancelled', 'Expired', 'Starts later', 'Cancellation'].includes(state)
      return { n, ...facilityUse(n), current, state }
    })
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) || Number(b.stop) - Number(a.stop) || b.n.updated - a.n.updated,
    )
}

// This button counts links on a chart, not a search result. An unqueried
// chart or unconfirmed empty page must never suggest zero NOTAMs.
export function chartNoticeLabel(alerts: ReturnType<typeof linkedNotices>, linked: string[]) {
  const active = alerts.filter((row) => row.current).length
  const other = new Set([...linked, ...alerts.map((row) => row.n.key)]).size - active
  return [
    'Notices',
    active ? active + ' to review' : '',
    other ? other + ' other links' : '',
    'Verify coverage',
  ]
    .filter(Boolean)
    .join(' · ')
}
