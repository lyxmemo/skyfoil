import { useLayoutEffect, useRef, useState } from 'react'
import { Undo2 } from 'lucide-react'
import type { Model } from './model'
import type { Flight } from './flights'
import type { Route } from './core'
import { clockText } from './units'
import { clockAt, navlog, phaseNote } from './performance'
import {
  comparison,
  different,
  groups,
  showGroup,
  shortRev,
  departureLine,
  type Group,
  type Direction,
} from './planCompare'
import { Close } from './ui'
import { nameOfPoint } from './waypointEdit'

type Revision = { active: Route; revision?: string; draft: Flight; head?: string }
type Applied = { key: string; head?: string; title: string; previous?: Flight; reminder: string }
const keyFor = (f: Flight) => 'flight/' + f.key
function snapshot(m: Model, f: Flight): Revision {
  return {
    active: m.route,
    draft: f,
    revision: m.library.version('active'),
    head: m.library.version(keyFor(f)),
  }
}
function Values({ route, group, draft }: { route: Route; group: Group; draft: boolean }) {
  const details =
    group === 'pts'
      ? route.pts
          .map((p, i) =>
            [
              '#' + (i + 1),
              nameOfPoint(p, i),
              p.name,
              p.kind,
              p.lat + ', ' + p.lon,
              p.sourceCycle,
              p.type,
              p.via,
              p.st,
              p.visual,
              p.edition,
              p.note,
            ]
              .filter(Boolean)
              .join(' · '),
          )
          .join('\n')
      : group === 'profile'
        ? route.profile
        : group === 'procedures'
          ? route.procedures
          : undefined
  return (
    <div>
      <span>{showGroup(route, group, draft)}</span>
      {!!details && (
        <details>
          <summary>{group === 'pts' ? 'Point details' : 'All inputs'}</summary>
          <pre>{typeof details === 'string' ? details : JSON.stringify(details, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
function Totals({ r }: { r: Route }) {
  const l = navlog(r)
  return (
    <span>
      {l.nm.toFixed(2)} NM · {(l.hours * 60).toFixed(2)} min · {l.fuel.toFixed(3)} gal <br />
      {l.departure
        ? 'UTC · ' + clockAt(l.departure) + ' → ' + clockText(l.eta, false, true)
        : 'Departure UTC unset'}
    </span>
  )
}
function Compare({
  m,
  initial,
  pick,
  close,
  done,
}: {
  m: Model
  initial: Revision
  pick: (f: Flight) => void
  close: () => void
  done: (edit: Applied) => void
}) {
  const { active, revision, draft, head } = initial
  const ref = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<Direction>('active')
  const [keys, check] = useState<Group[]>([])
  const [error, issue] = useState('')
  const sent = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const name = keyFor(draft)
  const { library } = m
  const stale = library.version(name) !== head || library.version('active') !== revision
  const conflict = library.conflicts.has(name) || library.conflicts.has('active')
  const drafts = library.all<Flight>('flight/').filter((f) => !f.withdrawn || f.key === draft.key)
  const diff = different(active, draft.route)
  const toDraft = target === 'draft'
  const choosing = comparison({ active, revision, draft, target, keys }, m.now)
  const changed = stale
    ? 'A version changed. Reopen this comparison.'
    : conflict
      ? 'Resolve the version conflict in Saved before adopting changes.'
      : ''
  const problem = changed || error || choosing.error
  function apply() {
    if (sent.current || problem) return
    if (!library.matches({ active: revision, [name]: head })) {
      issue('The active plan or draft changed in another tab. Reopen this comparison.')
      return
    }
    sent.current = true
    const label = toDraft ? 'Draft · ' + draft.title : 'Active plan'
    const key = toDraft ? name : 'active'
    const before = library.version(key)
    if (toDraft) library.put(name, { ...choosing.edited, version: crypto.randomUUID(), updated: Date.now() })
    else m.changeRoute(choosing.next, 'adopt draft changes')
    if (before === library.version(key)) {
      issue('Changes could not be applied. Review both versions.')
      sent.current = false
      return
    }
    if (!toDraft && choosing.changedPath) m.fit(choosing.next.pts, false)
    done({
      key,
      head: library.version(key),
      title: label,
      previous: toDraft ? draft : undefined,
      reminder: choosing.advice,
    })
  }
  const same = (Object.keys(groups) as Group[]).filter((g) => !diff.includes(g))
  return (
    <dialog className="compare-dialog" ref={ref} aria-label="Compare plan and draft" onCancel={close}>
      <header>
        <b>Compare plan and draft</b>
        <Close title="Cancel comparison" click={close} />
      </header>
      <div className="compare-scroll">
        <label className="compare-select">
          Draft
          <select
            aria-label="Draft to compare"
            value={draft.key}
            onChange={(e) => {
              const f = drafts.find((v) => v.key === e.target.value)
              if (f) pick(f)
            }}
          >
            {drafts.map((f) => (
              <option key={f.key} value={f.key}>
                {f.title} · {shortRev(f.version)}
              </option>
            ))}
          </select>
        </label>
        <div className="compare-columns compare-titles">
          <div>
            <b>Active plan · {shortRev(revision)}</b>
            <span>{departureLine(active)}</span>
          </div>
          <div>
            <b>Draft · {shortRev(draft.version)}</b>
            <span>{departureLine(draft.route, true)}</span>
          </div>
        </div>
        <p>
          {draft.rules} · Alternate {draft.alternate?.id || 'unset'} · {draft.buffer} NM either side · draft
          only. Saved plans and previous summaries stay unchanged.
        </p>
        <div className="compare-dir" aria-label="Update direction" role="group">
          {(['active', 'draft'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={target === k}
              onClick={() => {
                if (target !== k) {
                  check([])
                  issue('')
                  setTarget(k)
                }
              }}
            >
              {k === 'active' ? 'Draft → Active plan' : 'Active plan → Draft'}
            </button>
          ))}
        </div>
        <div className="compare-choice">
          <b>
            {diff.length
              ? diff.length + ' different ' + (diff.length === 1 ? 'field' : 'fields')
              : 'Plan values match'}
          </b>
          {!!diff.length && (
            <button className="inline-link" onClick={() => check(keys.length === diff.length ? [] : diff)}>
              {keys.length === diff.length ? 'Clear selection' : 'Select all changes'}
            </button>
          )}
        </div>
        {diff.map((g) => (
          <section key={g} className={'compare-field' + (keys.includes(g) ? ' included' : '')}>
            <label>
              <input
                type="checkbox"
                checked={keys.includes(g)}
                onChange={(e) => check(e.target.checked ? [...keys, g] : keys.filter((k) => k !== g))}
              />
              {groups[g]}
            </label>
            <div className="compare-columns">
              <Values route={active} group={g} draft={false} />
              <Values route={draft.route} group={g} draft />
            </div>
          </section>
        ))}
        {!!same.length && (
          <details className="compare-same">
            <summary>Matching fields · {same.length}</summary>
            {same.map((g) => (
              <section key={g}>
                <b>{groups[g]}</b>
                <Values route={active} group={g} draft={false} />
              </section>
            ))}
          </details>
        )}
        <section className="compare-preview" aria-live="polite">
          <b>
            {toDraft ? 'Draft' : 'Active plan'} preview · {choosing.chosen.length} selected
          </b>
          <div className="compare-columns">
            <div>
              <b>Before</b>
              <Totals r={toDraft ? draft.route : active} />
            </div>
            <div>
              <b>After</b>
              <Totals r={choosing.next} />
            </div>
          </div>
          {choosing.next.pts.length > 1 && <p>{phaseNote(choosing.after)}</p>}
          {choosing.warnings.map((w, i) => (
            <p className="warn-inline" key={i}>
              {w}
            </p>
          ))}
          <p>{choosing.advice}</p>
        </section>
      </div>
      <footer>
        <div role="status">
          {problem ||
            'Ready · ' +
              choosing.chosen.length +
              ' selected · ' +
              choosing.after.nm.toFixed(2) +
              ' NM · ETA ' +
              clockText(choosing.after.eta, false, true)}
        </div>
        <div>
          <button className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!!problem} onClick={apply}>
            {toDraft ? 'Apply to draft' : 'Apply to active plan'}
          </button>
        </div>
      </footer>
    </dialog>
  )
}

export function usePlanReview(m: Model) {
  const [review, view] = useState<Revision>()
  const [applied, save] = useState<Applied>()
  const list = m.library.all<Flight>('flight/').filter((f) => !f.withdrawn)
  const open = (f?: Flight) => {
    const item = f || list[0]
    if (item) view(snapshot(m, item))
  }
  const canUndo =
    applied &&
    m.library.version(applied.key) === applied.head &&
    !m.library.conflicts.has(applied.key) &&
    (applied.previous || m.timeline.back.at(-1)?.name === 'adopt draft changes')
  function revert() {
    if (!canUndo || !applied) return
    if (!m.library.matches({ [applied.key]: applied.head })) {
      m.notice('This version changed. Review the saved versions.')
      return
    }
    if (applied.previous) m.library.put(applied.key, applied.previous)
    else m.undo()
    save(undefined)
    m.notice('Adoption undone. Previous plan values restored.')
  }
  return {
    open,
    list,
    dialog: review && (
      <Compare
        key={review.draft.key}
        initial={review}
        m={m}
        pick={open}
        close={() => view(undefined)}
        done={(result) => {
          save(result)
          view(undefined)
        }}
      />
    ),
    result: applied && canUndo && (
      <div className="adoption" role="status">
        <div>
          <b>Updated · {applied.title}</b>
          <button className="inline-link" onClick={revert}>
            <Undo2 size={14} />
            Undo adoption
          </button>
          <Close title="Dismiss update" click={() => save(undefined)} />
        </div>
        <details>
          <summary>Weather & notice review</summary>
          <span>{applied.reminder}</span>
          <button className="inline-link" onClick={() => m.refresh()}>
            Refresh public feeds
          </button>
        </details>
      </div>
    ),
  }
}
export function PlanVersion({
  m,
  review,
  disabled,
}: {
  m: Model
  review: ReturnType<typeof usePlanReview>
  disabled?: boolean
}) {
  const rev = m.library.version('active')
  const last = review.list[0]
  return (
    <div className="version-strip">
      <div>
        <b>Active plan · {shortRev(rev)}</b>
        {last && (
          <button className="inline-link" disabled={disabled} onClick={() => review.open()}>
            Compare drafts · {review.list.length}
          </button>
        )}
      </div>
      <span>{departureLine(m.route)}</span>
    </div>
  )
}
