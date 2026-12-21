import { cycle, routeError, type Route } from './core'
import { type Flight } from './flights'
import { navlog, clockAt, profileName } from './performance'
import { pointRestriction } from './checkpoints'
import { isRoute, validItem } from './library'
import { nameOfPoint } from './waypointEdit'
import { studyEnds } from './phaseModel'

import { different, type Group } from './routeChanges'
export { different, groups, type Group } from './routeChanges'
export type Direction = 'active' | 'draft'
type Selection = { active: Route; revision?: string; draft: Flight; target: Direction; keys: Group[] }
export const shortRev = (v?: string) => (v ? (v.startsWith('legacy:') ? 'Legacy' : v.slice(0, 8)) : 'Unsaved')
export const localTitle = (r: Route, draft = false) => {
  if (!r.departure) return 'Departure unset'
  const tag = r.timeSource
  if (!tag) return draft ? 'Draft time' : 'Active plan time'
  return (
    'From ' +
    (tag.from === 'active' ? 'active plan' : 'draft' + (tag.title ? ' · ' + tag.title : '')) +
    ' · ' +
    shortRev(tag.revision)
  )
}
export function departureLine(r: Route, draft = false) {
  return [r.departure && r.departure.replace('T', ' ') + 'Z', localTitle(r, draft)].filter(Boolean).join(' · ')
}
export function showGroup(r: Route, k: Group, draft: boolean) {
  switch (k) {
    case 'departure':
      return departureLine(r, draft)
    case 'pts':
      return [
        r.pts.map((p, i) => nameOfPoint(p, i)).join(' → ') || 'No points',
        r.pts.length +
          ' points · ' +
          (r.sourceCycle || 'Unversioned') +
          (r.reviewedCycle ? ' · reviewed ' + r.reviewedCycle : ''),
      ].join('\n')
    case 'alt':
      return r.alt + ' ft MSL'
    case 'speed':
      return r.speed + ' kt'
    case 'burn':
      return r.burn + ' gal/h'
    case 'profile': {
      const p = r.profile
      if (!p) return 'Simple'
      const a = p.aircraft,
        mode = a.modes[p.power],
        v = p.vertical
      return [
        profileName(r),
        a.source + ' · ' + clockAt(a.ts),
        v
          ? 'Rate study · ' +
            v.climbFpm +
            ' / ' +
            v.descentFpm +
            ' fpm · ' +
            v.windFrom +
            '°T ' +
            v.windKt +
            ' kt'
          : 'Climb ' +
            (mode.climb ? mode.climb.minutes + ' min' : '—') +
            ' · descent ' +
            (mode.descent ? mode.descent.minutes + ' min' : '—'),
      ].join('\n')
    }
    case 'budget':
      return (['start', 'taxi', 'reserve', 'alternate', 'payload'] as const)
        .map((id) => id + ' ' + (r.budget?.[id] ?? '—') + (id === 'payload' ? ' lb' : ' gal'))
        .join(' · ')
    case 'procedures':
      return (
        r.procedures
          ?.map(
            (p) =>
              p.airport +
              ' · ' +
              p.stage +
              ' ' +
              p.code +
              ' ' +
              p.runway +
              ' · ' +
              p.transition +
              ' · ' +
              p.cycle,
          )
          .join('\n') || 'None'
      )
    case 'note':
      return r.note?.trim() || 'None'
  }
}
export function comparison(selection: Selection, now: number) {
  const { active, revision, draft, target, keys } = selection
  const toDraft = target === 'draft'
  const read = toDraft ? active : draft.route
  const original = toDraft ? draft.route : active
  const changed = different(active, draft.route)
  const chosen = changed.filter((k) => keys.includes(k))
  const next = { ...original }
  for (const field of chosen) {
    if (field === 'pts') {
      next.pts = read.pts
      next.sourceCycle = read.sourceCycle
      next.reviewedCycle = read.reviewedCycle
      // Do not adopt the source's saved-plan link, or overwrite the
      // destination's previously linked plan with a different path.
      delete next.savedKey
      delete next.savedRev
    } else if (field === 'departure') {
      next.departure = read.departure
      next.timeSource = !read.departure
        ? undefined
        : toDraft
          ? { from: 'active', revision: revision || 'unsaved' }
          : { from: 'draft', revision: draft.version, title: draft.title }
    } else if (read[field] === undefined) delete next[field]
    else Object.assign(next, { [field]: read[field] })
  }
  let error = ''
  const endpoints =
    next.pts.length >= 2 && next.pts[0].kind === 'airport' && next.pts.at(-1)!.kind === 'airport'
  if (draft.withdrawn) error = 'This draft is withdrawn. Duplicate it to compare changes.'
  else if (!chosen.length) error = 'Choose at least one difference.'
  else if (toDraft && !next.departure)
    error = 'A draft requires departure UTC. Keep its existing time or set the active departure first.'
  else if (toDraft && !endpoints) error = 'A draft requires airports at both ends.'
  else if (toDraft && draft.alternate?.id === next.pts.at(-1)?.id)
    error = 'The draft alternate would be the new destination. Edit the draft alternate first.'
  else if (routeError(next) || !isRoute(next)) error = routeError(next) || 'Check the selected values.'
  else if (chosen.includes('pts')) error = next.pts.map((p) => pointRestriction(p, now)).find(Boolean) || ''
  const check = next.procedures?.find(
    (p) => (p.stage === 'DP' ? next.pts[0] : next.pts.at(-1))?.id !== p.airport,
  )
  if (!error && check && (chosen.includes('pts') || chosen.includes('procedures')))
    error = check.stage + ' at ' + check.airport + ' is detached. Review route and procedure notes together.'
  const before = navlog(original),
    after = navlog(next)
  const vertical = next.profile?.vertical
  const changedPath = chosen.includes('pts')
  const refresh =
    changedPath || chosen.some((k) => ['departure', 'alt', 'profile', 'speed', 'procedures'].includes(k))
  const warnings = [
    changedPath && original.savedKey ? 'Saved plan remains separate. This version will be unlinked.' : '',
    next.sourceCycle !== cycle.plateCycle
      ? 'Route edition differs or is unknown. Review current points and plates.'
      : '',
    vertical && studyEnds(next) !== vertical.ends ? 'Rate study endpoints differ. Review aircraft inputs.' : '',
    chosen.includes('profile') && !chosen.includes('speed') && changed.includes('speed')
      ? 'Keeping the destination groundspeed input.'
      : '',
    chosen.includes('profile') && !chosen.includes('burn') && changed.includes('burn')
      ? 'Keeping the destination burn input.'
      : '',
    after.warning,
  ].filter(Boolean)
  // A weather cache cannot establish coverage for a different flight.
  // Never update a saved briefing or transfer checked notices as part of adoption.
  const advice = refresh
    ? 'Refresh METAR, TAF, en route weather and TFRs. Recheck airport and route NOTAMs and any SUA entry times.'
    : 'No source refresh included. Verify weather and NOTAM times before reviewing the result.'
  const edited: Flight = {
    ...draft,
    route: next,
    cycle: changedPath && toDraft && /^\d{4}$/.test(read.sourceCycle || '') ? read.sourceCycle! : draft.cycle,
  }
  if (!error && toDraft && !validItem('flight/' + draft.key, edited))
    error = 'Review the draft and selected route.'
  return { chosen, next, before, after, changedPath, refresh, advice, warnings, error, edited }
}
