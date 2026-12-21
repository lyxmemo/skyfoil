import { cycle, cycleEnd, cycleStart, selectCycle } from './core'
import { sectional, selectSectional, sectionalInDate } from './SectionalOverview'
import editions from './cycles.json'
export const flightDraftKey = 'skyfoil-flight-draft'
export function cycleState(now: number) {
  const next = editions.find((e) => e.effective === cycle.next)
  const ready = selectCycle(now).plateCycle !== cycle.plateCycle || selectSectional(now) !== sectional
  const expired = now >= cycleEnd
  const early = !Number.isFinite(now) || now < cycleStart
  const soon = now >= cycleEnd - 7 * 86400000 && !expired
  const canSwitch = ready && !early && Date.parse(selectCycle(now).next + 'T09:01Z') > now
  const title = early
    ? 'Check the system clock'
    : canSwitch
      ? 'New data ready'
      : expired
        ? 'Directory expired'
        : !sectionalInDate(now)
          ? 'Sectional expired'
          : soon
            ? 'Cycle ends ' + cycle.next
            : 'Directory ' + cycle.plateCycle
  return { next, early, canSwitch, expired, soon, title, warning: early || expired || !sectionalInDate(now) }
}
export const drifted = (time: number, tick: number, elapsed: number) =>
  time < tick - 60000 || Math.abs(time - tick - elapsed) > 5 * 60000
// Keep a per-tab copy if session storage is disabled, full or silently drops a write.
// Never report that an unsubmitted entry can survive a reload until it reads back.
type Session = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export function draftStore(open: () => Session) {
  let value: string | undefined,
    dirty = false
  function read() {
    if (value === undefined) {
      try {
        value = open().getItem(flightDraftKey) || ''
      } catch {
        return ''
      }
    }
    return value
  }
  function write(next: string) {
    value = next
    try {
      const store = open()
      if (next) store.setItem(flightDraftKey, next)
      else store.removeItem(flightDraftKey)
      dirty = (store.getItem(flightDraftKey) || '') !== next
    } catch {
      dirty = true
    }
    return !dirty
  }
  return { read, write, unsaved: () => dirty }
}
const draft = draftStore(() => sessionStorage)
export const readFlightDraft = draft.read
export const storeFlightDraft = draft.write
export const draftAtRisk = draft.unsaved
